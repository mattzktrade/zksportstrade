-- Authorised trade agents may skip Paddock Club request-booking and place_order
-- immediately. Standard agents keep the existing approval request flow.
-- Staff promote/demote on Portal → Agents. Do not backfill any existing agents.

alter table public.profiles
  add column if not exists paddock_direct_booking boolean not null default false;

comment on column public.profiles.paddock_direct_booking is
  'When true, an approved agent may checkout packages that require booking approval immediately instead of submitting a Paddock Club request.';

-- Agents cannot flip their own privilege (same lock as role / approval_status).
create or replace function public.profiles_lock_agent_privileges()
returns trigger
language plpgsql
as $$
begin
  if new.id = auth.uid() and not public.is_admin() then
    new.role := old.role;
    new.approval_status := old.approval_status;
    new.paddock_direct_booking := old.paddock_direct_booking;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.agent_can_skip_booking_approval(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.paddock_direct_booking
    from public.profiles p
    where p.id = p_profile_id
      and p.role = 'agent'
      and p.approval_status = 'approved'
  ), false);
$$;

revoke all on function public.agent_can_skip_booking_approval(uuid) from public, anon, authenticated;

-- Authorised agents cannot open a new Paddock request (they checkout instead).
create or replace function public.submit_booking_approval_request(
  p_package_id text,
  p_guests int,
  p_client_name text,
  p_client_email text,
  p_client_phone text,
  p_client_nationality text,
  p_dietary text,
  p_special text,
  p_po text,
  p_ship_line1 text,
  p_ship_line2 text,
  p_ship_city text,
  p_ship_postcode text,
  p_ship_country text,
  p_bill_line1 text,
  p_bill_line2 text,
  p_bill_city text,
  p_bill_postcode text,
  p_bill_country text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_approved boolean;
  v_role text;
  v_pkg record;
  v_sellable int;
  v_unit numeric;
  v_total numeric;
  v_currency text;
  v_request_id uuid;
  v_ref text;
  v_company text;
  v_today_london date := (current_timestamp at time zone 'Europe/London')::date;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  select (p.approval_status = 'approved'), p.role, coalesce(nullif(btrim(p.company_name), ''), '')
  into v_approved, v_role, v_company
  from public.profiles p
  where p.id = v_uid;
  if not found then
    raise exception 'profile_not_found';
  end if;
  if not coalesce(v_approved, false) then
    raise exception 'not_approved';
  end if;
  if v_role not in ('agent', 'admin') then
    raise exception 'profile_not_eligible';
  end if;
  if public.agent_can_skip_booking_approval(v_uid) then
    raise exception 'booking_approval_not_required';
  end if;

  if p_guests is null or p_guests <= 0 then
    raise exception 'invalid_guests';
  end if;

  select
    pk.id,
    pk.is_enquiry,
    pk.trade_price,
    pk.currency,
    pk.circuit,
    pk.name,
    pk.event_date,
    pk.requires_booking_approval
  into v_pkg
  from public.packages pk
  where pk.id = p_package_id;

  if not found then
    raise exception 'package_not_found';
  end if;
  if not coalesce(v_pkg.requires_booking_approval, false) then
    raise exception 'booking_approval_not_required';
  end if;
  if v_pkg.event_date < v_today_london then
    raise exception 'event_has_ended';
  end if;
  if v_pkg.is_enquiry then
    raise exception 'package_enquiry_only';
  end if;
  if v_pkg.trade_price is null then
    raise exception 'package_price_missing';
  end if;

  if exists (
    select 1
    from public.booking_approval_requests r
    where r.agent_profile_id = v_uid
      and r.package_id = p_package_id
      and r.status = 'pending'
  ) then
    raise exception 'pending_request_exists';
  end if;

  perform public.lock_package_inventory(p_package_id);

  v_sellable := public.linked_inventory_sellable(p_package_id, v_uid);
  if v_sellable < p_guests then
    raise exception 'insufficient_stock';
  end if;

  v_unit := v_pkg.trade_price::numeric;
  v_currency := coalesce(nullif(btrim(v_pkg.currency), ''), 'USD');
  v_total := round(v_unit * p_guests, 2);
  v_ref := 'REQ-' || to_char(timezone('utc', now()), 'YYYY') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  insert into public.booking_approval_requests (
    reference,
    agent_profile_id,
    package_id,
    status,
    guests,
    unit_price,
    total_amount,
    currency,
    client_name,
    client_email,
    client_phone,
    client_nationality,
    client_company,
    dietary_requirements,
    special_requests,
    po_number,
    shipping_address_line1,
    shipping_address_line2,
    shipping_city,
    shipping_postcode,
    shipping_country,
    billing_address_line1,
    billing_address_line2,
    billing_city,
    billing_postcode,
    billing_country,
    paddock_disclaimer_accepted_at
  )
  values (
    v_ref,
    v_uid,
    p_package_id,
    'pending',
    p_guests,
    v_unit,
    v_total,
    v_currency,
    btrim(p_client_name),
    btrim(lower(p_client_email)),
    btrim(p_client_phone),
    coalesce(btrim(p_client_nationality), ''),
    v_company,
    nullif(btrim(p_dietary), ''),
    nullif(btrim(p_special), ''),
    nullif(btrim(p_po), ''),
    coalesce(btrim(p_ship_line1), ''),
    coalesce(btrim(p_ship_line2), ''),
    coalesce(btrim(p_ship_city), ''),
    coalesce(btrim(p_ship_postcode), ''),
    coalesce(btrim(p_ship_country), ''),
    coalesce(btrim(p_bill_line1), ''),
    coalesce(btrim(p_bill_line2), ''),
    coalesce(btrim(p_bill_city), ''),
    coalesce(btrim(p_bill_postcode), ''),
    coalesce(btrim(p_bill_country), ''),
    timezone('utc', now())
  )
  returning id into v_request_id;

  return jsonb_build_object(
    'request_id', v_request_id,
    'request_reference', v_ref,
    'package_name', v_pkg.name,
    'circuit', v_pkg.circuit,
    'total_amount', v_total,
    'currency', v_currency,
    'guests', p_guests
  );
end;
$$;

revoke all on function public.submit_booking_approval_request(
  text, int, text, text, text, text, text, text, text,
  text, text, text, text, text, text, text, text, text, text
) from public;
grant execute on function public.submit_booking_approval_request(
  text, int, text, text, text, text, text, text, text,
  text, text, text, text, text, text, text, text, text, text
) to authenticated;

-- Latest place_order body from 20260715120000, plus authorised-agent skip and
-- pending-request withdraw. Do not change allocation.
create or replace function public.place_order(
  p_package_id text,
  p_guests int,
  p_client_name text,
  p_client_email text,
  p_client_phone text,
  p_client_nationality text,
  p_dietary text,
  p_special text,
  p_po text,
  p_ship_line1 text,
  p_ship_line2 text,
  p_ship_city text,
  p_ship_postcode text,
  p_ship_country text,
  p_bill_line1 text,
  p_bill_line2 text,
  p_bill_city text,
  p_bill_postcode text,
  p_bill_country text,
  p_agent_profile_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := auth.uid();
  v_uid uuid;
  v_approved boolean;
  v_pkg record;
  v_requires_approval boolean;
  v_sellable int;
  v_unit numeric;
  v_total numeric;
  v_currency text;
  v_order_id uuid;
  v_order_ref text;
  v_invoice_id uuid;
  v_invoice_ref text;
  v_circuit text;
  v_pkg_name text;
  v_hold record;
  v_remaining int;
  v_take int;
  v_expired int;
  v_layer record;
  v_units_to_cost int;
  v_today_london date := (current_timestamp at time zone 'Europe/London')::date;
  v_low_stock_threshold int := 5;
begin
  v_expired := public.release_expired_inventory_holds();

  if auth.role() = 'service_role' and p_agent_profile_id is not null then
    v_uid := p_agent_profile_id;
    select (p.approval_status = 'approved' and p.role in ('agent', 'admin'))
    into v_approved
    from public.profiles p
    where p.id = v_uid;
    if not found then
      raise exception 'agent_not_found';
    end if;
    if not coalesce(v_approved, false) then
      raise exception 'agent_not_approved';
    end if;
  elsif v_caller is null then
    raise exception 'not_authenticated';
  elsif p_agent_profile_id is not null then
    if not public.is_admin() then
      raise exception 'forbidden';
    end if;
    v_uid := p_agent_profile_id;
    select (p.approval_status = 'approved' and p.role in ('agent', 'admin'))
    into v_approved
    from public.profiles p
    where p.id = v_uid;
    if not found then
      raise exception 'agent_not_found';
    end if;
    if not coalesce(v_approved, false) then
      raise exception 'agent_not_approved';
    end if;
  else
    v_uid := v_caller;
    select (p.approval_status = 'approved')
    into v_approved
    from public.profiles p
    where p.id = v_uid;
    if not found then
      raise exception 'profile_not_found';
    end if;
    if not coalesce(v_approved, false) then
      raise exception 'not_approved';
    end if;
  end if;

  if p_guests is null or p_guests <= 0 then
    raise exception 'invalid_guests';
  end if;

  select
    pk.id,
    pk.is_enquiry,
    pk.trade_price,
    pk.currency,
    pk.circuit,
    pk.name,
    pk.event_date,
    pk.requires_booking_approval
  into v_pkg
  from public.packages pk
  where pk.id = p_package_id
  for update;

  if not found then
    raise exception 'package_not_found';
  end if;

  v_requires_approval := coalesce(v_pkg.requires_booking_approval, false);
  if v_requires_approval and p_agent_profile_id is null
     and not public.agent_can_skip_booking_approval(v_uid) then
    raise exception 'booking_approval_required';
  end if;

  if v_pkg.event_date < v_today_london then
    raise exception 'event_has_ended';
  end if;
  if v_pkg.is_enquiry then
    raise exception 'package_enquiry_only';
  end if;
  if v_pkg.trade_price is null then
    raise exception 'package_price_missing';
  end if;

  v_unit := v_pkg.trade_price::numeric;
  v_currency := coalesce(nullif(btrim(v_pkg.currency), ''), 'USD');
  v_circuit := v_pkg.circuit;
  v_pkg_name := v_pkg.name;
  v_total := round(v_unit * p_guests, 2);

  perform public.lock_package_inventory(p_package_id);

  if not exists (
    select 1 from public.package_inventory pi where pi.package_id = p_package_id
  ) then
    raise exception 'inventory_missing';
  end if;

  v_sellable := public.linked_inventory_sellable(p_package_id, v_uid);
  if v_sellable < p_guests then
    raise exception 'insufficient_stock';
  end if;

  if v_sellable <= v_low_stock_threshold and (v_sellable - p_guests) = 1 then
    raise exception 'leaves_one_remaining';
  end if;

  v_order_ref := 'ZK-' || to_char(timezone('utc', now()), 'YYYY') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  v_invoice_ref := v_order_ref;

  insert into public.orders (
    reference,
    agent_profile_id,
    package_id,
    status,
    guests,
    unit_price,
    total_amount,
    currency,
    client_name,
    client_email,
    client_phone,
    client_nationality,
    dietary_requirements,
    special_requests,
    po_number,
    shipping_address_line1,
    shipping_address_line2,
    shipping_city,
    shipping_postcode,
    shipping_country,
    billing_address_line1,
    billing_address_line2,
    billing_city,
    billing_postcode,
    billing_country
  )
  values (
    v_order_ref,
    v_uid,
    p_package_id,
    'pending',
    p_guests,
    v_unit,
    v_total,
    v_currency,
    btrim(p_client_name),
    btrim(lower(p_client_email)),
    btrim(p_client_phone),
    coalesce(btrim(p_client_nationality), ''),
    nullif(btrim(p_dietary), ''),
    nullif(btrim(p_special), ''),
    nullif(btrim(p_po), ''),
    coalesce(btrim(p_ship_line1), ''),
    coalesce(btrim(p_ship_line2), ''),
    coalesce(btrim(p_ship_city), ''),
    coalesce(btrim(p_ship_postcode), ''),
    coalesce(btrim(p_ship_country), ''),
    coalesce(btrim(p_bill_line1), ''),
    coalesce(btrim(p_bill_line2), ''),
    coalesce(btrim(p_bill_city), ''),
    coalesce(btrim(p_bill_postcode), ''),
    coalesce(btrim(p_bill_country), '')
  )
  returning id into v_order_id;

  v_remaining := p_guests;
  for v_hold in
    select id, quantity
    from public.inventory_holds
    where package_id = p_package_id
      and agent_profile_id = v_uid
      and released_at is null
      and expires_at > timezone('utc', now())
    order by created_at asc, id asc
    for update
  loop
    exit when v_remaining <= 0;
    if v_hold.quantity <= v_remaining then
      update public.package_inventory
      set qty_held = qty_held - v_hold.quantity
      where package_id = p_package_id;

      update public.inventory_holds
      set released_at = timezone('utc', now())
      where id = v_hold.id;

      v_remaining := v_remaining - v_hold.quantity;
    else
      v_take := v_remaining;
      update public.package_inventory
      set qty_held = qty_held - v_take
      where package_id = p_package_id;

      update public.inventory_holds
      set quantity = quantity - v_take
      where id = v_hold.id;

      v_remaining := 0;
    end if;
  end loop;

  perform public.adjust_linked_inventory_available(p_package_id, -p_guests);

  perform public.allocate_order_cost_layers(v_order_id, p_package_id, p_guests, v_currency);

  insert into public.invoices (order_id, reference, amount, currency, status, issued_at, due_date)
  values (
    v_order_id,
    v_invoice_ref,
    v_total,
    v_currency,
    'awaiting_invoice',
    null,
    null
  )
  returning id into v_invoice_id;

  -- Authorised self-checkout: drop leftover pending requests so staff cannot
  -- approve a second booking for the same package.
  if v_requires_approval and p_agent_profile_id is null then
    update public.booking_approval_requests
    set status = 'rejected',
        rejection_note = 'Withdrawn: booked directly as an authorised agent.',
        reviewed_at = timezone('utc', now())
    where agent_profile_id = v_uid
      and package_id = p_package_id
      and status = 'pending';
  end if;

  return jsonb_build_object(
    'order_id', v_order_id,
    'order_reference', v_order_ref,
    'package_name', v_pkg_name,
    'circuit', v_circuit,
    'total_amount', v_total,
    'currency', v_currency,
    'guests', p_guests
  );
end;
$$;
