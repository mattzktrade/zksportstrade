-- Warm CRM marketing: event-interest sync, consent, audiences, calendar, newsletters, tracking.

alter table public.crm_contacts
  add column if not exists marketing_opt_in boolean,
  add column if not exists unsubscribed_at timestamptz,
  add column if not exists unsubscribed_reason text;

create table if not exists public.marketing_suppressions (
  email text primary key,
  reason text not null default 'unsubscribe',
  source text,
  created_at timestamptz not null default timezone('utc', now())
);

alter table public.marketing_suppressions enable row level security;

drop policy if exists "marketing_suppressions_cms" on public.marketing_suppressions;
create policy "marketing_suppressions_cms"
  on public.marketing_suppressions for all
  using (public.is_cms_staff())
  with check (public.is_cms_staff());

create table if not exists public.marketing_audiences (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text unique,
  description text,
  filter jsonb not null default '{}'::jsonb,
  frozen boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint marketing_audiences_name_check check (btrim(name) <> '')
);

alter table public.marketing_audiences enable row level security;

drop policy if exists "marketing_audiences_cms" on public.marketing_audiences;
create policy "marketing_audiences_cms"
  on public.marketing_audiences for all
  using (public.is_cms_staff())
  with check (public.is_cms_staff());

create table if not exists public.marketing_audience_members (
  audience_id uuid not null references public.marketing_audiences (id) on delete cascade,
  contact_id uuid not null references public.crm_contacts (id) on delete cascade,
  account_id uuid references public.crm_accounts (id) on delete set null,
  email text,
  snapshot_at timestamptz not null default timezone('utc', now()),
  primary key (audience_id, contact_id)
);

alter table public.marketing_audience_members enable row level security;

drop policy if exists "marketing_audience_members_cms" on public.marketing_audience_members;
create policy "marketing_audience_members_cms"
  on public.marketing_audience_members for all
  using (public.is_cms_staff())
  with check (public.is_cms_staff());

create table if not exists public.marketing_newsletters (
  id uuid primary key default gen_random_uuid(),
  slug text unique,
  name text not null,
  status text not null default 'draft',
  audience_id uuid references public.marketing_audiences (id) on delete set null,
  calendar_item_id uuid,
  subject text not null default '',
  preview_text text not null default '',
  body jsonb not null default '{"blocks":[]}'::jsonb,
  from_name text,
  reply_to text,
  scheduled_at timestamptz,
  sending_at timestamptz,
  sent_at timestamptz,
  ignore_frequency_cap boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint marketing_newsletters_status_check check (status in ('draft', 'scheduled', 'sending', 'sent', 'cancelled')),
  constraint marketing_newsletters_name_check check (btrim(name) <> '')
);

alter table public.marketing_newsletters enable row level security;

drop policy if exists "marketing_newsletters_cms" on public.marketing_newsletters;
create policy "marketing_newsletters_cms"
  on public.marketing_newsletters for all
  using (public.is_cms_staff())
  with check (public.is_cms_staff());

create table if not exists public.marketing_newsletter_recipients (
  id uuid primary key default gen_random_uuid(),
  newsletter_id uuid not null references public.marketing_newsletters (id) on delete cascade,
  contact_id uuid references public.crm_contacts (id) on delete set null,
  account_id uuid references public.crm_accounts (id) on delete set null,
  email text not null,
  token uuid not null default gen_random_uuid(),
  status text not null default 'queued',
  skip_reason text,
  resend_id text,
  sent_at timestamptz,
  opened_at timestamptz,
  open_count integer not null default 0,
  first_clicked_at timestamptz,
  click_count integer not null default 0,
  last_clicked_url text,
  unsubscribed_at timestamptz,
  unique (newsletter_id, email),
  unique (token),
  constraint marketing_newsletter_recipients_status_check check (
    status in ('queued', 'sent', 'skipped', 'failed', 'unsubscribed')
  )
);

create index if not exists marketing_newsletter_recipients_newsletter_idx
  on public.marketing_newsletter_recipients (newsletter_id, status);
