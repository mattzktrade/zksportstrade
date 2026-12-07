import { isFormula1CatalogEvent } from "@/lib/catalog/event-categories"
import {
  isPriorityRaceSeries,
  raceSeriesKey,
  raceSeriesPriority,
} from "@/lib/crm/race-series"

export const MARKETING_BEAT_KINDS = [
  "ops_thank_you",
  "enquired_missed",
  "attended_commercial",
  "season_open",
  "early_bird_booked",
  "early_bird_enquired",
  "availability",
  "last_chance",
  "custom",
] as const

export type MarketingBeatKind = (typeof MARKETING_BEAT_KINDS)[number]

export const MARKETING_CALENDAR_STATUSES = [
  "suggested",
  "draft",
  "scheduled",
  "sent",
  "skipped",
] as const

export type MarketingCalendarStatus = (typeof MARKETING_CALENDAR_STATUSES)[number]

export type MarketingBeatFamily = "ops" | "post_event" | "season_open" | "race_push" | "custom"

export type MarketingCalendarRace = {
  id: string
  name: string
  eventDate: string | null
  season: number | null
  image?: string | null
  category?: string | null
}

export type SavedCalendarItem = {
  id: string
  beatKind: MarketingBeatKind
  raceId: string | null
  seriesKey: string | null
  sendOn: string
  status: MarketingCalendarStatus
  purpose: string
  audienceId: string | null
  newsletterId: string | null
  audienceName?: string | null
  newsletterName?: string | null
  stats?: { sent: number; clicks: number; enquiries: number; bookings: number } | null
}

export type OpsThankYouSummary = {
  due: number
  sent: number
  skipped: number
}

export type SuggestedBeat = {
  key: string
  beatKind: MarketingBeatKind
  raceId: string
  seriesKey: string
  eventName: string
  sendOn: string
  purpose: string
  readOnly: boolean
}

export type CalendarRow = {
  key: string
  savedId: string | null
  beatKind: MarketingBeatKind
  raceId: string | null
  seriesKey: string
  eventName: string
  sendOn: string
  status: MarketingCalendarStatus
  purpose: string
  readOnly: boolean
  audienceId: string | null
  newsletterId: string | null
  audienceName: string | null
  newsletterName: string | null
  prepare: "ok" | "needs_copy" | "overdue"
  href: string | null
  stats: { sent: number; clicks: number; enquiries: number; bookings: number } | null
  ops: OpsThankYouSummary | null
}

/** Days before the next-season opener for the single season-open send. */
export const SEASON_OPEN_DAYS_BEFORE = 90
/** Race push: availability window. */
export const AVAILABILITY_DAYS_BEFORE = 70
/** Race push horizon from today. */
export const AVAILABILITY_HORIZON_DAYS = 120
/** Priority last-chance window. */
export const LAST_CHANCE_DAYS_BEFORE = 35
export const LAST_CHANCE_HORIZON_DAYS = 90
/** Min gap between auto marketing suggestions. */
export const MARKETING_SPACING_DAYS = 7

export function addIsoDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate.slice(0, 10)}T12:00:00.000Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export function isoDateOnly(value: string | Date): string {
  if (typeof value === "string") return value.slice(0, 10)
  return value.toISOString().slice(0, 10)
}

export function daysUntil(sendOn: string, today: string): number {
  const send = Date.parse(`${sendOn}T12:00:00.000Z`)
  const now = Date.parse(`${today}T12:00:00.000Z`)
  return Math.round((send - now) / 86_400_000)
}

/** Suggested beats are never backdated. Missed windows stay missed. */
export function shouldSuggestBeat(_kind: MarketingBeatKind, sendOn: string, today: string): boolean {
  return daysUntil(sendOn, today) >= 0
}

export function isFormula1MarketingRace(category: string | null | undefined): boolean {
  return isFormula1CatalogEvent(category)
}

export function beatFamily(kind: MarketingBeatKind): MarketingBeatFamily {
  switch (kind) {
    case "ops_thank_you":
      return "ops"
    case "enquired_missed":
    case "attended_commercial":
      return "post_event"
    case "season_open":
      return "season_open"
    case "availability":
    case "last_chance":
    case "early_bird_booked":
    case "early_bird_enquired":
      return "race_push"
    case "custom":
      return "custom"
  }
}

