-- Official 2027 FIA F1 calendar on races (Sunday = event_date).
-- Package dates follow via races_sync_packages_event_fields_trg.
-- Publish F1 listings on those 24 rounds; archive leftover 2027 F1 races (do not delete).

create temporary table f1_2027_calendar (
  id text primary key,
  event_date date not null,
  date_range text not null
);

insert into f1_2027_calendar (id, event_date, date_range) values
  ('bahrain-2027', '2027-03-14', '12 - 14 Mar'),
  ('saudi-2027', '2027-03-21', '19 - 21 Mar'),
  ('australia-2027', '2027-04-04', '02 - 04 Apr'),
  ('japan-2027', '2027-04-11', '09 - 11 Apr'),
  ('china-2027', '2027-04-18', '16 - 18 Apr'),
  ('miami-2027', '2027-05-02', '30 Apr - 02 May'),
  ('canada-2027', '2027-05-23', '21 - 23 May'),
  ('monaco-2027', '2027-06-06', '04 - 06 Jun'),
  ('portugal-2027', '2027-06-20', '18 - 20 Jun'),
  ('britain-2027', '2027-07-04', '02 - 04 Jul'),
  ('austria-2027', '2027-07-11', '09 - 11 Jul'),
  ('belgium-2027', '2027-07-25', '23 - 25 Jul'),
  ('hungary-2027', '2027-08-01', '30 Jul - 01 Aug'),
  ('italy-2027', '2027-09-05', '03 - 05 Sep'),
  ('madrid-2027', '2027-09-12', '10 - 12 Sep'),
  ('azerbaijan-2027', '2027-09-26', '24 - 26 Sep'),
  ('turkey-2027', '2027-10-03', '01 - 03 Oct'),
  ('singapore-2027', '2027-10-10', '08 - 10 Oct'),
  ('usa-2027', '2027-10-24', '22 - 24 Oct'),
  ('mexico-2027', '2027-10-31', '29 - 31 Oct'),
  ('brazil-2027', '2027-11-07', '05 - 07 Nov'),
  ('vegas-2027', '2027-11-20', '18 - 20 Nov'),
  ('qatar-2027', '2027-12-05', '03 - 05 Dec'),
  ('abudhabi-2027', '2027-12-12', '10 - 12 Dec');

update public.races as race
set
  event_date = calendar.event_date,
  date_range = calendar.date_range
from f1_2027_calendar as calendar
where race.id = calendar.id
  and (
    race.event_date is distinct from calendar.event_date
    or race.date_range is distinct from calendar.date_range
  );

update public.races
set is_archived = true
where season = 2027
  and id not in (select id from f1_2027_calendar)
  and (
    category is null
    or btrim(category) = ''
    or lower(btrim(category)) = 'formula_1'
  )
  and is_archived is distinct from true;

update public.packages as pkg
set
  is_hidden = true,
  sell_on_trade_portal = false
where pkg.race_id in (
  select race.id
  from public.races as race
  where race.season = 2027
    and race.is_archived = true
    and (
      race.category is null
      or btrim(race.category) = ''
      or lower(btrim(race.category)) = 'formula_1'
    )
)
  and (
    pkg.is_hidden is distinct from true
    or pkg.sell_on_trade_portal is distinct from false
  );

update public.packages as pkg
set
  is_hidden = false,
  sell_on_trade_portal = true
where pkg.race_id in (select id from f1_2027_calendar)
  and pkg.shell_parent_package_id is null
  and exists (
    select 1
    from public.races as race
    where race.id = pkg.race_id
      and (
        race.category is null
        or btrim(race.category) = ''
        or lower(btrim(race.category)) = 'formula_1'
      )
  )
  and (
    pkg.is_hidden is distinct from false
    or pkg.sell_on_trade_portal is distinct from true
  );

drop table f1_2027_calendar;
