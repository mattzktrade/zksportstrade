-- Allow the single season-open calendar beat (replaces per-race early-bird spam).

alter table public.marketing_calendar_items
  drop constraint if exists marketing_calendar_items_kind_check;

alter table public.marketing_calendar_items
  add constraint marketing_calendar_items_kind_check check (
    beat_kind in (
      'ops_thank_you',
      'enquired_missed',
      'attended_commercial',
      'season_open',
      'early_bird_booked',
      'early_bird_enquired',
      'availability',
      'last_chance',
      'custom'
    )
  );