export function beatFamilyLabel(family: MarketingBeatFamily): string {
  switch (family) {
    case "ops":
      return "Ops"
    case "post_event":
      return "Post-event"
    case "season_open":
      return "Season open"
    case "race_push":
      return "Race push"
    case "custom":
      return "Custom"
  }
}

function marketingBeatRank(kind: MarketingBeatKind): number {
  switch (kind) {
    case "enquired_missed":
    case "attended_commercial":
      return 0
    case "season_open":
      return 1
    case "last_chance":
      return 2
    case "availability":
      return 3
    case "early_bird_booked":
    case "early_bird_enquired":
      return 4
    case "custom":
      return 5
    case "ops_thank_you":
      return 99
  }
}

export function calendarPrepareState(input: {
  sendOn: string
  status: MarketingCalendarStatus
  hasDraft: boolean
  today: string
}): "ok" | "needs_copy" | "overdue" {
  if (input.status === "sent" || input.status === "skipped") return "ok"
  if (input.status === "draft" || input.status === "scheduled" || input.hasDraft) return "ok"
  const days = daysUntil(input.sendOn, input.today)
  if (days < 0) return "ok"
  if (days <= 7) return "overdue"
  if (days <= 30) return "needs_copy"
  return "ok"
}

export function beatPurpose(kind: MarketingBeatKind, eventName: string, season?: number | null): string {
  switch (kind) {
    case "ops_thank_you":
      return `Jenny’s thank-you after ${eventName}`
    case "enquired_missed":
      return `Still interested after ${eventName}`
    case "attended_commercial":
      return `Next-year hold after ${eventName}`
    case "season_open": {
      const year = season ?? ""
      return year
        ? `${year} season open — early holds from ${eventName}`
        : `Season open — early holds from ${eventName}`
    }
    case "early_bird_booked":
      return `Early bird for last year’s bookers (${eventName})`
    case "early_bird_enquired":
      return `Early bird for last year’s enquiries (${eventName})`
    case "availability":
      return `10 weeks out — ${eventName}`
    case "last_chance":
      return `5 weeks out — last chance (${eventName})`
    case "custom":
      return eventName
  }
}

function formula1Races(races: MarketingCalendarRace[]): MarketingCalendarRace[] {
  return races.filter((race) => race.eventDate && isFormula1MarketingRace(race.category))
}

function seasonOpeners(races: MarketingCalendarRace[]): MarketingCalendarRace[] {
  const bySeason = new Map<number, MarketingCalendarRace>()
  for (const race of formula1Races(races)) {
    const season = race.season ?? Number(/(\d{4})$/.exec(race.id)?.[1] ?? "")
    if (!Number.isFinite(season) || !race.eventDate) continue
    const current = bySeason.get(season)
    if (!current || (current.eventDate && race.eventDate < current.eventDate)) {
      bySeason.set(season, race)
    }
  }
  return [...bySeason.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, race]) => race)
}

function isRacePushKind(kind: MarketingBeatKind): boolean {
  return (
    kind === "availability" ||
    kind === "last_chance" ||
    kind === "early_bird_booked" ||
    kind === "early_bird_enquired"
  )
}

/**
 * Ops, post-event, and season-open always stay.
 * Race pushes are dropped when they land within MARKETING_SPACING_DAYS of any kept send.
 */
export function thinMarketingBeats(beats: SuggestedBeat[]): SuggestedBeat[] {
  const always = beats
    .filter((row) => !isRacePushKind(row.beatKind))
    .sort((a, b) => {
      if (a.sendOn !== b.sendOn) return a.sendOn.localeCompare(b.sendOn)
      return marketingBeatRank(a.beatKind) - marketingBeatRank(b.beatKind)
    })
  const pushes = beats
    .filter((row) => isRacePushKind(row.beatKind))
    .sort((a, b) => {
      if (a.sendOn !== b.sendOn) return a.sendOn.localeCompare(b.sendOn)
      const rank = marketingBeatRank(a.beatKind) - marketingBeatRank(b.beatKind)
      if (rank !== 0) return rank
      const pri = raceSeriesPriority(a.seriesKey) - raceSeriesPriority(b.seriesKey)
      if (pri !== 0) return pri
      return a.eventName.localeCompare(b.eventName)
    })

  const kept = [...always]
  for (const beat of pushes) {
    const conflicts = kept.some(
      (row) => Math.abs(daysUntil(beat.sendOn, row.sendOn)) < MARKETING_SPACING_DAYS,
    )
    if (conflicts) continue
    kept.push(beat)
  }
  return kept.sort((a, b) => {
    if (a.sendOn !== b.sendOn) return a.sendOn.localeCompare(b.sendOn)
    return marketingBeatRank(a.beatKind) - marketingBeatRank(b.beatKind)
  })
}

