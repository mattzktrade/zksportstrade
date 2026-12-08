-- Indexes for the hottest admin and cron filters.
-- marketing_attributions (deal_id) is already covered by its unique constraint.

-- Deal and enquiry boards filter by stage and order by reference
-- (lib/crm/deals.ts getDealListRows); deals_stage_idx sorts by updated_at instead.
create index if not exists deals_stage_reference_idx
  on public.deals (stage, reference desc);

-- Newsletter frequency cap: recent sends across every newsletter
-- (lib/crm/marketing-newsletter-process.ts emailsAlreadyContacted).
create index if not exists marketing_newsletter_recipients_sent_at_idx
  on public.marketing_newsletter_recipients (sent_at)
  where status = 'sent';

-- Same check for rows still waiting in other newsletters' queues.
create index if not exists marketing_newsletter_recipients_pending_idx
  on public.marketing_newsletter_recipients (newsletter_id)
  where status in ('queued', 'sending');

-- Outbox lookups by order id (process-outbox.ts preferOrderId, drain-outbox.ts).
create index if not exists integration_outbox_open_order_id_idx
  on public.integration_outbox ((payload ->> 'order_id'))
  where status in ('pending', 'processing');