create index if not exists marketing_newsletter_recipients_email_sent_idx
  on public.marketing_newsletter_recipients (lower(email), sent_at desc);

alter table public.marketing_newsletter_recipients enable row level security;

drop policy if exists "marketing_newsletter_recipients_cms" on public.marketing_newsletter_recipients;
create policy "marketing_newsletter_recipients_cms"
  on public.marketing_newsletter_recipients for all
  using (public.is_cms_staff())
  with check (public.is_cms_staff());

create table if not exists public.marketing_calendar_items (
  id uuid primary key default gen_random_uuid(),
  beat_kind text not null,
  race_id text references public.races (id) on delete set null,
  series_key text,
  send_on date not null,
  status text not null default 'suggested',
  purpose text not null default '',
  audience_id uuid references public.marketing_audiences (id) on delete set null,
  newsletter_id uuid references public.marketing_newsletters (id) on delete set null,
  owner_profile_id uuid references public.profiles (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint marketing_calendar_items_kind_check check (
    beat_kind in (
      'ops_thank_you',
      'enquired_missed',
      'attended_commercial',
      'early_bird_booked',
      'early_bird_enquired',
      'availability',
      'last_chance',
      'custom'
    )
  ),
  constraint marketing_calendar_items_status_check check (
    status in ('suggested', 'draft', 'scheduled', 'sent', 'skipped')
  )
);

create unique index if not exists marketing_calendar_items_beat_race_unique
  on public.marketing_calendar_items (beat_kind, race_id)
  where race_id is not null and beat_kind <> 'custom';

alter table public.marketing_calendar_items enable row level security;

drop policy if exists "marketing_calendar_items_cms" on public.marketing_calendar_items;
create policy "marketing_calendar_items_cms"
  on public.marketing_calendar_items for all
  using (public.is_cms_staff())
  with check (public.is_cms_staff());

alter table public.marketing_newsletters
  drop constraint if exists marketing_newsletters_calendar_item_id_fkey;
alter table public.marketing_newsletters
  add constraint marketing_newsletters_calendar_item_id_fkey
  foreign key (calendar_item_id) references public.marketing_calendar_items (id) on delete set null;

create table if not exists public.marketing_attributions (
  id uuid primary key default gen_random_uuid(),
  newsletter_id uuid not null references public.marketing_newsletters (id) on delete cascade,
  recipient_id uuid references public.marketing_newsletter_recipients (id) on delete set null,
  deal_id uuid not null references public.deals (id) on delete cascade,
  kind text not null,
  strength text not null default 'send',
  amount numeric,
  attributed_at timestamptz not null default timezone('utc', now()),
  unique (deal_id),
  constraint marketing_attributions_kind_check check (kind in ('enquiry', 'booking')),
  constraint marketing_attributions_strength_check check (strength in ('click', 'open', 'send'))
);

create index if not exists marketing_attributions_newsletter_idx
  on public.marketing_attributions (newsletter_id, kind);

alter table public.marketing_attributions enable row level security;

drop policy if exists "marketing_attributions_cms" on public.marketing_attributions;
create policy "marketing_attributions_cms"
  on public.marketing_attributions for all
  using (public.is_cms_staff())
  with check (public.is_cms_staff());

-- Auto-tag account event interest from deals and line items.
create or replace function public.sync_account_event_interest_from_deal()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_account uuid;
  v_race text;
begin
  if tg_table_name = 'deal_line_items' then
    select d.account_id, p.race_id into v_account, v_race
    from public.deals d
    join public.packages p on p.id = new.package_id
    where d.id = new.deal_id;
  else
    v_account := new.account_id;
    v_race := new.race_id;
  end if;
  if v_account is null or v_race is null or btrim(v_race) = '' then
    return new;
  end if;
  insert into public.crm_account_event_interests (account_id, race_id)
  values (v_account, v_race)
  on conflict (account_id, race_id) do nothing;
  return new;
end;
$$;

drop trigger if exists deals_sync_event_interest on public.deals;
create trigger deals_sync_event_interest
  after insert or update of race_id, account_id on public.deals
  for each row
  execute function public.sync_account_event_interest_from_deal();

drop trigger if exists deal_line_items_sync_event_interest on public.deal_line_items;
create trigger deal_line_items_sync_event_interest
  after insert or update of package_id, deal_id on public.deal_line_items
  for each row
  execute function public.sync_account_event_interest_from_deal();

insert into public.crm_account_event_interests (account_id, race_id)
select distinct d.account_id, d.race_id
from public.deals d
where d.account_id is not null and d.race_id is not null and btrim(d.race_id) <> ''
on conflict (account_id, race_id) do nothing;

insert into public.crm_account_event_interests (account_id, race_id)
select distinct d.account_id, p.race_id
from public.deal_line_items li
join public.deals d on d.id = li.deal_id
join public.packages p on p.id = li.package_id
where d.account_id is not null and p.race_id is not null and btrim(p.race_id) <> ''
on conflict (account_id, race_id) do nothing;

-- Attribute new or newly sold deals to the last newsletter touch in 30 days.
create or replace function public.attribute_deal_to_marketing_newsletter()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_recipient public.marketing_newsletter_recipients%rowtype;
  v_kind text;
  v_strength text;
  v_existing public.marketing_attributions%rowtype;
begin
  if new.account_id is null and new.primary_contact_id is null then
    return new;
  end if;

  select r.*
    into v_recipient
  from public.marketing_newsletter_recipients r
  where r.status = 'sent'
    and r.sent_at is not null
    and r.sent_at > timezone('utc', now()) - interval '30 days'
    and (
      (new.primary_contact_id is not null and r.contact_id = new.primary_contact_id)
      or (new.account_id is not null and r.account_id = new.account_id)
    )
    and new.created_at >= r.sent_at
  order by
    (r.first_clicked_at is not null) desc,
    r.first_clicked_at desc nulls last,
    (r.opened_at is not null) desc,
    r.opened_at desc nulls last,
    r.sent_at desc
  limit 1;

  if v_recipient.id is null then
    return new;
  end if;

  v_kind := case
    when new.stage in ('signed', 'awaiting_invoice', 'awaiting_payment', 'paid_confirmed', 'in_fulfilment', 'fulfilled')
      then 'booking'
    else 'enquiry'
  end;
  v_strength := case
    when v_recipient.first_clicked_at is not null then 'click'
    when v_recipient.opened_at is not null then 'open'
    else 'send'
  end;

  select * into v_existing from public.marketing_attributions where deal_id = new.id;
  if v_existing.id is null then
    insert into public.marketing_attributions (
      newsletter_id, recipient_id, deal_id, kind, strength, amount
    ) values (
      v_recipient.newsletter_id,
      v_recipient.id,
      new.id,
      v_kind,
      v_strength,
      case when v_kind = 'booking' then new.total_amount else null end
    );
  elsif v_existing.kind = 'enquiry' and v_kind = 'booking' then
    update public.marketing_attributions
      set kind = 'booking',
          amount = new.total_amount,
          attributed_at = timezone('utc', now())
    where id = v_existing.id;
  end if;
  return new;
end;
$$;

drop trigger if exists deals_marketing_attribution on public.deals;
create trigger deals_marketing_attribution
  after insert or update of stage, account_id, primary_contact_id on public.deals
  for each row
  execute function public.attribute_deal_to_marketing_newsletter();

grant select, insert, update, delete on table public.marketing_suppressions to authenticated;
grant select, insert, update, delete on table public.marketing_audiences to authenticated;
grant select, insert, update, delete on table public.marketing_audience_members to authenticated;
grant select, insert, update, delete on table public.marketing_newsletters to authenticated;
grant select, insert, update, delete on table public.marketing_newsletter_recipients to authenticated;
grant select, insert, update, delete on table public.marketing_calendar_items to authenticated;
grant select, insert, update, delete on table public.marketing_attributions to authenticated;
