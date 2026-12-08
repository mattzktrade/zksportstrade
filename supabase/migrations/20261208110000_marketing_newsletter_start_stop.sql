-- Start / Stop sending: newsletters can be paused, and each recipient is claimed
-- ('sending') before the email goes out so two runs never send the same row.

alter table public.marketing_newsletters
  drop constraint if exists marketing_newsletters_status_check;
alter table public.marketing_newsletters
  add constraint marketing_newsletters_status_check
  check (status in ('draft', 'scheduled', 'sending', 'paused', 'sent', 'cancelled'));

alter table public.marketing_newsletter_recipients
  drop constraint if exists marketing_newsletter_recipients_status_check;
alter table public.marketing_newsletter_recipients
  add constraint marketing_newsletter_recipients_status_check
  check (status in ('queued', 'sending', 'sent', 'skipped', 'failed', 'unsubscribed'));

alter table public.marketing_newsletter_recipients
  add column if not exists claimed_at timestamptz;

alter table public.marketing_newsletters
  add column if not exists sent_alert_at timestamptz;

create index if not exists marketing_newsletter_recipients_email_status_idx
  on public.marketing_newsletter_recipients (lower(email), status);
