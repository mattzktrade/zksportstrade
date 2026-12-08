"use client"

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  ArrowDown,
  ArrowUp,
  Building2,
  Plus,
  Search,
  Upload,
  UserRoundPlus,
  UserRoundCheck,
  UsersRound,
  X,
} from "lucide-react"
import { toast } from "sonner"
import {
  assignAccountOwner,
  bulkSetAccountEventInterest,
  createCrmAccount,
} from "@/app/(admin)/admin/clients/profile-actions"
import { AccountBulkUploadModal } from "@/app/(admin)/admin/leads/bulk-upload-modal"
import { AccountKindPills } from "@/components/admin/account-kind-pills"
import { EventMultiSelect } from "@/components/admin/crm-profile-editors"
import {
  AdminPageHeader,
  AdminPanel,
  AdminStatCard,
  AdminStats,
  AdminDesktopTable,
  AdminMobileList,
  StatusPill,
} from "@/components/admin/admin-page-kit"
import type { AdminRaceOption } from "@/lib/admin/queries"
import { ACCOUNT_KIND_OPTIONS, accountKindLabels, type AccountKind } from "@/lib/crm/account-kinds"
import {
  DIRECTORY_EVENT_RELATIONS,
  DIRECTORY_SORT_OPTIONS,
  accountMatchesEvent,
  accountMatchesStatus,
  accountMatchesTypes,
  defaultSortDir,
  eventChipLabel,
  eventChipTone,
  parseTypeFilter,
  sortDirectoryRows,
  sortEventsForChips,
  type DirectoryEventRelation,
  type DirectorySortDir,
  type DirectorySortKey,
  type DirectoryStatusFilter,
  type DirectoryTypeFilter,
} from "@/lib/crm/directory-filters"
import {
  ACCOUNT_LIFECYCLE_LABELS,
  lifecycleTone,
} from "@/lib/crm/account-lifecycle"
import { adminAccountPath, adminContactPath } from "@/lib/crm/profile-links"
import {
  ACCOUNT_SOURCE_LABELS,
  type AccountSource,
  type ClientDirectoryRow,
  type StaffOption,
} from "@/lib/crm/lead-types"
import { bulkSetAccountTypes, fetchClientDirectoryPage } from "@/app/(admin)/admin/leads/actions"
import { readLeadsClientCache, writeLeadsClientCache } from "@/lib/admin/leads-client-cache"
import { PageLoadingSkeleton } from "@/components/page-loading-skeleton"
import { cn } from "@/lib/utils"
import { usePersistedAdminFilters } from "@/lib/admin/use-persisted-admin-filters"
import { isModifiedClick, openInNewTab, pageSearchProps } from "@/lib/browser/laptop-qol"

type View = "accounts" | "contacts"

type DraftContact = {
  id: number
  fullName: string
  email: string
  phone: string
}

let nextContactId = 1
function emptyContact(): DraftContact {
  nextContactId += 1
  return { id: nextContactId, fullName: "", email: "", phone: "" }
}

function money(value: number, currency = "USD"): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(value)
}

function dateTime(value: string | null): string {
  if (!value) return "—"
  return new Date(value).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
}

function sourceTone(source: AccountSource): "green" | "amber" | "red" | "blue" | "purple" | "gray" {
  if (source === "website") return "blue"
  if (source === "referral") return "green"
  if (source === "marketing") return "purple"
  if (source === "manual") return "amber"
  return "gray"
}

function matchesQuery(client: ClientDirectoryRow, query: string): boolean {
  if (!query) return true
  const haystack = [
    client.name,
    client.email,
    client.phone,
    client.owner_name,
    ACCOUNT_SOURCE_LABELS[client.source],
    accountKindLabels(client.account_types),
    ...client.contacts.flatMap((contact) => [contact.full_name, contact.email, contact.phone]),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
  return haystack.includes(query)
}

function raceOptionLabel(race: AdminRaceOption): string {
  return `${race.name} ${race.season}`
}

type ListState = {
  view: View
  query: string
  ownerFilter: string
  sourceFilter: string
  eventFilter: string
  eventRelation: DirectoryEventRelation
  statusFilter: DirectoryStatusFilter
  typeFilter: DirectoryTypeFilter[]
  sortKey: DirectorySortKey
  sortDir: DirectorySortDir
}

const DEFAULT_LIST_STATE: ListState = {
  view: "accounts",
  query: "",
  ownerFilter: "all",
  sourceFilter: "",
  eventFilter: "",
  eventRelation: "any",
  statusFilter: "",
  typeFilter: [],
  sortKey: "activity",
  sortDir: "desc",
}

const URL_KEYS: Record<keyof ListState, string> = {
  view: "view",
  query: "q",
  ownerFilter: "owner",
  sourceFilter: "source",
  eventFilter: "event",
  eventRelation: "rel",
  statusFilter: "status",
  typeFilter: "type",
  sortKey: "sort",
  sortDir: "dir",
}

const RELATIONS = new Set(DIRECTORY_EVENT_RELATIONS.map((item) => item.id))
const SORT_KEYS = new Set(DIRECTORY_SORT_OPTIONS.map((item) => item.id))
const STATUSES = new Set<DirectoryStatusFilter>(["", "booked", "lead", "mismatch"])

/** Filters and sort in the address bar so a view can be shared and reloaded. */
function listStateFromUrl(search: string): Partial<ListState> | null {
  const params = new URLSearchParams(search)
  const out: Partial<ListState> = {}
  const view = params.get(URL_KEYS.view)
  if (view === "accounts" || view === "contacts") out.view = view
  const q = params.get(URL_KEYS.query)
  if (q != null) out.query = q
  const owner = params.get(URL_KEYS.ownerFilter)
  if (owner) out.ownerFilter = owner
  const source = params.get(URL_KEYS.sourceFilter)
  if (source != null) out.sourceFilter = source
  const event = params.get(URL_KEYS.eventFilter)
  if (event != null) out.eventFilter = event
  const rel = params.get(URL_KEYS.eventRelation) as DirectoryEventRelation | null
  if (rel && RELATIONS.has(rel)) out.eventRelation = rel
  const status = params.get(URL_KEYS.statusFilter) as DirectoryStatusFilter | null
  if (status != null && STATUSES.has(status)) out.statusFilter = status
  const type = params.get(URL_KEYS.typeFilter)
  if (type != null) out.typeFilter = parseTypeFilter(type.split(",").filter(Boolean))
  const sort = params.get(URL_KEYS.sortKey) as DirectorySortKey | null
  if (sort && SORT_KEYS.has(sort)) out.sortKey = sort
  const dir = params.get(URL_KEYS.sortDir)
  if (dir === "asc" || dir === "desc") out.sortDir = dir
  return Object.keys(out).length > 0 ? out : null
}

function listStateToSearch(state: ListState): string {
  const params = new URLSearchParams()
  for (const key of Object.keys(DEFAULT_LIST_STATE) as Array<keyof ListState>) {
    const value = state[key]
    const fallback = DEFAULT_LIST_STATE[key]
    if (Array.isArray(value)) {
      if (value.length > 0) params.set(URL_KEYS[key], value.join(","))
      continue
    }
    if (value !== fallback) params.set(URL_KEYS[key], String(value))
  }
  const text = params.toString()
  return text ? `?${text}` : ""
}

const EVENT_CHIP_CLASS: Record<ReturnType<typeof eventChipTone>, string> = {
  attended: "bg-emerald-700 text-white",
  booked: "bg-emerald-100 text-emerald-800",
  enquired: "bg-amber-100 text-amber-800",
  lost: "bg-slate-100 text-slate-400 line-through",
  interested: "bg-sky-50 text-sky-700",
}

function SortHeader({
  label,
  sortKey,
  current,
  dir,
  onSort,
}: {
  label: string
  sortKey: DirectorySortKey
  current: DirectorySortKey
  dir: DirectorySortDir
  onSort: (key: DirectorySortKey) => void
}) {
  const active = current === sortKey
  return (
    <button
      type="button"
      onClick={() => onSort(sortKey)}
      className={cn(
        "inline-flex items-center gap-1 uppercase tracking-wide hover:text-primary",
        active && "text-primary",
      )}
      aria-label={`Sort by ${label}`}
    >
      {label}
      {active ? (
        dir === "asc" ? (
          <ArrowUp className="h-3 w-3" />
        ) : (
          <ArrowDown className="h-3 w-3" />
        )
      ) : null}
    </button>
  )
}

function SelectBox({
  checked,
  onChange,
  label,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
}) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="h-3.5 w-3.5 cursor-pointer accent-primary"
    />
  )
}

