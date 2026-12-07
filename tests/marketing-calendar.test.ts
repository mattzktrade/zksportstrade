import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { describe, it } from "node:test"
import {
  addIsoDays,
  calendarPrepareState,
  generateSuggestedBeats,
  isNewsletterSendWindow,
  MARKETING_SPACING_DAYS,
  mergeCalendarRows,
  SEASON_OPEN_DAYS_BEFORE,
} from "../lib/crm/marketing-calendar"
import { isPriorityRaceSeries, normalizeRaceSeriesKey, raceSeriesKey } from "../lib/crm/race-series"

const races = [
  { id: "abudhabi-2026", name: "Abu Dhabi Grand Prix", eventDate: "2026-12-06", season: 2026 },
  { id: "australia-2027", name: "Australian Grand Prix", eventDate: "2027-03-08", season: 2027 },
  { id: "china-2027", name: "Chinese Grand Prix", eventDate: "2027-03-15", season: 2027 },
  { id: "japan-2027", name: "Japanese Grand Prix", eventDate: "2027-03-29", season: 2027 },
  { id: "italy-2027", name: "Italian Grand Prix", eventDate: "2027-09-06", season: 2027 },
  { id: "singapore-2027", name: "Singapore Grand Prix", eventDate: "2027-10-11", season: 2027 },
  { id: "abudhabi-2027", name: "Abu Dhabi Grand Prix", eventDate: "2027-12-06", season: 2027 },
]

