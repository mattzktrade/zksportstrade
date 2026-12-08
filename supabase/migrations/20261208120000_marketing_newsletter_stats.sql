-- Per-newsletter send/click/attribution counts in one round trip, so list and
-- calendar pages stop downloading every recipient row to count in JS.
-- Delivered = sent or unsubscribed; pending = queued or sending (see
-- lib/crm/marketing-newsletter-status.ts).

create or replace function public.marketing_newsletter_stats(newsletter_ids uuid[] default null)
returns table (
  newsletter_id uuid,
  sent bigint,
  pending bigint,
  failed bigint,
  clicks bigint,
  enquiries bigint,
  bookings bigint
)
language sql
stable
security definer
set search_path = public
as $$
  with recipient_counts as (
    select
      r.newsletter_id,
      count(*) filter (where r.status in ('sent', 'unsubscribed')) as sent,
      count(*) filter (where r.status in ('queued', 'sending')) as pending,
      count(*) filter (where r.status = 'failed') as failed,
      count(*) filter (where r.first_clicked_at is not null) as clicks
    from public.marketing_newsletter_recipients r
    where newsletter_ids is null or r.newsletter_id = any (newsletter_ids)
    group by r.newsletter_id
  ),
  attribution_counts as (
    select
      a.newsletter_id,
      count(*) filter (where a.kind = 'enquiry') as enquiries,
      count(*) filter (where a.kind = 'booking') as bookings
    from public.marketing_attributions a
    where newsletter_ids is null or a.newsletter_id = any (newsletter_ids)
    group by a.newsletter_id
  )
  select
    coalesce(rc.newsletter_id, ac.newsletter_id) as newsletter_id,
    coalesce(rc.sent, 0) as sent,
    coalesce(rc.pending, 0) as pending,
    coalesce(rc.failed, 0) as failed,
    coalesce(rc.clicks, 0) as clicks,
    coalesce(ac.enquiries, 0) as enquiries,
    coalesce(ac.bookings, 0) as bookings
  from recipient_counts rc
  full outer join attribution_counts ac on ac.newsletter_id = rc.newsletter_id;
$$;

revoke all on function public.marketing_newsletter_stats(uuid[]) from public;
revoke all on function public.marketing_newsletter_stats(uuid[]) from anon, authenticated;
grant execute on function public.marketing_newsletter_stats(uuid[]) to service_role;
