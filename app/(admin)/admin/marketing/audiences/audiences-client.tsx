"use client"

import { useMemo, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import {
  addAudienceSnapshotMember,
  removeAudienceSnapshotMember,
  saveMarketingAudience,
  setAudienceMemberOverride,
} from "@/app/(admin)/admin/marketing/actions"
import { EventFilter, type EventFilterOption } from "@/components/admin/event-filter"
import {
  DEFAULT_SENDABLE_FILTER,
  MARKETING_RELATIONSHIPS,
  isCurrentlySendable,
  resolveAudienceMembersLocal,
  type AudienceOverrideRow,
  type MarketingAudienceFilter,
  type MarketingAudienceMember,
  type MarketingRelationship,
} from "@/lib/crm/marketing-audience"
import type { MarketingAudienceRow } from "@/lib/crm/marketing-audiences-store"
import { ACCOUNT_KIND_OPTIONS } from "@/lib/crm/account-kinds"
import { raceSeriesKey } from "@/lib/crm/race-series"
import { cn } from "@/lib/utils"

type SpendBand = "any" | "none" | "under10" | "over10"

function filterFromAudience(filter: MarketingAudienceFilter): {
  relationship: MarketingRelationship
  raceIds: string[]
  allYears: boolean
  excludeTrade: boolean
  lifecycle: "" | "lead" | "client"
  spendBand: SpendBand
} {
  const seriesKeys = filter.seriesKeys ?? []
  const raceIds = filter.raceIds ?? []
  let spendBand: SpendBand = "any"
  if (filter.spendMax === 0) spendBand = "none"
  else if (filter.spendMin === 0.01 && filter.spendMax === 9999.99) spendBand = "under10"
  else if ((filter.spendMin ?? 0) >= 10000) spendBand = "over10"
  return {
    relationship: (filter.relationship as MarketingRelationship) || "enquired",
    raceIds: raceIds.length ? raceIds : [],
    allYears: seriesKeys.length > 0 || raceIds.length === 0,
    excludeTrade: filter.excludeTrade !== false,
    lifecycle: filter.lifecycle === "lead" || filter.lifecycle === "client" ? filter.lifecycle : "",
    spendBand,
  }
}

function buildFilter(input: {
  relationship: MarketingRelationship
  raceIds: string[]
  allYears: boolean
  excludeTrade: boolean
  lifecycle: "" | "lead" | "client"
  spendBand: SpendBand
}): MarketingAudienceFilter {
  const seriesKeys = input.allYears ? [...new Set(input.raceIds.map((id) => raceSeriesKey(id)).filter(Boolean))] : []
  return {
    ...DEFAULT_SENDABLE_FILTER,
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

export function MarketingAudiencesClient({
  audiences,
  events,
  universe,
  overridesByAudience,
  snapshotIdsByAudience,
}: {
  audiences: MarketingAudienceRow[]
  events: EventFilterOption[]
  universe: MarketingAudienceMember[]
  overridesByAudience: Record<string, AudienceOverrideRow[]>
  snapshotIdsByAudience: Record<string, string[]>
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [selectedId, setSelectedId] = useState<string | null>(audiences[0]?.id ?? null)
  const [creating, setCreating] = useState(audiences.length === 0)

  const selected = audiences.find((row) => row.id === selectedId) ?? null

  const membersFor = (audience: MarketingAudienceRow) =>
    resolveAudienceMembersLocal(universe, audience.filter, {
      frozen: audience.frozen,
      snapshotContactIds: snapshotIdsByAudience[audience.id] ?? [],
      overrides: overridesByAudience[audience.id] ?? [],
    })

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(240px,0.9fr)_minmax(0,1.4fr)]">
      <aside className="space-y-3">
        <div className="rounded-xl border border-border bg-card p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] font-semibold">Saved groups</p>
            <button
              type="button"
              className="rounded-md border px-2 py-1 text-[11px] font-medium"
              onClick={() => {
                setCreating(true)
                setSelectedId(null)
              }}
            >
              New
            </button>
          </div>
          <ul className="mt-2 divide-y">
            {audiences.map((row) => {
              const count = membersFor(row).length
              const active = !creating && selectedId === row.id
              return (
                <li key={row.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setCreating(false)
                      setSelectedId(row.id)
                    }}
                    className={cn(
                      "flex w-full items-start justify-between gap-2 py-2.5 text-left text-[12px]",
                      active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <span>
                      <span className={cn("block font-medium", active && "text-primary")}>{row.name}</span>
                      <span className="text-[11px]">
                        {row.frozen ? "snapshot" : "live"} · {count} people
                      </span>
                    </span>
                  </button>
                </li>
              )
            })}
            {audiences.length === 0 ? (
              <li className="py-2 text-[12px] text-muted-foreground">None yet — create a group.</li>
            ) : null}
          </ul>
        </div>
        <p className="px-1 text-[11px] leading-relaxed text-muted-foreground">
          Live groups update when new people match. Removals stick. Opt-outs and unsubscribes stay off every send.
        </p>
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
              router.refresh()
            }}
          />
        ) : (
          <AudienceEditor
            key={selected.id}
            audience={selected}
            events={events}
            universe={universe}
            members={membersFor(selected)}
            pending={pending}
            start={start}
            onChanged={() => router.refresh()}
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
  const [relationship, setRelationship] = useState<MarketingRelationship>("enquired")
  const [raceIds, setRaceIds] = useState<string[]>([])
  const [allYears, setAllYears] = useState(true)
  const [excludeTrade, setExcludeTrade] = useState(true)
  const [lifecycle, setLifecycle] = useState<"" | "lead" | "client">("")
  const [spendBand, setSpendBand] = useState<SpendBand>("any")
  const [freeze, setFreeze] = useState(false)

  const filter = useMemo(
    () => buildFilter({ relationship, raceIds, allYears, excludeTrade, lifecycle, spendBand }),
    [relationship, raceIds, allYears, excludeTrade, lifecycle, spendBand],
  )
  const preview = useMemo(
    () => resolveAudienceMembersLocal(universe, filter),
    [universe, filter],
  )

  return (
    <form
      className="space-y-3 rounded-xl border border-border bg-card p-4"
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
      <FilterFields
        name={name}
        setName={setName}
        relationship={relationship}
        setRelationship={setRelationship}
        raceIds={raceIds}
        setRaceIds={setRaceIds}
        allYears={allYears}
        setAllYears={setAllYears}
        excludeTrade={excludeTrade}
        setExcludeTrade={setExcludeTrade}
        lifecycle={lifecycle}
        setLifecycle={setLifecycle}
        spendBand={spendBand}
        setSpendBand={setSpendBand}
        events={events}
      />
      <label className="flex items-center gap-2 text-[12px]">
        <input type="checkbox" checked={freeze} onChange={(event) => setFreeze(event.target.checked)} />
        Save as a frozen snapshot (no auto-add later)
      </label>
      <p className="text-[11px] text-muted-foreground">
        Always excludes unsubscribed people, Meta opt-outs, active chase sequences, and anyone sales is already working
        on that event. Primary contact only.
      </p>
      <p className="text-[12px] font-medium">{preview.length} people match the current filters.</p>
      <button type="submit" disabled={pending} className="h-9 rounded-md bg-slate-900 px-4 text-[12px] font-semibold text-white">
        Save group
      </button>
      <p className="text-[10px] text-muted-foreground">
        Guest newsletters are for {ACCOUNT_KIND_OPTIONS.find((row) => row.id === "direct_client")?.label}. Trade is a later
        template.
      </p>
    </form>
  )
}

function AudienceEditor({
  audience,
  events,
  universe,
  members,
  pending,
  start,
  onChanged,
}: {
  audience: MarketingAudienceRow
  events: EventFilterOption[]
  universe: MarketingAudienceMember[]
  members: MarketingAudienceMember[]
  pending: boolean
  start: (fn: () => Promise<void>) => void
  onChanged: () => void
}) {
  const initial = filterFromAudience(audience.filter)
  const [name, setName] = useState(audience.name)
  const [relationship, setRelationship] = useState(initial.relationship)
  const [raceIds, setRaceIds] = useState(() => {
    if (initial.raceIds.length) return initial.raceIds
    const keys = new Set(audience.filter.seriesKeys ?? [])
    if (!keys.size) return []
    return events.filter((event) => keys.has(raceSeriesKey(event.id))).map((event) => event.id)
  })
  const [allYears, setAllYears] = useState(initial.allYears)
  const [excludeTrade, setExcludeTrade] = useState(initial.excludeTrade)
  const [lifecycle, setLifecycle] = useState(initial.lifecycle)
  const [spendBand, setSpendBand] = useState(initial.spendBand)
  const [search, setSearch] = useState("")
  const [memberQuery, setMemberQuery] = useState("")

  const filter = useMemo(
    () => buildFilter({ relationship, raceIds, allYears, excludeTrade, lifecycle, spendBand }),
    [relationship, raceIds, allYears, excludeTrade, lifecycle, spendBand],
  )

  const memberIds = useMemo(() => new Set(members.map((row) => row.contactId)), [members])
  const visibleMembers = useMemo(() => {
    const q = memberQuery.trim().toLowerCase()
    if (!q) return members
    return members.filter(
      (row) =>
        row.name.toLowerCase().includes(q) ||
        (row.email ?? "").toLowerCase().includes(q) ||
        row.accountName.toLowerCase().includes(q),
    )
  }, [members, memberQuery])

  const addCandidates = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (q.length < 2) return []
    return universe
      .filter((row) => !memberIds.has(row.contactId))
      .filter(
        (row) =>
          row.name.toLowerCase().includes(q) ||
          (row.email ?? "").toLowerCase().includes(q) ||
          row.accountName.toLowerCase().includes(q),
      )
      .slice(0, 8)
  }, [universe, memberIds, search])

  return (
    <div className="space-y-3">
      <form
        className="space-y-3 rounded-xl border border-border bg-card p-4"
        onSubmit={(event) => {
          event.preventDefault()
          start(async () => {
            const result = await saveMarketingAudience({
              id: audience.id,
              name,
              filter,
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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[13px] font-semibold">Edit group</p>
            <p className="text-[11px] text-muted-foreground">
              {audience.frozen
                ? "Snapshot — only people on this list. Add or remove by hand."
                : "Live — new matches join automatically. Removals stay removed."}
            </p>
          </div>
          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-700">
            {audience.frozen ? "Snapshot" : "Live"}
          </span>
        </div>
        <FilterFields
          name={name}
          setName={setName}
          relationship={relationship}
          setRelationship={setRelationship}
          raceIds={raceIds}
          setRaceIds={setRaceIds}
          allYears={allYears}
          setAllYears={setAllYears}
          excludeTrade={excludeTrade}
          setExcludeTrade={setExcludeTrade}
          lifecycle={lifecycle}
          setLifecycle={setLifecycle}
          spendBand={spendBand}
          setSpendBand={setSpendBand}
          events={events}
          filtersDisabled={audience.frozen}
        />
        {!audience.frozen ? (
          <button type="submit" disabled={pending} className="h-9 rounded-md bg-slate-900 px-4 text-[12px] font-semibold text-white">
            Save filters
          </button>
        ) : (
          <button type="submit" disabled={pending} className="h-9 rounded-md bg-slate-900 px-4 text-[12px] font-semibold text-white">
            Save name
          </button>
        )}
      </form>

      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[13px] font-semibold">Everyone in this group</p>
            <p className="text-[11px] text-muted-foreground">
              {members.length} people
              {audience.frozen ? "" : " · matched by filter or added by hand"}
            </p>
          </div>
          <label className="text-[11px] text-muted-foreground">
            Search list
            <input
              value={memberQuery}
              onChange={(event) => setMemberQuery(event.target.value)}
              className="mt-1 block h-8 w-56 rounded-md border px-2 text-[12px]"
              placeholder="Name or email"
            />
          </label>
        </div>

        <div className="mt-3 overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[640px] text-[12px]">
            <thead className="text-[11px] text-muted-foreground">
              <tr>
                <th className="p-2 text-left font-medium">Name</th>
                <th className="p-2 text-left font-medium">Email</th>
                <th className="p-2 text-left font-medium">Account</th>
                <th className="p-2 text-left font-medium">Source</th>
                <th className="p-2 text-right font-medium"> </th>
              </tr>
            </thead>
            <tbody>
              {visibleMembers.map((row) => (
                <tr key={row.contactId} className="border-t">
                  <td className="p-2">{row.name}</td>
                  <td className="p-2">{row.email}</td>
                  <td className="p-2">{row.accountName}</td>
                  <td className="p-2">
                    <SourceChip source={row.membershipSource} />
                    {!isCurrentlySendable(row) ? (
                      <span className="ml-2 text-[10px] font-medium text-amber-700">won’t receive</span>
                    ) : null}
                  </td>
                  <td className="p-2 text-right">
                    <button
                      type="button"
                      disabled={pending}
                      className="rounded-md border px-2 py-1 text-[11px]"
                      onClick={() =>
                        start(async () => {
                          const result = audience.frozen
                            ? await removeAudienceSnapshotMember({
                                audienceId: audience.id,
                                contactId: row.contactId,
                              })
                            : await setAudienceMemberOverride({
                                audienceId: audience.id,
                                contactId: row.contactId,
                                kind: "exclude",
                              })
                          if (!result.ok) toast.error(result.message)
                          else {
                            toast.success(result.message)
                            onChanged()
                          }
                        })
                      }
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {visibleMembers.length === 0 ? (
            <p className="p-4 text-center text-[12px] text-muted-foreground">No one in this view.</p>
          ) : null}
        </div>

        <div className="mt-4 space-y-2 border-t border-border pt-4">
          <p className="text-[12px] font-semibold">Add a person</p>
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="h-8 w-full max-w-md rounded-md border px-2 text-[12px]"
            placeholder="Search CRM contacts by name or email"
          />
          {addCandidates.length > 0 ? (
            <ul className="divide-y rounded-lg border border-border">
              {addCandidates.map((row) => (
                <li key={row.contactId} className="flex items-center justify-between gap-2 px-3 py-2 text-[12px]">
                  <span>
                    <span className="font-medium">{row.name}</span>
                    <span className="text-muted-foreground">
                      {" · "}
                      {row.email ?? "no email"} · {row.accountName}
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={pending}
                    className="rounded-md bg-primary px-2.5 py-1 text-[11px] font-semibold text-white"
                    onClick={() =>
                      start(async () => {
                        const result = audience.frozen
                          ? await addAudienceSnapshotMember({
                              audienceId: audience.id,
                              contactId: row.contactId,
                            })
                          : await setAudienceMemberOverride({
                              audienceId: audience.id,
                              contactId: row.contactId,
                              kind: "include",
                            })
                        if (!result.ok) toast.error(result.message)
                        else {
                          toast.success(result.message)
                          setSearch("")
                          onChanged()
                        }
                      })
                    }
                  >
                    Add
                  </button>
                </li>
              ))}
            </ul>
          ) : search.trim().length >= 2 ? (
            <p className="text-[11px] text-muted-foreground">No matching contacts left to add.</p>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function SourceChip({ source }: { source?: MarketingAudienceMember["membershipSource"] }) {
  const label = source === "added" ? "Added" : source === "snapshot" ? "Snapshot" : "Matched"
  return (
    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-700">
      {label}
    </span>
  )
}

function FilterFields({
  name,
  setName,
  relationship,
  setRelationship,
  raceIds,
  setRaceIds,
  allYears,
  setAllYears,
  excludeTrade,
  setExcludeTrade,
  lifecycle,
  setLifecycle,
  spendBand,
  setSpendBand,
  events,
  filtersDisabled,
}: {
  name: string
  setName: (value: string) => void
  relationship: MarketingRelationship
  setRelationship: (value: MarketingRelationship) => void
  raceIds: string[]
  setRaceIds: (value: string[]) => void
  allYears: boolean
  setAllYears: (value: boolean) => void
  excludeTrade: boolean
  setExcludeTrade: (value: boolean) => void
  lifecycle: "" | "lead" | "client"
  setLifecycle: (value: "" | "lead" | "client") => void
  spendBand: SpendBand
  setSpendBand: (value: SpendBand) => void
  events: EventFilterOption[]
  filtersDisabled?: boolean
}) {
  return (
    <>
      <label className="block text-[11px] text-muted-foreground">
        Name
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="mt-1 h-8 w-full rounded-md border px-2 text-[12px]"
          placeholder="Abu Dhabi 2026 — missed it"
        />
      </label>
      <fieldset disabled={filtersDisabled} className="space-y-3 disabled:opacity-60">
        <label className="block text-[11px] text-muted-foreground">
          Relationship
          <select
            value={relationship}
            onChange={(event) => setRelationship(event.target.value as MarketingRelationship)}
            className="mt-1 h-8 w-full rounded-md border px-2 text-[12px]"
          >
            {MARKETING_RELATIONSHIPS.map((value) => (
              <option key={value} value={value}>
                {value.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </label>
        <div className="text-[11px] text-muted-foreground">
          Events
          <div className="mt-1">
            <EventFilter options={events} selectedIds={raceIds} onChange={setRaceIds} />
          </div>
        </div>
        <label className="flex items-center gap-2 text-[12px]">
          <input type="checkbox" checked={allYears} onChange={(event) => setAllYears(event.target.checked)} />
          Include other years of the same circuit
        </label>
        <label className="flex items-center gap-2 text-[12px]">
          <input type="checkbox" checked={excludeTrade} onChange={(event) => setExcludeTrade(event.target.checked)} />
          Direct clients only
        </label>
        <label className="block text-[11px] text-muted-foreground">
          Lead or client
          <select
            value={lifecycle}
            onChange={(event) => setLifecycle(event.target.value as "" | "lead" | "client")}
            className="mt-1 h-8 w-full rounded-md border px-2 text-[12px]"
          >
            <option value="">Any</option>
            <option value="lead">Lead</option>
            <option value="client">Client</option>
          </select>
        </label>
        <label className="block text-[11px] text-muted-foreground">
          Lifetime spend
          <select
            value={spendBand}
            onChange={(event) => setSpendBand(event.target.value as SpendBand)}
            className="mt-1 h-8 w-full rounded-md border px-2 text-[12px]"
          >
            <option value="any">Any</option>
            <option value="none">None yet</option>
            <option value="under10">Under 10,000</option>
            <option value="over10">10,000+</option>
          </select>
        </label>
      </fieldset>
    </>
  )
}
