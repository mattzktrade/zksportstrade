-- One-off: bring every automatic account in line with its bookings.
-- Review first with `npx tsx scripts/audit-audiences.ts` (read-only; lists every account that changes).
-- Accounts staff set by hand (lifecycle_manual) are left alone.

update public.crm_accounts account
set lifecycle = computed.next_lifecycle,
    lead_stage = case
      when computed.next_lifecycle = 'lead' and account.lead_stage = 'new' then 'later'
      else account.lead_stage
    end,
    updated_at = timezone('utc', now())
from (
  select id,
         case when public.crm_account_has_live_booking(id) then 'client' else 'lead' end as next_lifecycle
  from public.crm_accounts
  where lifecycle_manual = false
) computed
where computed.id = account.id
  and account.lifecycle is distinct from computed.next_lifecycle;
