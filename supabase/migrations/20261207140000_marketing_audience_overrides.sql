-- Manual include/exclude overrides for live marketing audiences.

create table if not exists public.marketing_audience_overrides (
  audience_id uuid not null references public.marketing_audiences (id) on delete cascade,
  contact_id uuid not null references public.crm_contacts (id) on delete cascade,
  kind text not null,
  created_at timestamptz not null default timezone('utc', now()),
  primary key (audience_id, contact_id),
  constraint marketing_audience_overrides_kind_check check (kind in ('include', 'exclude'))
);

create index if not exists marketing_audience_overrides_contact_idx
  on public.marketing_audience_overrides (contact_id);

alter table public.marketing_audience_overrides enable row level security;

drop policy if exists "marketing_audience_overrides_cms" on public.marketing_audience_overrides;
create policy "marketing_audience_overrides_cms"
  on public.marketing_audience_overrides for all
  using (public.is_cms_staff())
  with check (public.is_cms_staff());
