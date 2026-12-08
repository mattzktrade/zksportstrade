"use client"

import Link from "next/link"
import { useEffect, useMemo, useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { ChevronLeft, ChevronRight, Plus, Search } from "lucide-react"
import { toast } from "sonner"
import {
  addAudienceSnapshotMember,
  removeAudienceSnapshotMember,
  saveMarketingAudience,
  saveMarketingNewsletter,
  setAudienceMemberOverride,
  splitMarketingAudience,
} from "@/app/(admin)/admin/marketing/actions"
import { emptyNewsletterBody } from "@/lib/crm/marketing-newsletter-html"
import { MARKETING_NEWSLETTERS_HREF } from "@/lib/crm/marketing-paths"
import type { MarketingNewsletterListRow } from "@/lib/crm/marketing-newsletters-store"
import { AdminDesktopTable, AdminMobileList } from "@/components/admin/admin-page-kit"
import { EventFilter, type EventFilterOption } from "@/components/admin/event-filter"
import { pageSearchProps } from "@/lib/browser/laptop-qol"
import {
  MARKETING_RELATIONSHIPS,
  MARKETING_RELATIONSHIP_LABELS,
  orderPairedAudiences,
  resolveAudienceLocal,
  sendBlockReason,
  summarizeSendability,
  type AudienceOverrideRow,
  type LeftOutMember,
  type MarketingAudienceFilter,
  type MarketingAudienceMember,
  type MarketingRelationship,
  type MembershipReason,
  type ResolvedAudience,
} from "@/lib/crm/marketing-audience"
import type { MarketingAudienceRow } from "@/lib/crm/marketing-audiences-store"
import { adminAccountPath } from "@/lib/crm/profile-links"
import { raceSeriesKey } from "@/lib/crm/race-series"
import { cn } from "@/lib/utils"

const MEMBER_PAGE_SIZE = 50

type SpendBand = "any" | "none" | "under10" | "over10"

type FilterState = {
  relationship: MarketingRelationship
  raceIds: string[]
  allYears: boolean
  excludeTrade: boolean
  lifecycle: "" | "lead" | "client"
  spendBand: SpendBand
}

type ListTab = "members" | "blocked" | "leftOut"

function filterFromAudience(filter: MarketingAudienceFilter, events: EventFilterOption[]): FilterState {
  const seriesKeys = filter.seriesKeys ?? []
  let raceIds = filter.raceIds ?? []
  if (raceIds.length === 0 && seriesKeys.length > 0) {
    const keys = new Set(seriesKeys)
    raceIds = events.filter((event) => keys.has(raceSeriesKey(event.id))).map((event) => event.id)
  }
  let spendBand: SpendBand = "any"
  if (filter.spendMax === 0) spendBand = "none"
  else if (filter.spendMin === 0.01 && filter.spendMax === 9999.99) spendBand = "under10"
  else if ((filter.spendMin ?? 0) >= 10000) spendBand = "over10"
  const relationship = (MARKETING_RELATIONSHIPS as readonly string[]).includes(filter.relationship ?? "")
    ? (filter.relationship as MarketingRelationship)
    : "enquired"
  return {
    relationship,
    raceIds,
    allYears: seriesKeys.length > 0,
    excludeTrade: filter.excludeTrade !== false,
    lifecycle: filter.lifecycle === "lead" || filter.lifecycle === "client" ? filter.lifecycle : "",
    spendBand,
  }
}

function buildFilter(input: FilterState): MarketingAudienceFilter {
  const seriesKeys = input.allYears ? [...new Set(input.raceIds.map((id) => raceSeriesKey(id)).filter(Boolean))] : []
  return {
    relationship: input.relationship,
    raceIds: input.allYears ? [] : input.raceIds,
    seriesKeys,
    excludeTrade: input.excludeTrade,
    lifecycle: input.lifecycle || null,
    spendMin:
      input.spendBand === "over10" ? 10000 : input.spendBand === "under10" ? 0.01 : input.spendBand === "none" ? 0 : null,
    spendMax: input.spendBand === "none" ? 0 : input.spendBand === "under10" ? 9999.99 : null,
  }
}

function sameFilter(a: MarketingAudienceFilter, b: MarketingAudienceFilter): boolean {
  const norm = (filter: MarketingAudienceFilter) =>
    JSON.stringify({
      relationship: filter.relationship ?? "enquired",
      raceIds: [...(filter.raceIds ?? [])].sort(),
      seriesKeys: [...(filter.seriesKeys ?? [])].sort(),
      excludeTrade: filter.excludeTrade !== false,
      lifecycle: filter.lifecycle ?? null,
      spendMin: filter.spendMin ?? null,
      spendMax: filter.spendMax ?? null,
    })
  return norm(a) === norm(b)
}

function useRaceLabels(events: EventFilterOption[]) {
  return useMemo(() => new Map(events.map((event) => [event.id, event.label])), [events])
}

function reasonText(reason: MembershipReason | undefined, labels: Map<string, string>): string {
  if (!reason) return "Matched"
  if (reason.kind === "added") return "Added by hand"
  if (reason.kind === "snapshot") return "On the snapshot"
  const race = labels.get(reason.raceId) ?? reason.raceId
  const refs = reason.refs.length > 0 ? ` · ${reason.refs.slice(0, 2).join(", ")}` : ""
  switch (reason.kind) {
    case "booked":
      return `Booked ${race}${refs}`
    case "attended":
      return `Attended ${race}`
    case "booking_form":
      return `Booking form out for ${race}`
    case "enquired":
      return `Enquired about ${race}, did not book`
    case "interested":
      return `Marked interested in ${race}`
  }
}

function unspecifiedAccountCount(leftOut: LeftOutMember[]): number {
  return new Set(
    leftOut.filter((row) => row.reason === "Account has no type set").map((row) => row.member.accountId),
  ).size
}

function matchesPerson(row: MarketingAudienceMember, query: string) {
  if (!query) return true
  return (
    row.name.toLowerCase().includes(query) ||
    (row.email ?? "").toLowerCase().includes(query) ||
    row.accountName.toLowerCase().includes(query)
  )
}

function pageWindow(current: number, total: number): Array<number | "gap"> {
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1)
  const marks = new Set([1, total, current - 1, current, current + 1])
  if (current <= 3) {
    marks.add(2)
    marks.add(3)
    marks.add(4)
  }
  if (current >= total - 2) {
    marks.add(total - 3)
    marks.add(total - 2)
    marks.add(total - 1)
  }
  const nums = [...marks].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b)
  const out: Array<number | "gap"> = []
  let prev = 0
  for (const n of nums) {
    if (prev && n - prev > 1) out.push("gap")
    out.push(n)
    prev = n
  }
  return out
}

