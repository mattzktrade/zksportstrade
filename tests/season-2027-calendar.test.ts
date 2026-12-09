import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { generateNextSeasonRaces } from "../lib/catalog/generate-next-season-catalog"
import {
  F1_2027_CALENDAR,
  F1_2027_RACE_IDS,
  apply2027CalendarAdjustments,
} from "../lib/catalog/season-2027-calendar"
import { races2026 } from "../lib/seed-data"

test("2027 calendar has 24 official rounds with FIA Sundays and no Dates TBC", () => {
  assert.equal(F1_2027_RACE_IDS.length, 24)
  assert.equal(F1_2027_CALENDAR.bahrain.date, "2027-03-14")
  assert.equal(F1_2027_CALENDAR.bahrain.dateRange, "12 - 14 Mar")
  assert.equal(F1_2027_CALENDAR.portugal.date, "2027-06-20")
  assert.equal(F1_2027_CALENDAR.turkey.date, "2027-10-03")
  assert.equal(F1_2027_CALENDAR.abudhabi.date, "2027-12-12")
  assert.equal(F1_2027_CALENDAR.abudhabi.dateRange, "10 - 12 Dec")
  for (const round of Object.values(F1_2027_CALENDAR)) {
    assert.notEqual(round.dateRange, "Dates TBC")
  }
})

test("rolled-forward 2027 races use the official order and drop off-calendar rounds", () => {
  const next = generateNextSeasonRaces(races2026, 2027)
  assert.deepEqual(
    next.map((race) => race.id),
    F1_2027_RACE_IDS,
  )
  assert.equal(next.find((race) => race.id === "bahrain-2027")?.date, "2027-03-14")
  assert.equal(next.find((race) => race.id === "australia-2027")?.date, "2027-04-04")
  assert.equal(next.find((race) => race.id === "portugal-2027")?.dateRange, "18 - 20 Jun")
  assert.equal(next.find((race) => race.id === "turkey-2027")?.dateRange, "01 - 03 Oct")
  assert.equal(
    next.some((race) => race.id === "netherlands-2027" || race.id === "spain-2027" || race.id === "bahrain-malaysia-2027"),
    false,
  )
  assert.equal(
    next.some((race) => race.dateRange === "Dates TBC"),
    false,
  )
})

test("calendar adjustments still insert Portugal and Turkey when they are missing", () => {
  const adjusted = apply2027CalendarAdjustments([
    {
      id: "monaco-2027",
      name: "Monaco Grand Prix",
      shortName: "Monaco",
      location: "Monte Carlo",
      country: "Monaco",
      countryCode: "MC",
      date: "2027-06-07",
      dateRange: "Dates TBC",
      image: "/images/circuits/monaco.jpg",
      packagesAvailable: 0,
      lowestPrice: 0,
      season: 2027,
    },
  ])
  assert.equal(adjusted.some((race) => race.id === "portugal-2027"), true)
  assert.equal(adjusted.some((race) => race.id === "turkey-2027"), true)
  assert.equal(adjusted.find((race) => race.id === "monaco-2027")?.date, "2027-06-06")
})

test("live 2027 migration stamps official dates and publishes F1 listings", () => {
  const sql = readFileSync("supabase/migrations/20261209120000_2027_season_live_calendar.sql", "utf8")
  assert.match(sql, /bahrain-2027',\s*'2027-03-14'/)
  assert.match(sql, /portugal-2027',\s*'2027-06-20'/)
  assert.match(sql, /turkey-2027',\s*'2027-10-03'/)
  assert.match(sql, /abudhabi-2027',\s*'2027-12-12'/)
  assert.match(sql, /is_hidden = false/)
  assert.match(sql, /sell_on_trade_portal = true/)
  assert.match(sql, /shell_parent_package_id is null/)
  assert.match(sql, /is_archived = true/)
  assert.doesNotMatch(sql, /Dates TBC/)
  assert.doesNotMatch(sql, /delete from public.races/)
})
