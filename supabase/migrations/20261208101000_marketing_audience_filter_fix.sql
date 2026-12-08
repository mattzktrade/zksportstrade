-- Saved groups: membership now comes only from the visible filters.
-- 1. Drop the hidden rules older groups carried (primary contact only, has email, no live sales, ...).
--    Sendability (unsubscribed, opted out, do-not-email, active sequence) is still applied at send time.
-- 2. Pin the Abu Dhabi 2026 seed groups to the 2026 race instead of every Abu Dhabi year.
-- 3. Make the 2026 season group a plain list of 2026 races (no series widening).

update public.marketing_audiences
set filter = filter
      - 'hasEmail'
      - 'primaryOnly'
      - 'excludeUnsubscribed'
      - 'excludeOptOut'
      - 'excludeActiveSequence'
      - 'excludeLiveSales',
    updated_at = timezone('utc', now())
where filter ?| array[
  'hasEmail',
  'primaryOnly',
  'excludeUnsubscribed',
  'excludeOptOut',
  'excludeActiveSequence',
  'excludeLiveSales'
];

with abu as (
  select id
  from public.races
  where season = 2026
    and (id ilike 'abudhabi-%' or id ilike 'abu-dhabi-%' or id ilike 'abu_dhabi-%')
  order by event_date nulls last
  limit 1
)
update public.marketing_audiences audience
set filter = jsonb_set(
      jsonb_set(audience.filter, '{raceIds}', jsonb_build_array(abu.id)),
      '{seriesKeys}',
      '[]'::jsonb
    ),
    description = case audience.slug
      when 'abu-dhabi-2026-attended' then
        'Direct clients who booked or checked in for Abu Dhabi 2026. Marketing commercial follow-up only — Jenny still sends the thank-you from Operations.'
      else
        'Direct clients who enquired about or were marked interested in Abu Dhabi 2026 and did not book. Not a thank-you list.'
    end,
    updated_at = timezone('utc', now())
from abu
where audience.slug in ('abu-dhabi-2026-attended', 'abu-dhabi-2026-enquired')
  and audience.frozen = false
  and coalesce(audience.filter -> 'seriesKeys', '[]'::jsonb) @> '["abu-dhabi"]'::jsonb;

update public.marketing_audiences audience
set filter = jsonb_set(
      jsonb_set(
        audience.filter,
        '{raceIds}',
        coalesce(
          (select jsonb_agg(race.id order by race.event_date) from public.races race where race.season = 2026),
          '[]'::jsonb
        )
      ),
      '{seriesKeys}',
      '[]'::jsonb
    ),
    updated_at = timezone('utc', now())
where audience.slug = 'season-2026-booked'
  and audience.frozen = false
  and coalesce(jsonb_array_length(audience.filter -> 'raceIds'), 0) = 0;