export function generateSuggestedBeats(
  races: MarketingCalendarRace[],
  today: string,
): SuggestedBeat[] {
  const f1 = formula1Races(races)
  const out: SuggestedBeat[] = []

  for (const race of f1) {
    if (!race.eventDate) continue
    const series = raceSeriesKey(race.id)
    const eventName = race.name
    const postEvent: Array<{ kind: MarketingBeatKind; sendOn: string; readOnly?: boolean }> = [
      { kind: "ops_thank_you", sendOn: race.eventDate, readOnly: true },
      { kind: "enquired_missed", sendOn: addIsoDays(race.eventDate, 3) },
      { kind: "attended_commercial", sendOn: addIsoDays(race.eventDate, 14) },
    ]
    for (const beat of postEvent) {
      if (!shouldSuggestBeat(beat.kind, beat.sendOn, today)) continue
      out.push({
        key: `${beat.kind}:${race.id}`,
        beatKind: beat.kind,
        raceId: race.id,
        seriesKey: series,
        eventName,
        sendOn: beat.sendOn,
        purpose: beatPurpose(beat.kind, eventName, race.season),
        readOnly: Boolean(beat.readOnly),
      })
    }

    const daysToEvent = daysUntil(race.eventDate, today)
    if (daysToEvent >= 0 && daysToEvent <= AVAILABILITY_HORIZON_DAYS) {
      const sendOn = addIsoDays(race.eventDate, -AVAILABILITY_DAYS_BEFORE)
      if (shouldSuggestBeat("availability", sendOn, today)) {
        out.push({
          key: `availability:${race.id}`,
          beatKind: "availability",
          raceId: race.id,
          seriesKey: series,
          eventName,
          sendOn,
          purpose: beatPurpose("availability", eventName, race.season),
          readOnly: false,
        })
      }
    }

    if (
      isPriorityRaceSeries(series) &&
      daysToEvent >= 0 &&
      daysToEvent <= LAST_CHANCE_HORIZON_DAYS
    ) {
      const sendOn = addIsoDays(race.eventDate, -LAST_CHANCE_DAYS_BEFORE)
      if (shouldSuggestBeat("last_chance", sendOn, today)) {
        out.push({
          key: `last_chance:${race.id}`,
          beatKind: "last_chance",
          raceId: race.id,
          seriesKey: series,
          eventName,
          sendOn,
          purpose: beatPurpose("last_chance", eventName, race.season),
          readOnly: false,
        })
      }
    }
  }

  for (const opener of seasonOpeners(f1)) {
    if (!opener.eventDate || opener.season == null) continue
    const sendOn = addIsoDays(opener.eventDate, -SEASON_OPEN_DAYS_BEFORE)
    if (!shouldSuggestBeat("season_open", sendOn, today)) continue
    out.push({
      key: `season_open:${opener.season}`,
      beatKind: "season_open",
      raceId: opener.id,
      seriesKey: raceSeriesKey(opener.id),
      eventName: opener.name,
      sendOn,
      purpose: beatPurpose("season_open", opener.name, opener.season),
      readOnly: false,
    })
  }

  return thinMarketingBeats(out)
}

