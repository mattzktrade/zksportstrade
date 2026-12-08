-- Link two frozen halves of one group for A/B email tests.
-- The live source group stays as-is. A and B are frozen copies that share ab_pair_id.

alter table public.marketing_audiences
  add column if not exists ab_pair_id uuid,
  add column if not exists ab_variant text,
  add column if not exists ab_source_audience_id uuid references public.marketing_audiences (id) on delete set null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'marketing_audiences_ab_variant_check'
  ) then
    alter table public.marketing_audiences
      add constraint marketing_audiences_ab_variant_check
      check (ab_variant is null or ab_variant in ('A', 'B'));
  end if;
end $$;

create index if not exists marketing_audiences_ab_pair_id_idx
  on public.marketing_audiences (ab_pair_id)
  where ab_pair_id is not null;

create index if not exists marketing_audiences_ab_source_audience_id_idx
  on public.marketing_audiences (ab_source_audience_id)
  where ab_source_audience_id is not null;
