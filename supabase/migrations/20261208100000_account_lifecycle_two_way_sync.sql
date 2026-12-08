-- Client / Lead follows bookings both ways.
-- Client = the account has a live booking: a signed-or-later deal, or a non-cancelled order
-- that no deal already covers. Same rules as lib/crm/account-facts.ts.
-- Staff can still set the status by hand; that sets lifecycle_manual and the sync leaves it alone.

alter table public.crm_accounts
  add column if not exists lifecycle_manual boolean not null default false;

comment on column public.crm_accounts.lifecycle_manual is
  'True when staff set Client/Lead by hand. Automatic booking sync skips the account until staff return it to automatic.';

create or replace function public.crm_account_has_live_booking(p_account_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.deals deal
    where deal.account_id = p_account_id
      and deal.stage in (
        'signed',
        'awaiting_invoice',
        'awaiting_payment',
        'paid_confirmed',
        'in_fulfilment',
        'fulfilled'
      )
  )
  or exists (
    select 1
    from public.orders ord
    left join public.crm_accounts account on account.id = p_account_id
    where ord.status is distinct from 'cancelled'
      and not exists (
        select 1
        from public.deals covering
        where covering.account_id is not null
          and (covering.id = ord.deal_id or covering.order_id = ord.id)
      )
      and (
        ord.crm_account_id = p_account_id
        or (
          ord.crm_account_id is null
          and account.portal_profile_id is not null
          and ord.agent_profile_id = account.portal_profile_id
        )
      )
  );
$$;

create or replace function public.crm_recompute_account_lifecycle(p_account_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_next text;
begin
  if p_account_id is null then
    return;
  end if;
  v_next := case when public.crm_account_has_live_booking(p_account_id) then 'client' else 'lead' end;
  update public.crm_accounts
  set lifecycle = v_next,
      lead_stage = case when v_next = 'lead' and lead_stage = 'new' then 'later' else lead_stage end,
      updated_at = timezone('utc', now())
  where id = p_account_id
    and lifecycle_manual = false
    and lifecycle is distinct from v_next;
end;
$$;

create or replace function public.crm_recompute_lifecycle_from_deal()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order record;
begin
  if tg_op <> 'DELETE' then
    perform public.crm_recompute_account_lifecycle(new.account_id);
  end if;
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and old.account_id is distinct from new.account_id) then
    perform public.crm_recompute_account_lifecycle(old.account_id);
  end if;
  -- An order linked to this deal may now count (or stop counting) on its own.
  for v_order in
    select ord.crm_account_id, ord.agent_profile_id
    from public.orders ord
    where (tg_op <> 'DELETE' and (ord.id = new.order_id or ord.deal_id = new.id))
       or (tg_op <> 'INSERT' and (ord.id = old.order_id or ord.deal_id = old.id))
  loop
    perform public.crm_recompute_account_lifecycle(v_order.crm_account_id);
    perform public.crm_recompute_account_lifecycle(account.id)
    from public.crm_accounts account
    where v_order.agent_profile_id is not null
      and account.portal_profile_id = v_order.agent_profile_id;
  end loop;
  return coalesce(new, old);
end;
$$;

create or replace function public.crm_recompute_lifecycle_from_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op in ('INSERT', 'UPDATE') then
    perform public.crm_recompute_account_lifecycle(new.crm_account_id);
    perform public.crm_recompute_account_lifecycle(account.id)
    from public.crm_accounts account
    where new.agent_profile_id is not null
      and account.portal_profile_id = new.agent_profile_id;
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    perform public.crm_recompute_account_lifecycle(old.crm_account_id);
    perform public.crm_recompute_account_lifecycle(account.id)
    from public.crm_accounts account
    where old.agent_profile_id is not null
      and account.portal_profile_id = old.agent_profile_id;
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists deals_promote_account_to_client_trg on public.deals;
drop trigger if exists deals_recompute_account_lifecycle_trg on public.deals;
create trigger deals_recompute_account_lifecycle_trg
after insert or delete or update of stage, account_id, order_id on public.deals
for each row
execute function public.crm_recompute_lifecycle_from_deal();

drop trigger if exists orders_promote_account_to_client_trg on public.orders;
drop trigger if exists orders_recompute_account_lifecycle_trg on public.orders;
create trigger orders_recompute_account_lifecycle_trg
after insert or delete or update of status, crm_account_id, agent_profile_id, deal_id on public.orders
for each row
execute function public.crm_recompute_lifecycle_from_order();

revoke all on function public.crm_account_has_live_booking(uuid) from public;
revoke all on function public.crm_recompute_account_lifecycle(uuid) from public;
revoke all on function public.crm_recompute_lifecycle_from_deal() from public;
revoke all on function public.crm_recompute_lifecycle_from_order() from public;
grant execute on function public.crm_recompute_account_lifecycle(uuid) to service_role;
grant execute on function public.crm_account_has_live_booking(uuid) to service_role;