describe("marketing calendar beats", () => {
  it("normalizes abudhabi and vegas series keys for priority matching", () => {
    assert.equal(raceSeriesKey("abudhabi-2026"), "abu-dhabi")
    assert.equal(normalizeRaceSeriesKey("vegas"), "las-vegas")
    assert.equal(isPriorityRaceSeries("abudhabi"), true)
    assert.equal(isPriorityRaceSeries("las-vegas"), true)
  })

  it("schedules ops thank-you, missed-it, and commercial follow-up off the event date", () => {
    const beats = generateSuggestedBeats(races, "2026-12-06")
    const abu = beats.filter((row) => row.raceId === "abudhabi-2026")
    const ops = abu.find((row) => row.beatKind === "ops_thank_you")
    const missed = abu.find((row) => row.beatKind === "enquired_missed")
    const commercial = abu.find((row) => row.beatKind === "attended_commercial")
    assert.equal(ops?.sendOn, "2026-12-06")
    assert.equal(ops?.readOnly, true)
    assert.equal(missed?.sendOn, addIsoDays("2026-12-06", 3))
    assert.equal(commercial?.sendOn, addIsoDays("2026-12-06", 14))
  })

  it("opens the next season from Australia, not Italian early bird", () => {
    const catalog = [
      ...races,
      { id: "qatar-2026", name: "Qatar Grand Prix", eventDate: "2026-11-29", season: 2026 },
      { id: "las-vegas-2026", name: "Las Vegas Grand Prix", eventDate: "2026-11-21", season: 2026 },
      {
        id: "afc-2027",
        name: "AFC Champions League Elite match",
        eventDate: "2027-01-04",
        season: 2027,
        category: "football",
      },
    ]
    const beats = generateSuggestedBeats(catalog, "2026-12-07")
    assert.equal(
      beats.some((row) => row.sendOn < "2026-12-07"),
      false,
    )
    assert.equal(
      beats.some((row) => row.beatKind === "early_bird_booked" || row.beatKind === "early_bird_enquired"),
      false,
    )
    assert.equal(
      beats.some(
        (row) =>
          row.raceId === "italy-2027" &&
          (row.beatKind === "availability" || row.beatKind === "last_chance" || row.beatKind === "season_open"),
      ),
      false,
    )
    assert.equal(
      beats.some((row) => /afc|champions league/i.test(row.eventName) || row.raceId === "afc-2027"),
      false,
    )

    const seasonOpen = beats.find((row) => row.beatKind === "season_open")
    assert.equal(seasonOpen?.raceId, "australia-2027")
    assert.equal(seasonOpen?.sendOn, addIsoDays("2027-03-08", -SEASON_OPEN_DAYS_BEFORE))
    assert.match(seasonOpen?.purpose ?? "", /2027 season open/i)
    assert.equal(beats[0]?.beatKind, "season_open")
    assert.equal(beats[0]?.raceId, "australia-2027")

    assert.ok(beats.some((row) => row.beatKind === "enquired_missed" && row.raceId === "abudhabi-2026"))
    assert.deepEqual(
      beats.filter((row) => row.raceId === "qatar-2026").map((row) => [row.beatKind, row.sendOn]),
      [["attended_commercial", "2026-12-13"]],
    )
    assert.equal(
      beats.some((row) => row.beatKind === "ops_thank_you" && row.raceId === "abudhabi-2026"),
      false,
    )
  })

  it("orders race availability by event date and spaces race pushes", () => {
    const beats = generateSuggestedBeats(races, "2026-12-07")
    const pushes = beats.filter((row) => row.beatKind === "availability" || row.beatKind === "last_chance")
    for (let i = 1; i < pushes.length; i += 1) {
      const gap = Math.abs(
        Date.parse(`${pushes[i]!.sendOn}T12:00:00Z`) - Date.parse(`${pushes[i - 1]!.sendOn}T12:00:00Z`),
      )
      assert.ok(gap >= MARKETING_SPACING_DAYS * 86_400_000)
    }
    const avail = pushes.filter((row) => row.beatKind === "availability")
    if (avail.length >= 2) {
      assert.ok(avail[0]!.sendOn <= avail[1]!.sendOn)
      assert.ok(
        races.findIndex((row) => row.id === avail[0]!.raceId) <=
          races.findIndex((row) => row.id === avail[1]!.raceId) ||
          avail[0]!.sendOn < avail[1]!.sendOn,
      )
    }
    const australia = avail.find((row) => row.raceId === "australia-2027")
    const china = avail.find((row) => row.raceId === "china-2027")
    if (australia && china) {
      assert.ok(australia.sendOn < china.sendOn)
    }
  })

  it("keeps saved drafts without resurrecting early-bird spam", () => {
    const rows = mergeCalendarRows({
      races,
      today: "2026-12-07",
      opsByRace: {},
      saved: [
        {
          id: "sent-1",
          beatKind: "attended_commercial",
          raceId: "abudhabi-2026",
          seriesKey: "abu-dhabi",
          sendOn: "2026-12-20",
          status: "sent",
          purpose: "next year",
          audienceId: null,
          newsletterId: "n1",
        },
      ],
    })
    assert.equal(
      rows.some((row) => row.beatKind === "early_bird_booked"),
      false,
    )
    assert.ok(rows.some((row) => row.beatKind === "season_open"))
  })

  it("flags copy that is due soon with no draft", () => {
    assert.equal(
      calendarPrepareState({ sendOn: "2026-12-10", status: "suggested", hasDraft: false, today: "2026-12-07" }),
      "overdue",
    )
    assert.equal(
      calendarPrepareState({ sendOn: "2027-01-01", status: "suggested", hasDraft: false, today: "2026-12-07" }),
      "needs_copy",
    )
    assert.equal(
      calendarPrepareState({ sendOn: "2026-12-10", status: "draft", hasDraft: true, today: "2026-12-07" }),
      "ok",
    )
    assert.equal(
      calendarPrepareState({ sendOn: "2026-09-10", status: "suggested", hasDraft: false, today: "2026-12-07" }),
      "ok",
    )
  })

  it("does not treat ops thank-you as a marketing newsletter", () => {
    const beats = generateSuggestedBeats(races, "2026-12-06")
    const ops = beats.find((row) => row.beatKind === "ops_thank_you")
    assert.equal(ops?.readOnly, true)
    const calendar = readFileSync("app/(admin)/admin/marketing/calendar/page.tsx", "utf8")
    assert.match(calendar, /Jenny/)
    const client = readFileSync("app/(admin)/admin/marketing/calendar/calendar-client.tsx", "utf8")
    assert.match(client, /Due this week/)
    assert.match(client, /Next 6 weeks/)
    const layout = readFileSync("components/admin-layout.tsx", "utf8")
    assert.match(layout, /href: "\/admin\/marketing\/calendar"/)
    assert.match(layout, /href: "\/admin\/marketing\/campaigns"/)
    assert.match(layout, /href: "\/admin\/marketing\/audiences"/)
    assert.match(layout, /href: "\/admin\/marketing\/newsletters"/)
    assert.match(layout, /href: "\/admin\/marketing\/follow-up"/)
  })

  it("sends scheduled newsletters in the Dubai morning window", () => {
    assert.equal(isNewsletterSendWindow(new Date("2026-12-07T06:30:00.000Z")), true)
    assert.equal(isNewsletterSendWindow(new Date("2026-12-07T12:00:00.000Z")), false)
  })
})
