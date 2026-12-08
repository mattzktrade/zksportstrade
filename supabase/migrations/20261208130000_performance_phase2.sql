-- Phase 2: grouped sales counts, one-shot account-facts payload, and cheaper
-- RLS on the four hottest CRM tables. Functions run as the caller (invoker)
-- so service-role storefront and staff sessions keep the same visibility.

-- ---------------------------------------------------------------------------
-- Channel bucket: keep in lockstep with lib/orders/channel.ts classifySalesChannel
-- ---------------------------------------------------------------------------
create or replace function public.classify_sales_channel_bucket(p_channel text)
returns text
language sql
immutable
as $$
  select case btrim(lower(coalesce(p_channel, '')))
    when 'wix' then 'wix'
    when 'website' then 'wix'
    when 'adgp' then 'wix'
    when 'offline' then 'offline'
    when 'whatsapp' then 'offline'
    when 'email' then 'offline'
    when 'admin' then 'offline'
    when 'native_deal' then 'offline'
    when 'other' then 'offline'
    when 'referral' then 'offline'
    when 'salesforce_import' then 'offline'
    else 'portal'
  end;
$$;

revoke all on function public.classify_sales_channel_bucket(text) from public;
grant execute on function public.classify_sales_channel_bucket(text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Per-package Places Sold. Matches lib/admin/package-sales-breakdown-queries.ts
-- ---------------------------------------------------------------------------
create or replace function public.package_sales_breakdown_batch(p_package_ids text[])
returns table (
  package_id text,
  wix integer,
  salesforce_offline integer,
  salesforce_open_pipeline integer,
  unsigned_open_pipeline integer,
  trade_portal integer,
  total integer
)
language sql
stable
security invoker
set search_path = public
as $$
  with ids as (
    select distinct btrim(x) as package_id
    from unnest(coalesce(p_package_ids, array[]::text[])) as x
    where btrim(coalesce(x, '')) <> ''
  ),
  batch_order_lines as (
    select
      btrim(oli.package_id) as package_id,
      oli.order_id,
      o.channel,
      o.deal_id,
      greatest(0, floor(coalesce(oli.quantity, 0)))::int as qty
    from public.order_line_items oli
    join public.orders o on o.id = oli.order_id
    join ids on ids.package_id = btrim(oli.package_id)
    where o.status is distinct from 'cancelled'
      and oli.package_id is not null
      and oli.order_id is not null
  ),
  batch_orders as (
    select
      o.id,
      btrim(o.package_id) as package_id,
      o.channel,
      o.deal_id,
      greatest(0, floor(coalesce(o.guests, 0)))::int as qty
    from public.orders o
    join ids on ids.package_id = btrim(o.package_id)
    where o.status is distinct from 'cancelled'
      and o.package_id is not null
  ),
  discovered_order_ids as (
    select order_id as id from batch_order_lines
    union
    select id from batch_orders
  ),
  discovered_deal_ids as (
    select deal_id as id from batch_order_lines where deal_id is not null
    union
    select deal_id as id from batch_orders where deal_id is not null
  ),
  hidden as (
    select d.id as deal_id, d.order_id
    from public.deals d
    where d.stage in ('cancelled', 'closed_lost')
      and (
        d.id in (select id from discovered_deal_ids)
        or d.order_id in (select id from discovered_order_ids)
      )
  ),
  orders_with_lines as (
    select distinct order_id as id from batch_order_lines
  ),
  line_qty as (
    select
      bol.package_id,
      public.classify_sales_channel_bucket(coalesce(bol.channel, 'trade_portal')) as bucket,
      sum(bol.qty)::int as qty
    from batch_order_lines bol
    where not exists (select 1 from hidden h where h.order_id = bol.order_id)
      and not exists (select 1 from hidden h where h.deal_id = bol.deal_id)
    group by 1, 2
  ),
  header_qty as (
    select
      bo.package_id,
      public.classify_sales_channel_bucket(coalesce(bo.channel, 'trade_portal')) as bucket,
      sum(bo.qty)::int as qty
    from batch_orders bo
    where not exists (select 1 from orders_with_lines owl where owl.id = bo.id)
      and not exists (select 1 from hidden h where h.order_id = bo.id)
      and not exists (select 1 from hidden h where h.deal_id = bo.deal_id)
    group by 1, 2
  ),
  deal_lines as (
    select
      btrim(dli.package_id) as package_id,
      d.stage,
      d.source,
      greatest(0, floor(coalesce(dli.quantity, 0)))::int as qty
    from public.deal_line_items dli
    join public.deals d on d.id = dli.deal_id
    join ids on ids.package_id = btrim(dli.package_id)
    where dli.package_id is not null
      and d.order_id is null
  ),
  deal_sold as (
    select
      dl.package_id,
      public.classify_sales_channel_bucket(
        case
          when dl.source = 'portal' then 'trade_portal'
          when dl.source = 'website' then 'wix'
          else 'offline'
        end
      ) as bucket,
      sum(dl.qty)::int as qty
    from deal_lines dl
    where dl.stage in (
      'signed', 'awaiting_invoice', 'awaiting_payment',
      'paid_confirmed', 'in_fulfilment', 'fulfilled'
    )
    group by 1, 2
  ),
  deal_unsigned as (
    select dl.package_id, sum(dl.qty)::int as qty
    from deal_lines dl
    where dl.stage in (
      'draft', 'sourcing', 'proposal',
      'awaiting_booking_form_send', 'booking_form_sent',
      'awaiting_client_signature', 'awaiting_zk_signature', 'form_expired'
    )
    group by 1
  ),
  combined as (
    select package_id, bucket, qty from line_qty
    union all
    select package_id, bucket, qty from header_qty
    union all
    select package_id, bucket, qty from deal_sold
  ),
  pivoted as (
    select
      i.package_id,
      coalesce(sum(c.qty) filter (where c.bucket = 'wix'), 0)::int as wix,
      coalesce(sum(c.qty) filter (where c.bucket = 'offline'), 0)::int as salesforce_offline,
      coalesce(sum(c.qty) filter (where c.bucket = 'portal'), 0)::int as trade_portal
    from ids i
    left join combined c on c.package_id = i.package_id
    group by i.package_id
  )
  select
    p.package_id,
    p.wix,
    p.salesforce_offline,
    0::int as salesforce_open_pipeline,
    coalesce(du.qty, 0)::int as unsigned_open_pipeline,
    p.trade_portal,
    (p.wix + p.salesforce_offline + p.trade_portal)::int as total
  from pivoted p
  left join deal_unsigned du on du.package_id = p.package_id;
$$;

revoke all on function public.package_sales_breakdown_batch(text[]) from public;
grant execute on function public.package_sales_breakdown_batch(text[]) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Account facts input in one round trip. TS still runs buildAccountFacts.
-- ---------------------------------------------------------------------------
create or replace function public.crm_account_facts_payload()
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select jsonb_build_object(
    'deals',
    coalesce(
      (
        select jsonb_agg(jsonb_build_object(
          'id', d.id,
          'account_id', d.account_id,
          'reference', d.reference,
          'race_id', d.race_id,
          'stage', d.stage,
          'enquiry_stage', d.enquiry_stage,
          'total_amount', d.total_amount,
          'currency', d.currency,
          'order_id', d.order_id,
          'updated_at', d.updated_at
        ))
        from public.deals d
      ),
      '[]'::jsonb
    ),
    'dealLines',
    coalesce(
      (
        select jsonb_agg(jsonb_build_object(
          'deal_id', dli.deal_id,
          'race_id', p.race_id
        ))
        from public.deal_line_items dli
        left join public.packages p on p.id = dli.package_id
      ),
      '[]'::jsonb
    ),
    'orders',
    coalesce(
      (
        select jsonb_agg(jsonb_build_object(
          'id', o.id,
          'reference', o.reference,
          'crm_account_id', o.crm_account_id,
          'agent_profile_id', o.agent_profile_id,
          'deal_id', o.deal_id,
          'status', o.status,
          'total_amount', o.total_amount,
          'currency', o.currency,
          'race_id', p.race_id,
          'created_at', o.created_at
        ))
        from public.orders o
        left join public.packages p on p.id = o.package_id
      ),
      '[]'::jsonb
    ),
    'tickets',
    coalesce(
      (
        select jsonb_agg(jsonb_build_object(
          'deal_id', t.deal_id,
          'order_id', t.order_id,
          'race_id', t.race_id,
          'status', t.status,
          'arrived_at', t.arrived_at
        ))
        from public.tickets t
        where t.status = 'arrived' or t.arrived_at is not null
      ),
      '[]'::jsonb
    ),
    'interests',
    coalesce(
      (
        select jsonb_agg(jsonb_build_object(
          'account_id', i.account_id,
          'race_id', i.race_id
        ))
        from public.crm_account_event_interests i
      ),
      '[]'::jsonb
    )
  );
$$;

revoke all on function public.crm_account_facts_payload() from public;
grant execute on function public.crm_account_facts_payload() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- RLS: evaluate is_cms_staff once per query, not once per row
-- ---------------------------------------------------------------------------
drop policy if exists "crm_accounts_staff_select" on public.crm_accounts;
create policy "crm_accounts_staff_select"
  on public.crm_accounts for select
  using ((select public.is_cms_staff()));

drop policy if exists "crm_contacts_staff_select" on public.crm_contacts;
create policy "crm_contacts_staff_select"
  on public.crm_contacts for select
  using ((select public.is_cms_staff()));

drop policy if exists "deals_staff_select" on public.deals;
create policy "deals_staff_select"
  on public.deals for select
  using ((select public.is_cms_staff()));

drop policy if exists "deal_line_items_staff_select" on public.deal_line_items;
create policy "deal_line_items_staff_select"
  on public.deal_line_items for select
  using ((select public.is_cms_staff()));