function ListPager({
  page,
  pageCount,
  total,
  onPage,
}: {
  page: number
  pageCount: number
  total: number
  onPage: (page: number) => void
}) {
  if (total === 0) return null
  const start = (page - 1) * MEMBER_PAGE_SIZE + 1
  const end = Math.min(total, page * MEMBER_PAGE_SIZE)
  return (
    <div className="flex flex-col gap-2 border-t border-border px-4 py-3 text-[12px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
      <p>
        Showing {start}–{end} of {total}
      </p>
      {pageCount > 1 ? (
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => onPage(page - 1)}
            className="inline-flex h-8 items-center gap-0.5 rounded-md px-2 font-medium hover:bg-slate-100 disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Previous
          </button>
          {pageWindow(page, pageCount).map((item, index) =>
            item === "gap" ? (
              <span key={`gap-${index}`} className="px-1">
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                onClick={() => onPage(item)}
                className={cn(
                  "h-8 min-w-8 rounded-md px-2 font-semibold",
                  item === page ? "bg-slate-900 text-white" : "hover:bg-slate-100",
                )}
              >
                {item}
              </button>
            ),
          )}
          <button
            type="button"
            disabled={page >= pageCount}
            onClick={() => onPage(page + 1)}
            className="inline-flex h-8 items-center gap-0.5 rounded-md px-2 font-medium hover:bg-slate-100 disabled:opacity-40"
          >
            Next
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}
    </div>
  )
}

function CountsBar({ resolved }: { resolved: ResolvedAudience }) {
  const summary = summarizeSendability(resolved.members)
  return (
    <div className="grid grid-cols-3 gap-2">
      <Stat label="In group" value={resolved.members.length} />
      <Stat label="Will receive" value={summary.willReceive} tone="green" />
      <Stat
        label="Won't receive"
        value={summary.wontReceive}
        tone={summary.wontReceive > 0 ? "amber" : undefined}
        hint={summary.reasons.map((row) => `${row.count} ${row.reason.toLowerCase()}`).join(" · ")}
      />
    </div>
  )
}