export function mergeCalendarRows(input: {
  races: MarketingCalendarRace[]
  saved: SavedCalendarItem[]
  opsByRace: Record<string, OpsThankYouSummary>
  today: string
}): CalendarRow[] {
  const racesById = new Map(input.races.map((row) => [row.id, row]))
  const savedByKey = new Map(
    input.saved.map((row) => [`${row.beatKind}:${row.raceId ?? row.seriesKey ?? row.id}`, row]),
  )
  const suggested = generateSuggestedBeats(input.races, input.today)
  const usedSaved = new Set<string>()
  const rows: CalendarRow[] = []

  for (const beat of suggested) {
    if (!shouldSuggestBeat(beat.beatKind, beat.sendOn, input.today)) continue
    const saved =
      savedByKey.get(beat.key) ??
      input.saved.find((row) => row.beatKind === beat.beatKind && row.raceId === beat.raceId) ??
      (beat.beatKind === "season_open"
        ? input.saved.find((row) => row.beatKind === "season_open" && row.sendOn === beat.sendOn)
        : undefined)
    if (saved) usedSaved.add(saved.id)
    const race = racesById.get(beat.raceId)
    const ops = beat.beatKind === "ops_thank_you" ? (input.opsByRace[beat.raceId] ?? { due: 0, sent: 0, skipped: 0 }) : null
    const status: MarketingCalendarStatus = saved?.status
      ?? (beat.beatKind === "ops_thank_you" && ops && ops.due === 0 && ops.sent + ops.skipped > 0
        ? "sent"
        : "suggested")
    const hasDraft = Boolean(saved?.newsletterId) || status === "draft" || status === "scheduled"
    rows.push({
      key: beat.key,
      savedId: saved?.id ?? null,
      beatKind: beat.beatKind,
      raceId: beat.raceId,
      seriesKey: beat.seriesKey,
      eventName: race?.name ?? beat.eventName,
      sendOn: saved?.sendOn ?? beat.sendOn,
      status,
      purpose: saved?.purpose ?? beat.purpose,
      readOnly: beat.readOnly,
      audienceId: saved?.audienceId ?? null,
      newsletterId: saved?.newsletterId ?? null,
      audienceName: saved?.audienceName ?? null,
      newsletterName: saved?.newsletterName ?? null,
      prepare: calendarPrepareState({
        sendOn: saved?.sendOn ?? beat.sendOn,
        status,
        hasDraft,
        today: input.today,
      }),
      href: beat.readOnly ? "/admin/operations" : saved?.newsletterId ? `/admin/marketing/newsletters/${saved.newsletterId}` : null,
      stats: saved?.stats ?? null,
      ops,
    })
  }

  for (const saved of input.saved) {
    if (usedSaved.has(saved.id)) continue
    const keepPastSaved =
      saved.status === "draft" ||
      saved.status === "scheduled" ||
      saved.status === "sent" ||
      Boolean(saved.newsletterId)
    if (!keepPastSaved && saved.sendOn < input.today) continue
    const race = saved.raceId ? racesById.get(saved.raceId) : null
    rows.push({
      key: `saved:${saved.id}`,
      savedId: saved.id,
      beatKind: saved.beatKind,
      raceId: saved.raceId,
      seriesKey: saved.seriesKey || raceSeriesKey(saved.raceId),
      eventName: race?.name ?? saved.purpose,
      sendOn: saved.sendOn,
      status: saved.status,
      purpose: saved.purpose,
      readOnly: false,
      audienceId: saved.audienceId,
      newsletterId: saved.newsletterId,
      audienceName: saved.audienceName ?? null,
      newsletterName: saved.newsletterName ?? null,
      prepare: calendarPrepareState({
        sendOn: saved.sendOn,
        status: saved.status,
        hasDraft: Boolean(saved.newsletterId),
        today: input.today,
      }),
      href: saved.newsletterId ? `/admin/marketing/newsletters/${saved.newsletterId}` : null,
      stats: saved.stats ?? null,
      ops: null,
    })
  }

  return rows.sort((a, b) => {
    if (a.sendOn !== b.sendOn) return a.sendOn.localeCompare(b.sendOn)
    const pri = raceSeriesPriority(a.seriesKey) - raceSeriesPriority(b.seriesKey)
    if (pri !== 0) return pri
    return a.purpose.localeCompare(b.purpose)
  })
}

export function isNewsletterSendWindow(now: Date, timeZone = "Asia/Dubai"): boolean {
  const hourText = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "numeric",
    hourCycle: "h23",
  }).format(now)
  const hour = Number.parseInt(hourText, 10)
  return hour >= 9 && hour < 11
}
