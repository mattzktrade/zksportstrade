"use client"

import { useMemo, useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { createNewsletterFromBeat, saveCalendarItem, skipCalendarItem } from "@/app/(admin)/admin/marketing/actions"
import {
  addIsoDays,
  beatFamily,
  beatFamilyLabel,
  type CalendarRow,
  type MarketingBeatFamily,
} from "@/lib/crm/marketing-calendar"
import { cn } from "@/lib/utils"

export function MarketingCalendarClient({
  rows,
  races,
  today,
}: {
  rows: CalendarRow[]
  races: Array<{ id: string; name: string }>
  today: string
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [status, setStatus] = useState("all")
  const [eventId, setEventId] = useState("all")
  const [customPurpose, setCustomPurpose] = useState("")
  const [customDate, setCustomDate] = useState("")

  const filtered = useMemo(() => {
    return rows.filter((row) => {
      if (status !== "all" && row.status !== status) return false
      if (eventId !== "all" && row.raceId !== eventId) return false
      return true
    })
  }, [rows, status, eventId])

  const active = filtered.filter((row) => row.status !== "skipped")
  const weekEnd = addIsoDays(today, 7)
  const sixWeekEnd = addIsoDays(today, 42)

  const dueThisWeek = active.filter((row) => row.sendOn >= today && row.sendOn < weekEnd)
  const nextSixWeeks = active.filter((row) => row.sendOn >= weekEnd && row.sendOn < sixWeekEnd)
  const later = active.filter((row) => row.sendOn >= sixWeekEnd)
  const laterMonths = useMemo(() => {
    const groups = new Map<string, CalendarRow[]>()
    for (const row of later) {
      const key = row.sendOn.slice(0, 7)
      const list = groups.get(key) ?? []
      list.push(row)
      groups.set(key, list)
    }
    return [...groups.entries()]
  }, [later])

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-border bg-card px-4 py-3 text-[12px] leading-relaxed text-muted-foreground">
        <p className="font-medium text-foreground">How the slate works</p>
        <p className="mt-1">
          Post-event follow-ups after each GP. One season-open send 90 days before the next opener (Australia first).
          Race pushes open about 10 weeks out, in race order, spaced so we are not emailing every week for every circuit.
          Jenny’s thank-you stays in Operations.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          className="h-8 rounded-md border border-border bg-white px-2 text-[12px]"
        >
          <option value="all">All statuses</option>
          <option value="suggested">Suggested</option>
          <option value="draft">Draft</option>
          <option value="scheduled">Scheduled</option>
          <option value="sent">Sent</option>
          <option value="skipped">Skipped</option>
        </select>
        <select
          value={eventId}
          onChange={(event) => setEventId(event.target.value)}
          className="h-8 rounded-md border border-border bg-white px-2 text-[12px]"
        >
          <option value="all">All events</option>
          {races.map((race) => (
            <option key={race.id} value={race.id}>
              {race.name}
            </option>
          ))}
        </select>
      </div>

      <form
        className="flex flex-wrap items-end gap-2 rounded-xl border border-border bg-card p-3"
        onSubmit={(event) => {
          event.preventDefault()
          start(async () => {
            const result = await saveCalendarItem({ purpose: customPurpose, sendOn: customDate, beatKind: "custom" })
            if (!result.ok) toast.error(result.message)
            else {
              toast.success(result.message)
              setCustomPurpose("")
              router.refresh()
            }
          })
        }}
      >
        <label className="text-[11px] text-muted-foreground">
          Add a send
          <input
            value={customPurpose}
            onChange={(event) => setCustomPurpose(event.target.value)}
            className="mt-1 block h-8 w-64 rounded-md border px-2 text-[12px]"
            placeholder="January: Monaco early hold"
          />
        </label>
        <label className="text-[11px] text-muted-foreground">
          Date
          <input
            type="date"
            value={customDate}
            onChange={(event) => setCustomDate(event.target.value)}
            className="mt-1 block h-8 rounded-md border px-2 text-[12px]"
          />
        </label>
        <button type="submit" disabled={pending} className="h-8 rounded-md bg-slate-900 px-3 text-[12px] font-semibold text-white">
          Add
        </button>
      </form>

      <CalendarSection
        title="Due this week"
        hint="Write or skip these first."
        rows={dueThisWeek}
        empty="Nothing due in the next 7 days."
        today={today}
        pending={pending}
        start={start}
        router={router}
        emphasis
      />
      <CalendarSection
        title="Next 6 weeks"
        hint="Coming slate in race order."
        rows={nextSixWeeks}
        empty="No sends in this window."
        today={today}
        pending={pending}
        start={start}
        router={router}
      />
      <section className="space-y-3">
        <div>
          <h2 className="text-[13px] font-semibold text-foreground">Later</h2>
          <p className="text-[11px] text-muted-foreground">Further out — open a month when you need it.</p>
        </div>
        {laterMonths.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">Nothing further out.</p>
        ) : (
          laterMonths.map(([month, items]) => (
            <details key={month} className="group rounded-xl border border-border bg-card">
              <summary className="cursor-pointer list-none px-4 py-3 text-[12px] font-semibold text-foreground marker:content-none [&::-webkit-details-marker]:hidden">
                <span className="flex items-center justify-between gap-2">
                  <span>
                    {new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric" })}
                  </span>
                  <span className="text-[11px] font-medium text-muted-foreground">{items.length} send{items.length === 1 ? "" : "s"}</span>
                </span>
              </summary>
              <div className="space-y-2 border-t border-border px-3 py-3">
                {items.map((row) => (
                  <CalendarCard key={row.key} row={row} today={today} pending={pending} start={start} router={router} />
                ))}
              </div>
            </details>
          ))
        )}
      </section>

      {races.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">Add events in Inventory before the calendar can suggest sends.</p>
      ) : null}
    </div>
  )
}