export function LeadsClient({
  clients: initialClients,
  staffOptions: initialStaffOptions,
  races: initialRaces,
  currentProfileId,
}: {
  clients: ClientDirectoryRow[]
  staffOptions: StaffOption[]
  races: AdminRaceOption[]
  currentProfileId: string
}) {
  const [clients, setClients] = useState(initialClients)
  const [staffOptions, setStaffOptions] = useState(initialStaffOptions)
  const [races, setRaces] = useState(initialRaces)
  const [listLoading, setListLoading] = useState(initialClients.length === 0)
  const lastRefreshAt = useRef(0)
  const loadGen = useRef(0)
  const refreshPromise = useRef<Promise<{
    clients: ClientDirectoryRow[]
    staffOptions: StaffOption[]
    races: AdminRaceOption[]
  }> | null>(null)
  const [pending, startTransition] = useTransition()
  const router = useRouter()
  const [urlOverride] = useState(() =>
    typeof window === "undefined" ? null : listStateFromUrl(window.location.search),
  )
  const [listState, setListState] = usePersistedAdminFilters<ListState>("zk-admin-leads-filters-v5", DEFAULT_LIST_STATE, {
    override: urlOverride,
  })
  const {
    query,
    ownerFilter,
    sourceFilter,
    eventFilter,
    eventRelation,
    statusFilter,
    typeFilter,
    sortKey,
    sortDir,
  } = listState
  useEffect(() => {
    const search = listStateToSearch(listState)
    if (search === window.location.search) return
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${search}`)
  }, [listState])
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [bulkRaceId, setBulkRaceId] = useState("")
  const [bulkKind, setBulkKind] = useState<AccountKind | "">("")
  const view: View = listState.view === "contacts" ? "contacts" : "accounts"
  const [showCreate, setShowCreate] = useState(false)
  const [showBulkUpload, setShowBulkUpload] = useState(false)
  const [companyName, setCompanyName] = useState("")
  const [accountTypes, setAccountTypes] = useState<AccountKind[]>([])
  const [source, setSource] = useState<AccountSource>("manual")
  const [ownerId, setOwnerId] = useState(currentProfileId)
  const [line1, setLine1] = useState("")
  const [line2, setLine2] = useState("")
  const [city, setCity] = useState("")
  const [postcode, setPostcode] = useState("")
  const [country, setCountry] = useState("")
  const [contacts, setContacts] = useState<DraftContact[]>([emptyContact()])
  const [raceIds, setRaceIds] = useState<string[]>([])
  const [notes, setNotes] = useState("")

  function requestFreshPage(force = false) {
    if (refreshPromise.current && !force) return refreshPromise.current
    const requestGen = ++loadGen.current
    const request = fetchClientDirectoryPage(force).then((result) => {
      if (!result.ok) throw new Error(result.message)
      const page = {
        clients: result.clients,
        staffOptions: result.staffOptions,
        races: result.races,
      }
      if (requestGen === loadGen.current) applyDirectory(page)
      return page
    })
    refreshPromise.current = request.finally(() => {
      if (refreshPromise.current === request) refreshPromise.current = null
    })
    return request
  }

  function applyDirectory(page: {
    clients: ClientDirectoryRow[]
    staffOptions: StaffOption[]
    races: AdminRaceOption[]
  }) {
    setClients(page.clients)
    setStaffOptions(page.staffOptions)
    setRaces(page.races)
    writeLeadsClientCache(page.clients, page.staffOptions, page.races)
    lastRefreshAt.current = Date.now()
  }

  useLayoutEffect(() => {
    const cached = readLeadsClientCache()
    if (cached?.clients.length) {
      setClients(cached.clients)
      setStaffOptions(cached.staffOptions)
      setRaces(cached.races)
      setListLoading(false)
      lastRefreshAt.current = cached.fetchedAt
    }
  }, [])

  useEffect(() => {
    let active = true
    async function loadFresh(force = false) {
      if (!force && Date.now() - lastRefreshAt.current < 60_000) {
        if (active) setListLoading(false)
        return
      }
      try {
        await requestFreshPage(force)
        if (active) setListLoading(false)
      } catch {
        if (active) setListLoading(false)
      }
    }
    void loadFresh()
    function onVisible() {
      if (document.visibilityState !== "visible") return
      void loadFresh()
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      active = false
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [])

  const q = query.trim().toLowerCase()
  const unassignedCount = clients.filter((client) => !client.owner_profile_id).length
  const myCount = clients.filter((client) => client.owner_profile_id === currentProfileId).length
  const contactCount = clients.reduce((sum, client) => sum + client.contacts.length, 0)

  const needTypeCount = clients.filter((client) => client.account_types.length === 0).length
  const mismatchCount = clients.filter((client) => accountMatchesStatus(client, "mismatch")).length

  const filteredClients = useMemo(() => {
    const rows = clients.filter((client) => {
      if (ownerFilter === "mine" && client.owner_profile_id !== currentProfileId) return false
      if (ownerFilter === "unassigned" && client.owner_profile_id) return false
      if (ownerFilter !== "all" && ownerFilter !== "mine" && ownerFilter !== "unassigned") {
        if (client.owner_profile_id !== ownerFilter) return false
      }
      if (sourceFilter && client.source !== sourceFilter) return false
      if (!accountMatchesStatus(client, statusFilter)) return false
      if (!accountMatchesTypes(client, typeFilter)) return false
      if (!accountMatchesEvent(client, eventFilter, eventRelation)) return false
      return matchesQuery(client, q)
    })
    return sortDirectoryRows(rows, sortKey, sortDir)
  }, [
    clients,
    currentProfileId,
    eventFilter,
    eventRelation,
    ownerFilter,
    q,
    sortDir,
    sortKey,
    sourceFilter,
    statusFilter,
    typeFilter,
  ])

  function setSort(key: DirectorySortKey) {
    setListState((current) => ({
      ...current,
      sortKey: key,
      sortDir:
        current.sortKey === key ? (current.sortDir === "asc" ? "desc" : "asc") : defaultSortDir(key),
    }))
  }

  function toggleType(kind: DirectoryTypeFilter) {
    setListState((current) => ({
      ...current,
      typeFilter: current.typeFilter.includes(kind)
        ? current.typeFilter.filter((item) => item !== kind)
        : [...current.typeFilter, kind],
    }))
  }

  function applyBulkType(mode: "replace" | "add") {
    if (!bulkKind) {
      toast.error("Choose a type first.")
      return
    }
    const accountIds = selectedVisible.map((client) => client.id)
    startTransition(async () => {
      const result = await bulkSetAccountTypes({ accountIds, kinds: [bulkKind], mode })
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      toast.success(result.message)
      const next = new Map(result.updated.map((row) => [row.id, row.account_types]))
      setClients((current) =>
        current.map((client) => (next.has(client.id) ? { ...client, account_types: next.get(client.id)! } : client)),
      )
      setSelectedIds(new Set())
      setBulkKind("")
      try {
        await requestFreshPage(true)
      } catch {
        /* optimistic type change stays */
      }
    })
  }

  const contactRows = useMemo(() => {
    return filteredClients.flatMap((client) =>
      client.contacts.map((contact) => ({ client, contact })),
    )
  }, [filteredClients])

  const raceLabel = useMemo(
    () => new Map(races.map((race) => [race.id, `${race.short_name || race.name} ’${String(race.season).slice(-2)}`])),
    [races],
  )
  const selectedVisible = filteredClients.filter((client) => selectedIds.has(client.id))
  const allVisibleSelected = filteredClients.length > 0 && selectedVisible.length === filteredClients.length

  function toggleSelected(accountId: string, checked: boolean) {
    setSelectedIds((current) => {
      const next = new Set(current)
      if (checked) next.add(accountId)
      else next.delete(accountId)
      return next
    })
  }

  function toggleAllVisible(checked: boolean) {
    setSelectedIds((current) => {
      const next = new Set(current)
      for (const client of filteredClients) {
        if (checked) next.add(client.id)
        else next.delete(client.id)
      }
      return next
    })
  }

  function applyBulkInterest(interested: boolean) {
    const raceId = bulkRaceId || eventFilter
    if (!raceId) {
      toast.error("Choose an event first.")
      return
    }
    const accountIds = selectedVisible.map((client) => client.id)
    startTransition(async () => {
      const result = await bulkSetAccountEventInterest({ accountIds, raceId, interested })
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      toast.success(result.message)
      const targets = new Set(accountIds)
      setClients((current) =>
        current.map((client) => {
          if (!targets.has(client.id)) return client
          const ids = client.interest_race_ids.filter((id) => id !== raceId)
          const hasEvent = client.events.some((event) => event.race_id === raceId)
          const events = hasEvent
            ? client.events.map((event) => (event.race_id === raceId ? { ...event, interested } : event))
            : interested
              ? [
                  ...client.events,
                  {
                    race_id: raceId,
                    booked: false,
                    attended: false,
                    enquired: false,
                    interested: true,
                    open_enquiry: false,
                    lost_only: false,
                    booking_refs: [],
                  },
                ]
              : client.events
          return { ...client, interest_race_ids: interested ? [...ids, raceId] : ids, events }
        }),
      )
      setSelectedIds(new Set())
      try {
        await requestFreshPage(true)
      } catch {
        /* optimistic interest change stays */
      }
    })
  }

  function eventChips(client: ClientDirectoryRow) {
    const events = sortEventsForChips(client.events.filter((event) => raceLabel.has(event.race_id)))
    if (events.length === 0) return <span className="text-slate-300">—</span>
    const focused = eventFilter ? events.filter((event) => event.race_id === eventFilter) : []
    const shown = [...focused, ...events.filter((event) => event.race_id !== eventFilter)].slice(0, 3)
    return (
      <div className="flex max-w-[220px] flex-wrap gap-1">
        {shown.map((event) => {
          const refs = event.booking_refs.length > 0 ? ` · ${event.booking_refs.join(", ")}` : ""
          const interest = event.interested && (event.booked || event.enquired) ? " · also marked interested" : ""
          return (
            <span
              key={event.race_id}
              title={`${eventChipLabel(event)}${refs}${interest}`}
              className={cn(
                "rounded px-1.5 py-0.5 text-[8px]",
                EVENT_CHIP_CLASS[eventChipTone(event)],
                event.race_id === eventFilter && "ring-1 ring-primary",
              )}
            >
              {raceLabel.get(event.race_id)}
            </span>
          )
        })}
        {events.length > 3 ? <span className="text-[8px] text-slate-400">+{events.length - 3}</span> : null}
      </div>
    )
  }

  function statusPills(client: ClientDirectoryRow) {
    const mismatch = accountMatchesStatus(client, "mismatch")
    return (
      <>
        <StatusPill tone={lifecycleTone(client.lifecycle)}>{ACCOUNT_LIFECYCLE_LABELS[client.lifecycle]}</StatusPill>
        {client.lifecycle_manual ? (
          <span
            className="text-[8px] font-medium text-amber-700"
            title="Set by hand on the account. Bookings will not change it."
          >
            manual
          </span>
        ) : null}
        {mismatch && !client.lifecycle_manual ? (
          <span
            className="text-[8px] font-medium text-red-600"
            title={client.has_booking ? "Has a booking but is labelled Lead" : "Labelled Client but has no booking"}
          >
            check
          </span>
        ) : null}
      </>
    )
  }

  function updateContact(id: number, patch: Partial<DraftContact>) {
    setContacts((current) => current.map((contact) => (contact.id === id ? { ...contact, ...patch } : contact)))
  }

  function resetCreate() {
    setCompanyName("")
    setAccountTypes([])
    setSource("manual")
    setOwnerId(currentProfileId)
    setLine1("")
    setLine2("")
    setCity("")
    setPostcode("")
    setCountry("")
    setContacts([emptyContact()])
    setRaceIds([])
    setNotes("")
    setShowCreate(false)
  }

  function submitAccount() {
    startTransition(async () => {
      const result = await createCrmAccount({
        name: companyName,
        accountTypes,
        source,
        ownerProfileId: ownerId || null,
        billing: { line1, line2, city, postcode, country },
        contacts,
        raceIds,
        notes,
      })
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      toast.success(result.message)
      resetCreate()
      if (result.accountId) {
        router.push(adminAccountPath(result.accountId))
        return
      }
      try {
        await requestFreshPage(true)
      } catch {
        /* keep current list */
      }
    })
  }

  function changeOwner(accountId: string, nextOwnerId: string) {
    startTransition(async () => {
      const result = await assignAccountOwner({
        accountId,
        ownerProfileId: nextOwnerId || null,
      })
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      toast.success(result.message)
      const owner = staffOptions.find((item) => item.id === nextOwnerId)
      setClients((current) =>
        current.map((client) =>
          client.id === accountId
            ? {
                ...client,
                owner_profile_id: nextOwnerId || null,
                owner_name: nextOwnerId ? owner?.name ?? client.owner_name : null,
              }
            : client,
        ),
      )
      try {
        await requestFreshPage(true)
      } catch {
        /* optimistic owner change stays */
      }
    })
  }

  if (listLoading && clients.length === 0) {
    return (
      <div className="space-y-3">
        <AdminPageHeader
          title="Accounts"
          description="Companies and people in one directory. A signed booking or order marks them as a client; cancelling every booking moves them back to a lead."
        />
        <PageLoadingSkeleton />
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <AdminPageHeader
        title="Accounts"
        description="Companies and people in one directory. A signed booking or order marks them as a client; cancelling every booking moves them back to a lead."
      />

      <AdminStats className="sm:grid-cols-2 xl:grid-cols-4">
        <AdminStatCard icon={Building2} value={clients.length} label="Accounts" tone="blue" />
        <AdminStatCard icon={UsersRound} value={contactCount} label="Contacts" tone="purple" />
        <AdminStatCard icon={UserRoundPlus} value={unassignedCount} label="Unassigned" tone="amber" />
        <AdminStatCard icon={UserRoundCheck} value={myCount} label="My accounts" tone="green" />
      </AdminStats>

      <AdminPanel>
        <div className="flex flex-wrap items-center gap-2 border-b border-[#eceef1] px-4 pt-3">
          {(["accounts", "contacts"] as const).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setListState((current) => ({ ...current, view: item }))}
              className={cn(
                "border-b-2 px-3 pb-3 text-[10px] font-semibold capitalize",
                view === item ? "border-primary text-primary" : "border-transparent text-slate-500",
              )}
            >
              {item === "accounts" ? "Accounts" : "Contacts"}
            </button>
          ))}
          <div className="mb-3 flex w-full flex-col gap-2 sm:ml-auto sm:w-auto sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={() => setShowBulkUpload(true)}
              className="flex h-9 items-center justify-center gap-1.5 rounded-md border px-4 text-[9px] font-semibold"
            >
              <Upload className="h-3.5 w-3.5" /> Bulk upload
            </button>
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="flex h-9 items-center justify-center gap-1.5 rounded-md bg-primary px-4 text-[9px] font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" /> New account
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-[#eceef1] p-3">
          <select
            value={ownerFilter}
            onChange={(e) => setListState((current) => ({ ...current, ownerFilter: e.target.value }))}
            className="h-9 rounded-md border bg-white px-3 text-[9px]"
          >
            <option value="all">All owners</option>
            <option value="mine">Mine</option>
            <option value="unassigned">Unassigned</option>
            {staffOptions.map((owner) => (
              <option key={owner.id} value={owner.id}>
                {owner.name}
              </option>
            ))}
          </select>
          <select
            value={sourceFilter}
            onChange={(e) => setListState((current) => ({ ...current, sourceFilter: e.target.value }))}
            className="h-9 rounded-md border bg-white px-3 text-[9px]"
          >
            <option value="">All sources</option>
            {Object.entries(ACCOUNT_SOURCE_LABELS).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) =>
              setListState((current) => ({ ...current, statusFilter: e.target.value as DirectoryStatusFilter }))
            }
            className={cn(
              "h-9 rounded-md border bg-white px-3 text-[9px]",
              statusFilter && "border-primary/50 text-primary",
            )}
            title="Booked = a signed-or-later deal or a non-cancelled order, for any event. Needs checking = Client with no booking, or Lead with a booking, unless staff set the status by hand."
          >
            <option value="">All statuses</option>
            <option value="booked">Booked clients (any event)</option>
            <option value="lead">Leads (no booking)</option>
            <option value="mismatch">Status needs checking</option>
          </select>
          <details className="relative">
            <summary
              className={cn(
                "flex h-9 cursor-pointer list-none items-center rounded-md border bg-white px-3 text-[9px]",
                typeFilter.length > 0 && "border-primary/50 text-primary",
              )}
            >
              {typeFilter.length === 0
                ? "All types"
                : typeFilter
                    .map((kind) =>
                      kind === "unspecified"
                        ? "Unspecified"
                        : ACCOUNT_KIND_OPTIONS.find((option) => option.id === kind)?.label ?? kind,
                    )
                    .join(", ")}
            </summary>
            <div className="absolute left-0 z-30 mt-1 w-52 space-y-1 rounded-md border bg-white p-2 shadow-lg">
              {[...ACCOUNT_KIND_OPTIONS, { id: "unspecified" as const, label: "Unspecified (no type)" }].map(
                (option) => (
                  <label key={option.id} className="flex cursor-pointer items-center gap-2 text-[9px]">
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5 accent-primary"
                      checked={typeFilter.includes(option.id)}
                      onChange={() => toggleType(option.id)}
                    />
                    {option.label}
                  </label>
                ),
              )}
              {typeFilter.length > 0 ? (
                <button
                  type="button"
                  className="pt-1 text-[9px] text-slate-500 hover:text-primary"
                  onClick={() => setListState((current) => ({ ...current, typeFilter: [] }))}
                >
                  Clear types
                </button>
              ) : null}
            </div>
          </details>
          <select
            value={eventFilter}
            onChange={(e) => setListState((current) => ({ ...current, eventFilter: e.target.value }))}
            className={cn(
              "h-9 max-w-[200px] rounded-md border bg-white px-3 text-[9px]",
              eventFilter && "border-primary/50 text-primary",
            )}
            title="Pick an event, then choose how the account relates to it"
          >
            <option value="">All events</option>
            {races.map((race) => (
              <option key={race.id} value={race.id}>
                {raceOptionLabel(race)}
              </option>
            ))}
          </select>
          {eventFilter ? (
            <select
              value={eventRelation}
              onChange={(e) =>
                setListState((current) => ({ ...current, eventRelation: e.target.value as DirectoryEventRelation }))
              }
              className="h-9 rounded-md border border-primary/50 bg-white px-3 text-[9px] text-primary"
              title="Booked and Attended come from deals, orders and check-ins. Marked interested is the hand-set tag."
            >
              {DIRECTORY_EVENT_RELATIONS.map((relation) => (
                <option key={relation.id} value={relation.id}>
                  {relation.label}
                </option>
              ))}
            </select>
          ) : null}
          <select
            value={`${sortKey}:${sortDir}`}
            onChange={(e) => {
              const [key, dir] = e.target.value.split(":") as [DirectorySortKey, DirectorySortDir]
              setListState((current) => ({ ...current, sortKey: key, sortDir: dir }))
            }}
            className="h-9 rounded-md border bg-white px-3 text-[9px] lg:hidden"
            aria-label="Sort by"
          >
            {DIRECTORY_SORT_OPTIONS.flatMap((option) => [
              <option key={`${option.id}:desc`} value={`${option.id}:desc`}>
                Sort: {option.label} {option.id === "name" ? "Z–A" : "high to low"}
              </option>,
              <option key={`${option.id}:asc`} value={`${option.id}:asc`}>
                Sort: {option.label} {option.id === "name" ? "A–Z" : "low to high"}
              </option>,
            ])}
          </select>
          <div className="relative w-full min-w-0 sm:ml-auto sm:min-w-[240px] sm:max-w-sm sm:flex-1">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              {...pageSearchProps}
              value={query}
              onChange={(e) => setListState((current) => ({ ...current, query: e.target.value }))}
              placeholder="Search companies, contacts, email..."
              className="h-9 w-full rounded-md border pl-9 pr-3 text-[9px] outline-none focus:border-primary/50"
            />
          </div>
        </div>

        {needTypeCount > 0 || mismatchCount > 0 || filteredClients.length !== clients.length ? (
          <div className="flex flex-wrap items-center gap-2 border-b border-[#eceef1] px-4 py-2 text-[9px]">
            <span className="text-slate-500">
              Showing {filteredClients.length} of {clients.length} accounts
            </span>
            {needTypeCount > 0 ? (
              <button
                type="button"
                onClick={() =>
                  setListState((current) => ({ ...current, view: "accounts", typeFilter: ["unspecified"] }))
                }
                className="rounded-full bg-amber-50 px-2.5 py-1 font-semibold text-amber-800 hover:bg-amber-100"
                title="Accounts with no type are left out of 'Direct clients only' marketing groups"
              >
                {needTypeCount} account{needTypeCount === 1 ? "" : "s"} need a type
              </button>
            ) : null}
            {mismatchCount > 0 ? (
              <button
                type="button"
                onClick={() => setListState((current) => ({ ...current, statusFilter: "mismatch" }))}
                className="rounded-full bg-red-50 px-2.5 py-1 font-semibold text-red-700 hover:bg-red-100"
                title="Client/Lead label does not match their bookings. Statuses set by hand are left out."
              >
                {mismatchCount} status{mismatchCount === 1 ? "" : "es"} to check
              </button>
            ) : null}
            {filteredClients.length !== clients.length ? (
              <button
                type="button"
                onClick={() =>
                  setListState((current) => ({ ...DEFAULT_LIST_STATE, view: current.view, sortKey: current.sortKey, sortDir: current.sortDir }))
                }
                className="ml-auto text-slate-500 hover:text-primary"
              >
                Clear filters
              </button>
            ) : null}
          </div>
        ) : null}

        {selectedVisible.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 border-b border-[#eceef1] bg-primary/5 px-4 py-2.5">
            <span className="text-[9px] font-semibold text-primary">
              {selectedVisible.length} account{selectedVisible.length === 1 ? "" : "s"} selected
            </span>
            <select
              value={bulkRaceId || eventFilter}
              onChange={(e) => setBulkRaceId(e.target.value)}
              className="h-8 max-w-[240px] rounded-md border bg-white px-2 text-[9px]"
            >
              <option value="">Choose event…</option>
              {races.map((race) => (
                <option key={race.id} value={race.id}>
                  {raceOptionLabel(race)}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={pending}
              onClick={() => applyBulkInterest(true)}
              className="h-8 rounded-md bg-primary px-3 text-[9px] font-semibold text-white disabled:opacity-50"
            >
              Mark interested
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => applyBulkInterest(false)}
              className="h-8 rounded-md border bg-white px-3 text-[9px] font-semibold disabled:opacity-50"
            >
              Remove interest
            </button>
            <span className="mx-1 h-5 w-px bg-primary/20" aria-hidden />
            <select
              value={bulkKind}
              onChange={(e) => setBulkKind(e.target.value as AccountKind | "")}
              className="h-8 rounded-md border bg-white px-2 text-[9px]"
              aria-label="Account type to set"
            >
              <option value="">Choose type…</option>
              {ACCOUNT_KIND_OPTIONS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={pending || !bulkKind}
              onClick={() => applyBulkType("replace")}
              className="h-8 rounded-md bg-primary px-3 text-[9px] font-semibold text-white disabled:opacity-50"
              title="Replace the type on every selected account"
            >
              Set type
            </button>
            <button
              type="button"
              disabled={pending || !bulkKind}
              onClick={() => applyBulkType("add")}
              className="h-8 rounded-md border bg-white px-3 text-[9px] font-semibold disabled:opacity-50"
              title="Keep existing types and add this one"
            >
              Add type
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="ml-auto text-[9px] text-slate-500 hover:text-primary"
            >
              Clear selection
            </button>
          </div>
        ) : null}

        {view === "accounts" ? (
          <>
          <AdminDesktopTable>
            <table className="w-full min-w-[1200px] text-left">
              <thead className="bg-[#fafbfc] text-[8px] uppercase tracking-wide text-[#92969e]">
                <tr>
                  <th className="w-8 py-2 pl-4">
                    <SelectBox
                      label="Select all accounts in this view"
                      checked={allVisibleSelected}
                      onChange={toggleAllVisible}
                    />
                  </th>
                  <th className="px-4 py-2 font-medium">
                    <SortHeader label="Company" sortKey="name" current={sortKey} dir={sortDir} onSort={setSort} />
                  </th>
                  <th className="px-4 py-2 font-medium">Primary contact</th>
                  <th className="px-4 py-2 font-medium">Source</th>
                  <th className="px-4 py-2 font-medium">Events</th>
                  <th className="px-4 py-2 font-medium">Owner</th>
                  <th className="px-4 py-2 font-medium">
                    <SortHeader label="Deals" sortKey="deals" current={sortKey} dir={sortDir} onSort={setSort} />
                  </th>
                  <th className="px-4 py-2 font-medium">
                    <SortHeader
                      label="Lifetime value"
                      sortKey="value"
                      current={sortKey}
                      dir={sortDir}
                      onSort={setSort}
                    />
                  </th>
                  <th className="px-4 py-2 font-medium">
                    <SortHeader
                      label="Last activity"
                      sortKey="activity"
                      current={sortKey}
                      dir={sortDir}
                      onSort={setSort}
                    />
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y text-[9px]">
                {filteredClients.map((client) => {
                  const primary = client.contacts.find((contact) => contact.is_primary) ?? client.contacts[0]
                  return (
                    <tr
                      key={client.id}
                      className={cn("hover:bg-slate-50", selectedIds.has(client.id) && "bg-primary/5")}
                      onClick={(event) => {
                        if ((event.target as HTMLElement).closest("a,button,input,select,textarea,label")) return
                        if (!isModifiedClick(event)) return
                        openInNewTab(adminAccountPath(client.id))
                      }}
                    >
                      <td className="py-3 pl-4">
                        <SelectBox
                          label={`Select ${client.name}`}
                          checked={selectedIds.has(client.id)}
                          onChange={(checked) => toggleSelected(client.id, checked)}
                        />
                      </td>
                      <td className="px-4 py-3">
                        <Link href={adminAccountPath(client.id)} className="font-semibold text-primary hover:underline">
                          {client.name}
                        </Link>
                        <p className="text-[8px] text-slate-400">{accountKindLabels(client.account_types)}</p>
                      </td>
                      <td className="px-4 py-3">
                        {primary ? (
                          <Link
                            href={adminContactPath(client.id, primary.id)}
                            className="hover:text-primary hover:underline"
                          >
                            {primary.full_name}
                          </Link>
                        ) : (
                          "—"
                        )}
                        <p className="text-[8px] text-slate-400">
                          {primary?.email || client.email || "No email"}
                          {` · ${client.contacts.length} contact${client.contacts.length === 1 ? "" : "s"}`}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1">
                          {statusPills(client)}
                          <StatusPill tone={sourceTone(client.source)}>
                            {ACCOUNT_SOURCE_LABELS[client.source]}
                          </StatusPill>
                        </div>
                      </td>
                      <td className="px-4 py-3">{eventChips(client)}</td>
                      <td className="px-4 py-3">
                        <select
                          value={client.owner_profile_id ?? ""}
                          disabled={pending}
                          onChange={(e) => changeOwner(client.id, e.target.value)}
                          className="h-8 max-w-[180px] rounded-md border bg-white px-2 text-[9px] disabled:opacity-50"
                        >
                          <option value="">Unassigned</option>
                          {staffOptions.map((owner) => (
                            <option key={owner.id} value={owner.id}>
                              {owner.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3">{client.deal_count}</td>
                      <td className="px-4 py-3 font-semibold">{money(client.lifetime_spend)}</td>
                      <td className="px-4 py-3">{dateTime(client.last_activity_at)}</td>
                    </tr>
                  )
                })}
                {filteredClients.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-14 text-center text-[10px] text-slate-400">
                      No accounts match this view.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </AdminDesktopTable>
          <AdminMobileList>
            {filteredClients.map((client) => {
              const primary = client.contacts.find((contact) => contact.is_primary) ?? client.contacts[0]
              return (
                <div key={client.id} className="space-y-2 px-4 py-3">
                  <Link href={adminAccountPath(client.id)} className="font-semibold text-primary">
                    {client.name}
                  </Link>
                  <p className="text-[8px] text-slate-400">{accountKindLabels(client.account_types)}</p>
                  {primary ? (
                    <p className="text-[10px] text-slate-600">
                      {primary.full_name}
                      {primary.email ? ` · ${primary.email}` : ""}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-2">
                    {statusPills(client)}
                    <StatusPill tone={sourceTone(client.source)}>
                      {ACCOUNT_SOURCE_LABELS[client.source]}
                    </StatusPill>
                    <span className="text-[8px] text-slate-500">{client.deal_count} deals · {money(client.lifetime_spend)}</span>
                  </div>
                  {eventChips(client)}
                </div>
              )
            })}
            {filteredClients.length === 0 ? (
              <p className="px-4 py-14 text-center text-[10px] text-slate-400">No accounts match this view.</p>
            ) : null}
          </AdminMobileList>
          </>
        ) : (
          <>
          <AdminDesktopTable>
            <table className="w-full min-w-[1140px] text-left">
              <thead className="bg-[#fafbfc] text-[8px] uppercase tracking-wide text-[#92969e]">
                <tr>
                  <th className="w-8 py-2 pl-4">
                    <SelectBox
                      label="Select all contacts in this view"
                      checked={allVisibleSelected}
                      onChange={toggleAllVisible}
                    />
                  </th>
                  <th className="px-4 py-2 font-medium">Contact</th>
                  <th className="px-4 py-2 font-medium">Company</th>
                  <th className="px-4 py-2 font-medium">Details</th>
                  <th className="px-4 py-2 font-medium">Source</th>
                  <th className="px-4 py-2 font-medium">Events</th>
                  <th className="px-4 py-2 font-medium">Owner</th>
                </tr>
              </thead>
              <tbody className="divide-y text-[9px]">
                {contactRows.map(({ client, contact }) => (
                  <tr
                    key={contact.id}
                    className={cn("hover:bg-slate-50", selectedIds.has(client.id) && "bg-primary/5")}
                    onClick={(event) => {
                      if ((event.target as HTMLElement).closest("a,button,input,select,textarea,label")) return
                      if (!isModifiedClick(event)) return
                      openInNewTab(adminContactPath(client.id, contact.id))
                    }}
                  >
                    <td className="py-3 pl-4">
                      <SelectBox
                        label={`Select ${contact.full_name}`}
                        checked={selectedIds.has(client.id)}
                        onChange={(checked) => toggleSelected(client.id, checked)}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        href={adminContactPath(client.id, contact.id)}
                        className="font-semibold text-primary hover:underline"
                      >
                        {contact.full_name}
                      </Link>
                      <p className="text-[8px] text-slate-400">
                        {contact.job_title || (contact.is_primary ? "Primary contact" : "Contact")}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <Link href={adminAccountPath(client.id)} className="hover:text-primary hover:underline">
                        {client.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <p>{contact.email || client.email || "—"}</p>
                      <p className="text-[8px] text-slate-400">{contact.phone || client.phone || "—"}</p>
                    </td>
                    <td className="px-4 py-3">
                      <StatusPill tone={sourceTone(client.source)}>
                        {ACCOUNT_SOURCE_LABELS[client.source]}
                      </StatusPill>
                    </td>
                    <td className="px-4 py-3">{eventChips(client)}</td>
                    <td className="px-4 py-3">
                      <select
                        value={client.owner_profile_id ?? ""}
                        disabled={pending}
                        onChange={(e) => changeOwner(client.id, e.target.value)}
                        className="h-8 max-w-[180px] rounded-md border bg-white px-2 text-[9px] disabled:opacity-50"
                      >
                        <option value="">Unassigned</option>
                        {staffOptions.map((owner) => (
                          <option key={owner.id} value={owner.id}>
                            {owner.name}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
                {contactRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-14 text-center text-[10px] text-slate-400">
                      No contacts match this view.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </AdminDesktopTable>
          <AdminMobileList>
            {contactRows.map(({ client, contact }) => (
              <Link
                key={contact.id}
                href={adminContactPath(client.id, contact.id)}
                className="block space-y-1 px-4 py-3"
              >
                <p className="font-semibold text-primary">{contact.full_name}</p>
                <p className="text-[10px] text-slate-600">{client.name}</p>
                <p className="text-[8px] text-slate-400">{contact.email || "No email"}</p>
              </Link>
            ))}
            {contactRows.length === 0 ? (
              <p className="px-4 py-14 text-center text-[10px] text-slate-400">No contacts match this view.</p>
            ) : null}
          </AdminMobileList>
          </>
        )}
      </AdminPanel>

      {showBulkUpload ? (
        <AccountBulkUploadModal
          staffOptions={staffOptions}
          races={races}
          onClose={() => setShowBulkUpload(false)}
          onImported={() => {
            void requestFreshPage(true).catch(() => undefined)
          }}
        />
      ) : null}

      {showCreate ? (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4"
          data-escape-close=""
          onClick={resetCreate}
        >
          <div
            className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-start justify-between px-6 pt-6">
              <div>
                <h2 className="text-lg font-semibold">New account</h2>
                <p className="text-sm text-slate-500">
                  Add the company, tick every type that applies, then add the people you speak to.
                </p>
              </div>
              <button type="button" onClick={resetCreate}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-6 py-5">
              <div className="space-y-5">
              <label className="block text-sm">
                <span className="mb-1 block font-medium">
                  {accountTypes.includes("direct_client") ? "Name" : "Company name"}
                </span>
                <input
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder={accountTypes.includes("direct_client") ? "e.g. Jane Smith" : "e.g. Apex Travel"}
                  className="h-11 w-full rounded-md border px-3"
                />
                <span className="mt-1.5 block text-xs text-slate-500">
                  If this is a direct client / end user, put their name here instead of a company.
                </span>
              </label>

              <div>
                <p className="mb-1 text-sm font-medium">Type</p>
                <p className="mb-2 text-xs text-slate-500">
                  Select all that apply — a ticket agent can also be a supplier.
                </p>
                <AccountKindPills value={accountTypes} onChange={setAccountTypes} />
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <label className="text-sm">
                  <span className="mb-1 block font-medium">Source</span>
                  <select
                    value={source}
                    onChange={(e) => setSource(e.target.value as AccountSource)}
                    className="h-11 w-full rounded-md border bg-white px-3"
                  >
                    {Object.entries(ACCOUNT_SOURCE_LABELS).map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-sm">
                  <span className="mb-1 block font-medium">Owner</span>
                  <select
                    value={ownerId}
                    onChange={(e) => setOwnerId(e.target.value)}
                    className="h-11 w-full rounded-md border bg-white px-3"
                  >
                    {staffOptions.map((owner) => (
                      <option key={owner.id} value={owner.id}>
                        {owner.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div>
                <p className="mb-2 text-sm font-medium">Address</p>
                <div className="grid gap-3">
                  <input
                    value={line1}
                    onChange={(e) => setLine1(e.target.value)}
                    placeholder="Address line 1"
                    className="h-11 w-full rounded-md border px-3 text-sm"
                  />
                  <input
                    value={line2}
                    onChange={(e) => setLine2(e.target.value)}
                    placeholder="Address line 2 (optional)"
                    className="h-11 w-full rounded-md border px-3 text-sm"
                  />
                  <div className="grid gap-3 md:grid-cols-3">
                    <input
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="City"
                      className="h-11 w-full rounded-md border px-3 text-sm"
                    />
                    <input
                      value={postcode}
                      onChange={(e) => setPostcode(e.target.value)}
                      placeholder="Postcode (optional)"
                      className="h-11 w-full rounded-md border px-3 text-sm"
                    />
                    <input
                      value={country}
                      onChange={(e) => setCountry(e.target.value)}
                      placeholder="Country"
                      className="h-11 w-full rounded-md border px-3 text-sm"
                    />
                  </div>
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium">Contacts</p>
                    <p className="text-xs text-slate-500">The first named person is the primary contact.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setContacts((current) => [...current, emptyContact()])}
                    className="flex h-8 items-center gap-1 rounded-md border px-3 text-xs font-medium text-primary"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add contact
                  </button>
                </div>
                <div className="space-y-3">
                  {contacts.map((contact, index) => (
                    <div key={contact.id} className="rounded-lg border border-[#eceef1] p-3">
                      <div className="mb-2 flex items-center justify-between">
                        <p className="text-xs font-medium text-slate-500">
                          {index === 0 ? "Primary contact" : `Contact ${index + 1}`}
                        </p>
                        {contacts.length > 1 ? (
                          <button
                            type="button"
                            onClick={() =>
                              setContacts((current) => current.filter((item) => item.id !== contact.id))
                            }
                            className="text-xs text-slate-400 hover:text-primary"
                          >
                            Remove
                          </button>
                        ) : null}
                      </div>
                      <div className="grid gap-2 md:grid-cols-3">
                        <input
                          value={contact.fullName}
                          onChange={(e) => updateContact(contact.id, { fullName: e.target.value })}
                          placeholder="Full name"
                          className="h-10 rounded-md border px-3 text-sm"
                        />
                        <input
                          type="email"
                          value={contact.email}
                          onChange={(e) => updateContact(contact.id, { email: e.target.value })}
                          placeholder="Email"
                          className="h-10 rounded-md border px-3 text-sm"
                        />
                        <input
                          value={contact.phone}
                          onChange={(e) => updateContact(contact.id, { phone: e.target.value })}
                          placeholder="Phone"
                          className="h-10 rounded-md border px-3 text-sm"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-1 text-sm font-medium">Event interests</p>
                <p className="mb-2 text-xs text-slate-500">
                  Search and add any races they care about. Click a chip to remove it.
                </p>
                <EventMultiSelect
                  races={races}
                  selectedIds={raceIds}
                  onChange={setRaceIds}
                  placeholder="Search events…"
                  inputClassName="h-11 w-full rounded-md border px-3 text-sm outline-none focus:border-primary/40"
                />
              </div>

              <label className="block text-sm">
                <span className="mb-1 block font-medium">Notes</span>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="min-h-20 w-full rounded-md border p-3"
                />
              </label>
              </div>
            </div>
            <div className="flex shrink-0 justify-end gap-2 border-t border-[#eceef1] px-6 py-4">
              <button type="button" onClick={resetCreate} className="h-10 rounded-md border px-4 text-sm">
                Cancel
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={submitAccount}
                className="h-10 rounded-md bg-primary px-5 text-sm font-semibold text-white disabled:opacity-50"
              >
                {pending ? "Creating…" : "Create account"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