function Stat({
  label,
  value,
  tone,
  hint,
}: {
  label: string
  value: number
  tone?: "green" | "amber"
  hint?: string
}) {
  return (
    <div className="rounded-lg border border-border px-3 py-2.5" title={hint || undefined}>
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p
        className={cn(
          "text-lg font-semibold tabular-nums leading-tight",
          tone === "green" && "text-emerald-700",
          tone === "amber" && "text-amber-700",
        )}
      >
        {value}
      </p>
      {hint ? <p className="mt-0.5 truncate text-[10px] text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

function UnspecifiedWarning({ leftOut }: { leftOut: LeftOutMember[] }) {
  const count = unspecifiedAccountCount(leftOut)
  if (count === 0) return null
  return (
    <p className="rounded-md bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
      {count} matching account{count === 1 ? " has" : "s have"} no type set, so {count === 1 ? "it is" : "they are"} left
      out of this Direct-clients group.{" "}
      <Link href="/admin/leads?type=unspecified" className="font-semibold underline">
        Set their type in Accounts
      </Link>
      .
    </p>
  )
}

function fieldClass() {
  return "mt-1 h-9 w-full rounded-md border bg-white px-3 text-[12px] outline-none focus:border-primary/50"
}

export function MarketingAudiencesClient({
  audiences,
  events,
  universe,
  overridesByAudience,
  snapshotIdsByAudience,
  newsletters,
}: {
  audiences: MarketingAudienceRow[]
  events: EventFilterOption[]
  universe: MarketingAudienceMember[]
  overridesByAudience: Record<string, AudienceOverrideRow[]>
  snapshotIdsByAudience: Record<string, string[]>
  newsletters: MarketingNewsletterListRow[]
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [selectedId, setSelectedId] = useState<string | null>(audiences[0]?.id ?? null)
  const [creating, setCreating] = useState(audiences.length === 0)
  const [groupQuery, setGroupQuery] = useState("")
  const [groupsOpen, setGroupsOpen] = useState(audiences.length === 0)

  const selected = audiences.find((row) => row.id === selectedId) ?? null

  const resolvedById = useMemo(() => {
    const out = new Map<string, ResolvedAudience>()
    for (const audience of audiences) {
      out.set(
        audience.id,
        resolveAudienceLocal(universe, audience.filter, {
          frozen: audience.frozen,
          snapshotContactIds: snapshotIdsByAudience[audience.id] ?? [],
          overrides: overridesByAudience[audience.id] ?? [],
        }),
      )
    }
    return out
  }, [audiences, universe, snapshotIdsByAudience, overridesByAudience])

  const filteredGroups = useMemo(() => {
    const q = groupQuery.trim().toLowerCase()
    if (!q) return audiences
    return audiences.filter((row) => {
      const resolved = resolvedById.get(row.id)
      const haystack = [
        row.name,
        row.description ?? "",
        row.slug ?? "",
        row.frozen ? "snapshot" : "live",
        row.abVariant ? `a/b ${row.abVariant}` : "",
        String(resolved?.members.length ?? ""),
      ]
        .join(" ")
        .toLowerCase()
      return q.split(/\s+/).every((token) => haystack.includes(token))
    })
  }, [audiences, groupQuery, resolvedById])

  const listedGroups = useMemo(() => orderPairedAudiences(filteredGroups), [filteredGroups])

  function selectGroup(id: string | null, asNew = false) {
    setCreating(asNew)
    setSelectedId(id)
    setGroupsOpen(false)
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(220px,260px)_minmax(0,1fr)]">
      <aside className="rounded-xl border border-border bg-card lg:sticky lg:top-20 lg:flex lg:max-h-[calc(100dvh-6.5rem)] lg:flex-col lg:overflow-hidden">
        <div className="flex items-center justify-between gap-2 px-3 pt-3">
          <div className="min-w-0">
            <p className="text-[13px] font-semibold">Saved groups</p>
            <p className="text-[11px] text-muted-foreground">
              {audiences.length} {audiences.length === 1 ? "group" : "groups"}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              className="inline-flex h-8 items-center gap-1 rounded-md border px-2.5 text-[11px] font-semibold"
              onClick={() => {
                selectGroup(null, true)
                setGroupsOpen(true)
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              New
            </button>
            <button
              type="button"
              className="h-8 rounded-md border px-2.5 text-[11px] font-medium lg:hidden"
              onClick={() => setGroupsOpen((open) => !open)}
            >
              {groupsOpen ? "Hide" : "All groups"}
            </button>
          </div>
        </div>
        {!creating && selected ? (
          <p className="truncate px-3 pt-2 text-[12px] font-medium text-primary lg:hidden">{selected.name}</p>
        ) : creating ? (
          <p className="px-3 pt-2 text-[12px] font-medium lg:hidden">New group</p>
        ) : null}
        <div className={cn("flex min-h-0 flex-1 flex-col px-3 pb-3 pt-2", groupsOpen ? "flex" : "hidden lg:flex")}>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={groupQuery}
              onChange={(event) => setGroupQuery(event.target.value)}
              placeholder="Search groups…"
              className="h-9 w-full rounded-md border bg-white pl-8 pr-3 text-[12px] outline-none focus:border-primary/50"
            />
          </div>
          <ul className="mt-2 max-h-[min(50vh,28rem)] divide-y overflow-y-auto lg:max-h-none lg:flex-1">
            {listedGroups.map((row) => {
              const resolved = resolvedById.get(row.id)
              const members = resolved?.members ?? []
              const willReceive = summarizeSendability(members).willReceive
              const active = !creating && selectedId === row.id
              return (
                <li key={row.id}>
                  <button
                    type="button"
                    onClick={() => selectGroup(row.id)}
                    className={cn(
                      "w-full rounded-lg px-2 py-2.5 text-left text-[12px]",
                      active ? "bg-red-50" : "hover:bg-slate-50",
                    )}
                  >
                    <span className="flex items-start justify-between gap-2">
                      <span className={cn("block font-medium leading-snug", active ? "text-primary" : "text-foreground")}>
                        {row.name}
                      </span>
                      {row.abVariant ? (
                        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                          {row.abVariant}
                        </span>
                      ) : null}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-muted-foreground">
                      {row.abPairId ? "A/B" : row.frozen ? "snapshot" : "live"} · {members.length} in group · {willReceive}{" "}
                      will receive
                    </span>
                  </button>
                </li>
              )
            })}
            {audiences.length === 0 ? (
              <li className="py-3 text-[12px] text-muted-foreground">None yet — create a group.</li>
            ) : listedGroups.length === 0 ? (
              <li className="py-3 text-[12px] text-muted-foreground">No groups match that search.</li>
            ) : null}
          </ul>
        </div>
      </aside>

      <div className="min-w-0 space-y-3">
        {creating || !selected ? (
          <NewGroupForm
            events={events}
            universe={universe}
            pending={pending}
            start={start}
            onSaved={(id) => {
              setCreating(false)
              setSelectedId(id)
              setGroupsOpen(false)
              router.refresh()
            }}
          />
        ) : (
          <AudienceEditor
            key={selected.id}
            audience={selected}
            partner={
              selected.abPairId
                ? (audiences.find((row) => row.abPairId === selected.abPairId && row.id !== selected.id) ?? null)
                : null
            }
            sourceGroup={
              selected.abSourceAudienceId
                ? (audiences.find((row) => row.id === selected.abSourceAudienceId) ?? null)
                : null
            }
            copies={audiences.filter((row) => row.abSourceAudienceId === selected.id)}
            events={events}
            universe={universe}
            resolved={resolvedById.get(selected.id) ?? { members: [], leftOut: [] }}
            partnerResolved={
              selected.abPairId
                ? (resolvedById.get(
                    audiences.find((row) => row.abPairId === selected.abPairId && row.id !== selected.id)?.id ?? "",
                  ) ?? null)
                : null
            }
            newsletters={newsletters}
            overrides={overridesByAudience[selected.id] ?? []}
            pending={pending}
            start={start}
            onChanged={() => router.refresh()}
            onOpenPartner={(id) => selectGroup(id)}
            onSplit={() => {
              const members = resolvedById.get(selected.id)?.members ?? []
              if (members.length < 2) {
                toast.error("Need at least two people in the group to split.")
                return
              }
              const aCount = Math.ceil(members.length / 2)
              const bCount = members.length - aCount
              if (
                !window.confirm(
                  `Keep “${selected.name}” as the live group (new people will still join it), and create frozen copies A (${aCount} people) and B (${bCount} people) for this email test?\n\nAttach the two test emails to A and B, not to this live group.`,
                )
              ) {
                return
              }
              start(async () => {
                const result = await splitMarketingAudience({ audienceId: selected.id })
                if (!result.ok) toast.error(result.message)
                else {
                  toast.success(result.message)
                  router.refresh()
                }
              })
            }}
          />
        )}
      </div>
    </div>
  )
}

function NewGroupForm({
  events,
  universe,
  pending,
  start,
  onSaved,
}: {
  events: EventFilterOption[]
  universe: MarketingAudienceMember[]
  pending: boolean
  start: (fn: () => Promise<void>) => void
  onSaved: (id: string) => void
}) {
  const [name, setName] = useState("")
  const [state, setState] = useState<FilterState>({
    relationship: "enquired",
    raceIds: [],
    allYears: false,
    excludeTrade: true,
    lifecycle: "",
    spendBand: "any",
  })
  const [freeze, setFreeze] = useState(false)

  const filter = useMemo(() => buildFilter(state), [state])
  const preview = useMemo(() => resolveAudienceLocal(universe, filter), [universe, filter])

  return (
    <form
      className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5"
      onSubmit={(event) => {
        event.preventDefault()
        start(async () => {
          const result = await saveMarketingAudience({ name, filter, freeze })
          if (!result.ok) toast.error(result.message)
          else {
            toast.success(result.message)
            if (result.id) onSaved(result.id)
          }
        })
      }}
    >
      <p className="text-[13px] font-semibold">New group</p>
      <FilterFields name={name} setName={setName} state={state} setState={setState} events={events} />
      <label className="flex items-center gap-2 text-[12px]">
        <input type="checkbox" checked={freeze} onChange={(event) => setFreeze(event.target.checked)} />
        Save as a frozen snapshot (no auto-add later)
      </label>
      <CountsBar resolved={preview} />
      {state.excludeTrade ? <UnspecifiedWarning leftOut={preview.leftOut} /> : null}
      {state.raceIds.length === 0 ? (
        <p className="text-[12px] text-amber-800">No events chosen — this group covers every event.</p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="h-9 rounded-md bg-slate-900 px-4 text-[12px] font-semibold text-white"
      >
        Save group
      </button>
    </form>
  )
}

function AudienceEditor({
  audience,
  partner,
  sourceGroup,
  copies,
  events,
  universe,
  resolved,
  partnerResolved,
  newsletters,
  overrides,
  pending,
  start,
  onChanged,
  onOpenPartner,
  onSplit,
}: {
  audience: MarketingAudienceRow
  partner: MarketingAudienceRow | null
  sourceGroup: MarketingAudienceRow | null
  copies: MarketingAudienceRow[]
  events: EventFilterOption[]
  universe: MarketingAudienceMember[]
  resolved: ResolvedAudience
  partnerResolved: ResolvedAudience | null
  newsletters: MarketingNewsletterListRow[]
  overrides: AudienceOverrideRow[]
  pending: boolean
  start: (fn: () => Promise<void>) => void
  onChanged: () => void
  onOpenPartner: (id: string) => void
  onSplit: () => void
}) {
  const router = useRouter()
  const labels = useRaceLabels(events)
  const listRef = useRef<HTMLDivElement>(null)
  const [name, setName] = useState(audience.name)
  const [state, setState] = useState<FilterState>(() => filterFromAudience(audience.filter, events))
  const [search, setSearch] = useState("")
  const [memberQuery, setMemberQuery] = useState("")
  const [tab, setTab] = useState<ListTab>("members")
  const [page, setPage] = useState(1)

  const filter = useMemo(() => buildFilter(state), [state])
  const savedFilter = useMemo(() => buildFilter(filterFromAudience(audience.filter, events)), [audience.filter, events])
  const filterChanged = !audience.frozen && !sameFilter(filter, savedFilter)

  const draft = useMemo(
    () => (filterChanged ? resolveAudienceLocal(universe, filter, { overrides }) : null),
    [filterChanged, universe, filter, overrides],
  )
  const diff = useMemo(() => {
    if (!draft) return null
    const before = new Set(resolved.members.map((row) => row.contactId))
    const after = new Set(draft.members.map((row) => row.contactId))
    let added = 0
    let removed = 0
    for (const id of after) if (!before.has(id)) added += 1
    for (const id of before) if (!after.has(id)) removed += 1
    return { added, removed }
  }, [draft, resolved.members])

  const shown = draft ?? resolved
  const memberIds = useMemo(() => new Set(shown.members.map((row) => row.contactId)), [shown.members])
  const excludedByHand = useMemo(
    () => new Set(overrides.filter((row) => row.kind === "exclude").map((row) => row.contactId)),
    [overrides],
  )

  const q = memberQuery.trim().toLowerCase()
  const blocked = useMemo(() => shown.members.filter((row) => sendBlockReason(row)), [shown.members])
  const visibleMembers = (tab === "blocked" ? blocked : shown.members).filter((row) => matchesPerson(row, q))
  const visibleLeftOut = shown.leftOut.filter((row) => matchesPerson(row.member, q))
  const total = tab === "leftOut" ? visibleLeftOut.length : visibleMembers.length
  const pageCount = Math.max(1, Math.ceil(total / MEMBER_PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const sliceStart = (currentPage - 1) * MEMBER_PAGE_SIZE
  const memberSlice = visibleMembers.slice(sliceStart, sliceStart + MEMBER_PAGE_SIZE)
  const leftOutSlice = visibleLeftOut.slice(sliceStart, sliceStart + MEMBER_PAGE_SIZE)

  useEffect(() => {
    setPage(1)
  }, [tab, q, audience.id, filter])

  const addCandidates = useMemo(() => {
    const term = search.trim().toLowerCase()
    if (term.length < 2) return []
    return universe
      .filter((row) => !memberIds.has(row.contactId))
      .filter((row) => matchesPerson(row, term))
      .slice(0, 8)
  }, [universe, memberIds, search])

  function goToPage(next: number) {
    setPage(next)
    listRef.current?.scrollIntoView({ block: "start" })
  }

  function addBack(contactId: string) {
    start(async () => {
      const result = audience.frozen
        ? await addAudienceSnapshotMember({ audienceId: audience.id, contactId })
        : await setAudienceMemberOverride({
            audienceId: audience.id,
            contactId,
            kind: excludedByHand.has(contactId) ? "clear" : "include",
          })
      if (!result.ok) toast.error(result.message)
      else {
        toast.success(result.message)
        setSearch("")
        onChanged()
      }
    })
  }

  function remove(contactId: string) {
    start(async () => {
      const result = audience.frozen
        ? await removeAudienceSnapshotMember({ audienceId: audience.id, contactId })
        : await setAudienceMemberOverride({ audienceId: audience.id, contactId, kind: "exclude" })
      if (!result.ok) toast.error(result.message)
      else {
        toast.success(result.message)
        onChanged()
      }
    })
  }

  const actionsLocked = pending || Boolean(draft)

  function createEmail() {
    start(async () => {
      const result = await saveMarketingNewsletter({
        name: `${audience.name} email`,
        subject: "",
        previewText: "",
        audienceId: audience.id,
        body: emptyNewsletterBody(),
      })
      if (!result.ok || !result.id) toast.error(result.message)
      else router.push(`${MARKETING_NEWSLETTERS_HREF}/${result.id}`)
    })
  }

  return (
    <div className="space-y-3">
      {audience.abPairId ? (
        <AbPairPanel
          audience={audience}
          partner={partner}
          sourceGroup={sourceGroup}
          partnerCount={partnerResolved?.members.length ?? 0}
          thisCount={resolved.members.length}
          newsletters={newsletters}
          pending={pending}
          onOpenPartner={onOpenPartner}
          onCreateEmail={createEmail}
        />
      ) : copies.length > 0 ? (
        <AbCopiesPanel copies={copies} onOpen={onOpenPartner} />
      ) : null}
      <form
        className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5"
        onSubmit={(event) => {
          event.preventDefault()
          start(async () => {
            const result = await saveMarketingAudience({
              id: audience.id,
              name,
              filter: audience.frozen ? audience.filter : filter,
              freeze: audience.frozen,
            })
            if (!result.ok) toast.error(result.message)
            else {
              toast.success(result.message)
              onChanged()
            }
          })
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[13px] font-semibold">Edit group</p>
            <p className="text-[12px] text-muted-foreground">
              {audience.abPairId
                ? "A/B snapshot — adding or removing people can unbalance the test."
                : audience.frozen
                  ? "Snapshot — only people on this list. Add or remove by hand."
                  : "Live — new matches join automatically. Removals stay removed."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {audience.abPairId ? (
              <span className="rounded-md bg-slate-900 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                A/B {audience.abVariant ?? ""}
              </span>
            ) : (
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-700">
                {audience.frozen ? "Snapshot" : "Live"}
              </span>
            )}
            {!audience.abPairId ? (
              <button
                type="button"
                disabled={pending}
                onClick={onSplit}
                className="h-8 rounded-md border px-2.5 text-[11px] font-semibold"
              >
                Split for A/B
              </button>
            ) : null}
          </div>
        </div>
        <FilterFields
          name={name}
          setName={setName}
          state={state}
          setState={setState}
          events={events}
          filtersDisabled={audience.frozen}
        />
        {diff ? (
          <p className="rounded-md bg-sky-50 px-3 py-2 text-[12px] text-sky-900">
            Unsaved filter change: <span className="font-semibold text-emerald-700">+{diff.added}</span> /{" "}
            <span className="font-semibold text-red-700">−{diff.removed}</span> people. The list below shows the new
            result. Save to keep it.
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={pending}
            className="h-9 rounded-md bg-slate-900 px-4 text-[12px] font-semibold text-white"
          >
            {audience.frozen ? "Save name" : "Save filters"}
          </button>
          {filterChanged ? (
            <button
              type="button"
              className="text-[12px] text-muted-foreground hover:text-primary"
              onClick={() => setState(filterFromAudience(audience.filter, events))}
            >
              Undo changes
            </button>
          ) : null}
        </div>
      </form>

      <div ref={listRef} className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <p className="text-[13px] font-semibold">Everyone in this group</p>
            <p className="text-[12px] text-muted-foreground">
              {audience.frozen ? "Fixed snapshot" : "Matched by filter or added by hand"}
            </p>
          </div>
          <label className="relative block w-full lg:max-w-xs">
            <span className="sr-only">Search list</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              {...pageSearchProps}
              type="search"
              value={memberQuery}
              onChange={(event) => setMemberQuery(event.target.value)}
              className="h-9 w-full rounded-md border bg-white pl-8 pr-3 text-[12px] outline-none focus:border-primary/50"
              placeholder="Search name, email or account"
            />
          </label>
        </div>
        <CountsBar resolved={shown} />
        {state.excludeTrade && !audience.frozen ? <UnspecifiedWarning leftOut={shown.leftOut} /> : null}

        <div className="-mx-1 flex gap-1 overflow-x-auto border-b border-border px-1 text-[12px]">
          {(
            [
              ["members", `In group (${shown.members.length})`],
              ["blocked", `Won't receive (${blocked.length})`],
              ["leftOut", `Left out (${shown.leftOut.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={cn(
                "-mb-px shrink-0 border-b-2 px-3 py-2 font-medium",
                tab === id ? "border-primary text-primary" : "border-transparent text-muted-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === "leftOut" ? (
          <LeftOutList
            rows={leftOutSlice}
            total={total}
            page={currentPage}
            pageCount={pageCount}
            pending={actionsLocked}
            draftLocked={Boolean(draft)}
            onAddBack={addBack}
            onPage={goToPage}
          />
        ) : (
          <MemberList
            rows={memberSlice}
            total={total}
            page={currentPage}
            pageCount={pageCount}
            labels={labels}
            pending={actionsLocked}
            draftLocked={Boolean(draft)}
            emptyLabel={q ? "No one matches that search." : "No one in this view."}
            onRemove={remove}
            onPage={goToPage}
          />
        )}

        <div className="space-y-2 border-t border-border pt-4">
          <p className="text-[12px] font-semibold">Add a person</p>
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="h-9 w-full max-w-lg rounded-md border bg-white px-3 text-[12px] outline-none focus:border-primary/50"
            placeholder="Search CRM contacts by name or email"
          />
          {addCandidates.length > 0 ? (
            <ul className="divide-y rounded-lg border border-border">
              {addCandidates.map((row) => (
                <li key={row.contactId} className="flex items-center justify-between gap-3 px-3 py-2.5 text-[12px]">
                  <span className="min-w-0">
                    <span className="block font-medium">{row.name}</span>
                    <span className="block truncate text-muted-foreground">
                      {row.email ?? "no email"} · {row.accountName}
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={actionsLocked}
                    className="shrink-0 rounded-md bg-primary px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-40"
                    onClick={() => addBack(row.contactId)}
                  >
                    Add
                  </button>
                </li>
              ))}
            </ul>
          ) : search.trim().length >= 2 ? (
            <p className="text-[12px] text-muted-foreground">No matching contacts left to add.</p>
          ) : (
            <p className="text-[12px] text-muted-foreground">Type at least two letters to search everyone in the CRM.</p>
          )}
        </div>
      </div>
    </div>
  )
}

function MemberList({
  rows,
  total,
  page,
  pageCount,
  labels,
  pending,
  draftLocked,
  emptyLabel,
  onRemove,
  onPage,
}: {
  rows: MarketingAudienceMember[]
  total: number
  page: number
  pageCount: number
  labels: Map<string, string>
  pending: boolean
  draftLocked: boolean
  emptyLabel: string
  onRemove: (contactId: string) => void
  onPage: (page: number) => void
}) {
  if (total === 0) {
    return <p className="px-1 py-8 text-center text-[13px] text-muted-foreground">{emptyLabel}</p>
  }
  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <AdminDesktopTable>
        <table className="w-full text-[13px]">
          <thead className="bg-slate-50 text-[11px] text-muted-foreground">
            <tr>
              <th className="px-4 py-2.5 text-left font-medium">Person</th>
              <th className="px-4 py-2.5 text-left font-medium">Account</th>
              <th className="px-4 py-2.5 text-left font-medium">Why they&apos;re in</th>
              <th className="px-4 py-2.5 text-left font-medium">Email</th>
              <th className="px-4 py-2.5 text-right font-medium">
                <span className="sr-only">Remove</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const block = sendBlockReason(row)
              return (
                <tr key={row.contactId} className="border-t border-border">
                  <td className="px-4 py-3 align-top">
                    <p className="font-medium text-slate-800">
                      {row.name}
                      {!row.isPrimary ? (
                        <span className="ml-1 font-normal text-[11px] text-muted-foreground">(contact)</span>
                      ) : null}
                    </p>
                    <p className="break-all text-[12px] text-muted-foreground">{row.email ?? "No email"}</p>
                  </td>
                  <td className="px-4 py-3 align-top">
                    <Link href={adminAccountPath(row.accountId)} className="hover:text-primary hover:underline">
                      {row.accountName}
                    </Link>
                  </td>
                  <td className="max-w-[280px] px-4 py-3 align-top text-[12px] text-slate-700">
                    <span className={row.membershipSource === "added" ? "font-medium text-sky-700" : undefined}>
                      {reasonText(row.reason, labels)}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 align-top text-[12px]">
                    {block ? (
                      <span className="font-medium text-amber-700">Won&apos;t receive · {block}</span>
                    ) : (
                      <span className="text-emerald-700">Will receive</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right align-top">
                    <button
                      type="button"
                      disabled={pending}
                      title={draftLocked ? "Save or undo the filter change first" : "Remove from this group"}
                      className="rounded-md border px-2.5 py-1 text-[11px] disabled:opacity-40"
                      onClick={() => onRemove(row.contactId)}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </AdminDesktopTable>
      <AdminMobileList className="bg-white">
        {rows.map((row) => {
          const block = sendBlockReason(row)
          return (
            <div key={row.contactId} className="flex items-start justify-between gap-3 px-3 py-3">
              <div className="min-w-0">
                <p className="font-semibold text-slate-800">
                  {row.name}
                  {!row.isPrimary ? (
                    <span className="ml-1 font-normal text-[11px] text-muted-foreground">(contact)</span>
                  ) : null}
                </p>
                <p className="break-all text-[12px] text-muted-foreground">{row.email ?? "No email"}</p>
                <p className="mt-1 text-[12px]">
                  <Link href={adminAccountPath(row.accountId)} className="hover:text-primary hover:underline">
                    {row.accountName}
                  </Link>
                </p>
                <p className="mt-1 text-[12px] text-slate-600">{reasonText(row.reason, labels)}</p>
                <p className={cn("mt-1 text-[12px] font-medium", block ? "text-amber-700" : "text-emerald-700")}>
                  {block ? `Won't receive · ${block}` : "Will receive"}
                </p>
              </div>
              <button
                type="button"
                disabled={pending}
                className="shrink-0 rounded-md border px-2.5 py-1 text-[11px] disabled:opacity-40"
                onClick={() => onRemove(row.contactId)}
              >
                Remove
              </button>
            </div>
          )
        })}
      </AdminMobileList>
      <ListPager page={page} pageCount={pageCount} total={total} onPage={onPage} />
    </div>
  )
}

function LeftOutList({
  rows,
  total,
  page,
  pageCount,
  pending,
  draftLocked,
  onAddBack,
  onPage,
}: {
  rows: LeftOutMember[]
  total: number
  page: number
  pageCount: number
  pending: boolean
  draftLocked: boolean
  onAddBack: (contactId: string) => void
  onPage: (page: number) => void
}) {
  if (total === 0) {
    return <p className="px-1 py-8 text-center text-[13px] text-muted-foreground">Nobody left out.</p>
  }
  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <p className="border-b border-border px-4 py-2.5 text-[12px] text-muted-foreground">
        People linked to these events who a rule or a manual removal kept out. Add anyone back with one click.
      </p>
      <AdminDesktopTable>
        <table className="w-full text-[13px]">
          <thead className="bg-slate-50 text-[11px] text-muted-foreground">
            <tr>
              <th className="px-4 py-2.5 text-left font-medium">Person</th>
              <th className="px-4 py-2.5 text-left font-medium">Account</th>
              <th className="px-4 py-2.5 text-left font-medium">Why left out</th>
              <th className="px-4 py-2.5 text-right font-medium">
                <span className="sr-only">Add back</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ member, reason }) => (
              <tr key={member.contactId} className="border-t border-border">
                <td className="px-4 py-3 align-top">
                  <p className="font-medium text-slate-800">{member.name}</p>
                  <p className="break-all text-[12px] text-muted-foreground">{member.email ?? "No email"}</p>
                </td>
                <td className="px-4 py-3 align-top">
                  <Link href={adminAccountPath(member.accountId)} className="hover:text-primary hover:underline">
                    {member.accountName}
                  </Link>
                </td>
                <td className="px-4 py-3 align-top text-[12px] text-amber-800">{reason}</td>
                <td className="px-4 py-3 text-right align-top">
                  <button
                    type="button"
                    disabled={pending}
                    title={draftLocked ? "Save or undo the filter change first" : "Add this person to the group"}
                    className="rounded-md border px-2.5 py-1 text-[11px] disabled:opacity-40"
                    onClick={() => onAddBack(member.contactId)}
                  >
                    Add back
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </AdminDesktopTable>
      <AdminMobileList className="bg-white">
        {rows.map(({ member, reason }) => (
          <div key={member.contactId} className="flex items-start justify-between gap-3 px-3 py-3">
            <div className="min-w-0">
              <p className="font-semibold text-slate-800">{member.name}</p>
              <p className="break-all text-[12px] text-muted-foreground">{member.email ?? "No email"}</p>
              <p className="mt-1 text-[12px]">
                <Link href={adminAccountPath(member.accountId)} className="hover:text-primary hover:underline">
                  {member.accountName}
                </Link>
              </p>
              <p className="mt-1 text-[12px] text-amber-800">{reason}</p>
            </div>
            <button
              type="button"
              disabled={pending}
              className="shrink-0 rounded-md border px-2.5 py-1 text-[11px] disabled:opacity-40"
              onClick={() => onAddBack(member.contactId)}
            >
              Add back
            </button>
          </div>
        ))}
      </AdminMobileList>
      <ListPager page={page} pageCount={pageCount} total={total} onPage={onPage} />
    </div>
  )
}

function sumNewsletterStats(rows: MarketingNewsletterListRow[]) {
  return rows.reduce(
    (acc, row) => ({
      sent: acc.sent + row.sent,
      clicks: acc.clicks + row.clicks,
      enquiries: acc.enquiries + row.enquiries,
      bookings: acc.bookings + row.bookings,
    }),
    { sent: 0, clicks: 0, enquiries: 0, bookings: 0 },
  )
}

function AbCopiesPanel({
  copies,
  onOpen,
}: {
  copies: MarketingAudienceRow[]
  onOpen: (id: string) => void
}) {
  const pairs = new Map<string, MarketingAudienceRow[]>()
  for (const row of copies) {
    const key = row.abPairId ?? row.id
    const list = pairs.get(key) ?? []
    list.push(row)
    pairs.set(key, list)
  }
  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
      <div>
        <p className="text-[13px] font-semibold">A/B copies</p>
        <p className="text-[12px] text-muted-foreground">
          This live group still picks up new people. Send test emails from the frozen copies, not from this list.
        </p>
      </div>
      <ul className="space-y-2">
        {[...pairs.values()].map((pair) => {
          const ordered = [...pair].sort((a, b) => (a.abVariant ?? "").localeCompare(b.abVariant ?? ""))
          return (
            <li key={ordered[0]?.id} className="flex flex-wrap items-center gap-2 text-[12px]">
              {ordered.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  className="rounded-md border px-2.5 py-1 font-medium hover:bg-slate-50"
                  onClick={() => onOpen(row.id)}
                >
                  {row.abVariant ?? "Copy"} · {row.name}
                </button>
              ))}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function AbPairPanel({
  audience,
  partner,
  sourceGroup,
  partnerCount,
  thisCount,
  newsletters,
  pending,
  onOpenPartner,
  onCreateEmail,
}: {
  audience: MarketingAudienceRow
  partner: MarketingAudienceRow | null
  sourceGroup: MarketingAudienceRow | null
  partnerCount: number
  thisCount: number
  newsletters: MarketingNewsletterListRow[]
  pending: boolean
  onOpenPartner: (id: string) => void
  onCreateEmail: () => void
}) {
  const thisStats = sumNewsletterStats(newsletters.filter((row) => row.audienceId === audience.id))
  const partnerStats = partner
    ? sumNewsletterStats(newsletters.filter((row) => row.audienceId === partner.id))
    : { sent: 0, clicks: 0, enquiries: 0, bookings: 0 }
  const showCompare = thisStats.sent > 0 || partnerStats.sent > 0
  const thisLabel = audience.abVariant === "B" ? "B" : "A"
  const partnerLabel = thisLabel === "A" ? "B" : "A"
  const compareRows =
    thisLabel === "A"
      ? ([
          ["A", thisStats] as const,
          ["B", partnerStats] as const,
        ] as const)
      : ([
          ["A", partnerStats] as const,
          ["B", thisStats] as const,
        ] as const)

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold">A/B test</p>
          <p className="text-[12px] text-muted-foreground">
            {thisLabel}: {thisCount} people
            {partner ? (
              <>
                {" · "}
                {partnerLabel}: {partnerCount} people. Paired with{" "}
                <button
                  type="button"
                  className="font-semibold text-primary hover:underline"
                  onClick={() => onOpenPartner(partner.id)}
                >
                  {partner.name}
                </button>
                .
              </>
            ) : (
              ". The other half is missing."
            )}
            {sourceGroup ? (
              <>
                {" "}
                Copied from{" "}
                <button
                  type="button"
                  className="font-semibold text-primary hover:underline"
                  onClick={() => onOpenPartner(sourceGroup.id)}
                >
                  {sourceGroup.name}
                </button>
                , which is still live.
              </>
            ) : null}
          </p>
        </div>
        <button
          type="button"
          disabled={pending}
          onClick={onCreateEmail}
          className="h-9 shrink-0 rounded-md bg-slate-900 px-3 text-[12px] font-semibold text-white"
        >
          Create email
        </button>
      </div>
      {showCompare ? (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[420px] text-[12px]">
            <thead className="bg-slate-50 text-[11px] text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Half</th>
                <th className="px-3 py-2 text-right font-medium">Sent</th>
                <th className="px-3 py-2 text-right font-medium">Clicks</th>
                <th className="px-3 py-2 text-right font-medium">Enquiries</th>
                <th className="px-3 py-2 text-right font-medium">Bookings</th>
              </tr>
            </thead>
            <tbody>
              {compareRows.map(([label, stats]) => (
                <tr key={label} className="border-t border-border">
                  <td className="px-3 py-2 font-medium">{label}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{stats.sent}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{stats.clicks}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{stats.enquiries}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{stats.bookings}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-[12px] text-muted-foreground">
          Create an email for this half, then another for the other half, to compare clicks, enquiries and bookings.
        </p>
      )}
    </div>
  )
}

function FilterFields({
  name,
  setName,
  state,
  setState,
  events,
  filtersDisabled,
}: {
  name: string
  setName: (value: string) => void
  state: FilterState
  setState: (update: (current: FilterState) => FilterState) => void
  events: EventFilterOption[]
  filtersDisabled?: boolean
}) {
  const patch = (next: Partial<FilterState>) => setState((current) => ({ ...current, ...next }))
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block text-[11px] text-muted-foreground sm:col-span-2">
        Name
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          className={fieldClass()}
          placeholder="Abu Dhabi 2026 — missed it"
        />
      </label>
      <fieldset
        disabled={filtersDisabled}
        className="col-span-full grid min-w-0 gap-3 disabled:opacity-60 sm:grid-cols-2"
      >
      <label className="block text-[11px] text-muted-foreground">
        Relationship to the events
        <select
          value={state.relationship}
          onChange={(event) => patch({ relationship: event.target.value as MarketingRelationship })}
          className={fieldClass()}
        >
          {MARKETING_RELATIONSHIPS.map((value) => (
            <option key={value} value={value}>
              {MARKETING_RELATIONSHIP_LABELS[value]}
            </option>
          ))}
        </select>
      </label>
      <div className="text-[11px] text-muted-foreground">
        Events
        <div className="mt-1">
          <EventFilter
            options={events}
            selectedIds={state.raceIds}
            onChange={(raceIds) => patch({ raceIds })}
            className="max-w-none sm:max-w-none"
            inputClassName="h-9 text-[12px]"
          />
        </div>
      </div>
      <label className="block text-[11px] text-muted-foreground">
        Lead or client
        <select
          value={state.lifecycle}
          onChange={(event) => patch({ lifecycle: event.target.value as "" | "lead" | "client" })}
          className={fieldClass()}
        >
          <option value="">Any</option>
          <option value="lead">Lead</option>
          <option value="client">Client</option>
        </select>
      </label>
      <label className="block text-[11px] text-muted-foreground">
        Lifetime value (USD)
        <select
          value={state.spendBand}
          onChange={(event) => patch({ spendBand: event.target.value as SpendBand })}
          className={fieldClass()}
        >
          <option value="any">Any</option>
          <option value="none">None yet</option>
          <option value="under10">Under 10,000</option>
          <option value="over10">10,000+</option>
        </select>
      </label>
      <div className="flex flex-col gap-2 sm:col-span-2 sm:flex-row sm:flex-wrap sm:gap-x-6">
        <label className="flex items-center gap-2 text-[12px] text-foreground">
          <input
            type="checkbox"
            checked={state.allYears}
            onChange={(event) => patch({ allYears: event.target.checked })}
          />
          Include other years of the same circuit
        </label>
        <label className="flex items-center gap-2 text-[12px] text-foreground">
          <input
            type="checkbox"
            checked={state.excludeTrade}
            onChange={(event) => patch({ excludeTrade: event.target.checked })}
          />
          Direct clients only (account tagged Direct client)
        </label>
      </div>
      </fieldset>
    </div>
  )
}