function CalendarSection({
  title,
  hint,
  rows,
  empty,
  today,
  pending,
  start,
  router,
  emphasis,
}: {
  title: string
  hint: string
  rows: CalendarRow[]
  empty: string
  today: string
  pending: boolean
  start: (fn: () => Promise<void>) => void
  router: ReturnType<typeof useRouter>
  emphasis?: boolean
}) {
  return (
    <section className="space-y-2">
      <div>
        <h2 className={cn("text-[13px] font-semibold", emphasis ? "text-primary" : "text-foreground")}>{title}</h2>
        <p className="text-[11px] text-muted-foreground">{hint}</p>
      </div>
      {rows.length === 0 ? <p className="text-[13px] text-muted-foreground">{empty}</p> : null}
      {rows.map((row) => (
        <CalendarCard key={row.key} row={row} today={today} pending={pending} start={start} router={router} />
      ))}
    </section>
  )
}

function familyChipClass(family: MarketingBeatFamily): string {
  switch (family) {
    case "ops":
      return "bg-slate-100 text-slate-700"
    case "post_event":
      return "bg-amber-50 text-amber-800"
    case "season_open":
      return "bg-emerald-50 text-emerald-800"
    case "race_push":
      return "bg-sky-50 text-sky-800"
    case "custom":
      return "bg-violet-50 text-violet-800"
  }
}

function CalendarCard({
  row,
  today,
  pending,
  start,
  router,
}: {
  row: CalendarRow
  today: string
  pending: boolean
  start: (fn: () => Promise<void>) => void
  router: ReturnType<typeof useRouter>
}) {
  const family = beatFamily(row.beatKind)
  return (
    <article className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn("rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide", familyChipClass(family))}>
              {beatFamilyLabel(family)}
            </span>
            <span className="text-[11px] text-muted-foreground">
              {new Date(`${row.sendOn}T12:00:00Z`).toLocaleDateString("en-GB", {
                weekday: "short",
                day: "numeric",
                month: "short",
                year: "numeric",
              })}
            </span>
          </div>
          <h3 className="text-[14px] font-semibold text-foreground">{row.purpose}</h3>
          <p className="text-[12px] text-muted-foreground">
            {row.eventName}
            {" · "}
            {row.status}
            {row.newsletterName ? ` · ${row.newsletterName}` : ""}
            {row.audienceName ? ` · ${row.audienceName}` : ""}
            {row.readOnly ? " · Operations thank-you (not a newsletter)" : ""}
          </p>
          {row.prepare === "overdue" ? (
            <p className="text-[11px] font-semibold text-primary">
              {row.sendOn < today ? "Due now" : "Needs copy — send date is within 7 days"}
            </p>
          ) : row.prepare === "needs_copy" ? (
            <p className="text-[11px] font-medium text-amber-700">Needs copy</p>
          ) : null}
          {row.ops ? (
            <p className="text-[11px] text-muted-foreground">
              Ops: {row.ops.due} due · {row.ops.sent} sent · {row.ops.skipped} skipped
            </p>
          ) : null}
          {row.stats && row.status === "sent" ? (
            <p className="text-[11px] text-muted-foreground">
              {row.stats.sent} sent · {row.stats.clicks} clicks · {row.stats.enquiries} enquiries · {row.stats.bookings}{" "}
              bookings
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {row.readOnly ? (
            <Link href="/admin/operations" className="rounded-md border px-3 py-1.5 text-[12px] font-medium">
              Open Operations
            </Link>
          ) : row.newsletterId ? (
            <Link href={`/admin/marketing/newsletters/${row.newsletterId}`} className="rounded-md border px-3 py-1.5 text-[12px] font-medium">
              Open draft
            </Link>
          ) : (
            <button
              type="button"
              disabled={pending}
              className="rounded-md bg-primary px-3 py-1.5 text-[12px] font-semibold text-white"
              onClick={() =>
                start(async () => {
                  const result = await createNewsletterFromBeat({
                    beatKind: row.beatKind,
                    raceId: row.raceId,
                    purpose: row.purpose,
                    sendOn: row.sendOn,
                    savedId: row.savedId,
                    audienceId: row.audienceId,
                  })
                  if (!result.ok) toast.error(result.message)
                  else if (result.id) router.push(`/admin/marketing/newsletters/${result.id}`)
                })
              }
            >
              Write this send
            </button>
          )}
          {!row.readOnly ? (
            <button
              type="button"
              disabled={pending}
              className="rounded-md border px-3 py-1.5 text-[12px]"
              onClick={() =>
                start(async () => {
                  const result = await skipCalendarItem({
                    id: row.savedId,
                    skip: row.status !== "skipped",
                    beatKind: row.beatKind,
                    raceId: row.raceId,
                    sendOn: row.sendOn,
                    purpose: row.purpose,
                  })
                  if (!result.ok) toast.error(result.message)
                  else router.refresh()
                })
              }
            >
              {row.status === "skipped" ? "Restore" : "Skip"}
            </button>
          ) : null}
        </div>
      </div>
    </article>
  )
}
