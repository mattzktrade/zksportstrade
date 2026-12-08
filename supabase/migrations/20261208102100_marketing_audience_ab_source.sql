-- If 20261208102000 already ran without this column, add it now.

alter table public.marketing_audiences
  add column if not exists ab_source_audience_id uuid references public.marketing_audiences (id) on delete set null;

create index if not exists marketing_audiences_ab_source_audience_id_idx
  on public.marketing_audiences (ab_source_audience_id)
  where ab_source_audience_id is not null;
