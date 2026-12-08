import { ACCOUNT_KINDS, type AccountKind } from "@/lib/crm/account-kinds"
import type { ClientDirectoryEvent, ClientDirectoryRow } from "@/lib/crm/lead-types"

export type DirectoryEventRelation = "any" | "booked" | "attended" | "enquired" | "interested"

export const DIRECTORY_EVENT_RELATIONS: Array<{ id: DirectoryEventRelation; label: string }> = [
  { id: "any", label: "Any link" },
  { id: "booked", label: "Booked" },
  { id: "attended", label: "Attended" },
  { id: "enquired", label: "Enquired, did not book" },
  { id: "interested", label: "Marked interested" },
]

/** `booked` = has a booking; `lead` = no booking; `mismatch` = Client/Lead disagrees with bookings and was not set by hand. */
export type DirectoryStatusFilter = "" | "booked" | "lead" | "mismatch"

export type DirectoryTypeFilter = AccountKind | "unspecified"

export type DirectorySortKey = "activity" | "deals" | "value" | "name"
export type DirectorySortDir = "asc" | "desc"

export const DIRECTORY_SORT_OPTIONS: Array<{ id: DirectorySortKey; label: string }> = [
  { id: "activity", label: "Last activity" },
  { id: "deals", label: "Deals" },
  { id: "value", label: "Lifetime value" },
  { id: "name", label: "Company" },
]

export function defaultSortDir(key: DirectorySortKey): DirectorySortDir {
  return key === "name" ? "asc" : "desc"
}

export function directoryEventMatches(
  event: ClientDirectoryEvent | undefined,
  relation: DirectoryEventRelation,
): boolean {
  if (!event) return false
  switch (relation) {
    case "booked":
      return event.booked
    case "attended":
      return event.attended
    case "enquired":
      return event.enquired
    case "interested":
      return event.interested
    case "any":
      return event.booked || event.attended || event.enquired || event.interested
  }
}

export function accountMatchesEvent(
  client: Pick<ClientDirectoryRow, "events">,
  raceId: string,
  relation: DirectoryEventRelation,
): boolean {
  if (!raceId) return true
  return directoryEventMatches(
    client.events.find((event) => event.race_id === raceId),
    relation,
  )
}

export function accountMatchesStatus(
  client: Pick<ClientDirectoryRow, "has_booking" | "lifecycle" | "lifecycle_manual">,
  status: DirectoryStatusFilter,
): boolean {
  if (status === "booked") return client.has_booking
  if (status === "lead") return !client.has_booking
  if (status === "mismatch") {
    if (client.lifecycle_manual) return false
    return (client.lifecycle === "client") !== client.has_booking
  }
  return true
}

export function accountMatchesTypes(
  client: Pick<ClientDirectoryRow, "account_types">,
  types: DirectoryTypeFilter[],
): boolean {
  if (types.length === 0) return true
  if (client.account_types.length === 0) return types.includes("unspecified")
  return client.account_types.some((kind) => types.includes(kind))
}

export function parseTypeFilter(values: unknown): DirectoryTypeFilter[] {
  if (!Array.isArray(values)) return []
  return values.filter(
    (value): value is DirectoryTypeFilter =>
      value === "unspecified" || (typeof value === "string" && (ACCOUNT_KINDS as readonly string[]).includes(value)),
  )
}

export function sortDirectoryRows<
  T extends Pick<ClientDirectoryRow, "deal_count" | "lifetime_spend" | "last_activity_at" | "name">,
>(rows: T[], key: DirectorySortKey, dir: DirectorySortDir): T[] {
  const sign = dir === "asc" ? 1 : -1
  const tie = (a: T, b: T) => b.last_activity_at.localeCompare(a.last_activity_at) || a.name.localeCompare(b.name)
  return [...rows].sort((a, b) => {
    let primary = 0
    if (key === "deals") primary = (a.deal_count - b.deal_count) * sign
    else if (key === "value") primary = (a.lifetime_spend - b.lifetime_spend) * sign
    else if (key === "activity") primary = a.last_activity_at.localeCompare(b.last_activity_at) * sign
    else primary = a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) * sign
    return primary || tie(a, b)
  })
}

export function eventChipLabel(event: ClientDirectoryEvent): string {
  if (event.attended) return "Attended"
  if (event.booked) return "Booked"
  if (event.enquired) {
    if (event.open_enquiry) return "Open enquiry"
    if (event.lost_only) return "Enquired, lost"
    return "Enquired"
  }
  return "Marked interested"
}

export function eventChipTone(event: ClientDirectoryEvent): "attended" | "booked" | "enquired" | "lost" | "interested" {
  if (event.attended) return "attended"
  if (event.booked) return "booked"
  if (event.enquired) return event.lost_only ? "lost" : "enquired"
  return "interested"
}

/** Strongest relationship first, then race id, so chips read booked → enquired → interested. */
export function sortEventsForChips(events: ClientDirectoryEvent[]): ClientDirectoryEvent[] {
  const rank = (event: ClientDirectoryEvent) => {
    const tone = eventChipTone(event)
    return tone === "attended" ? 0 : tone === "booked" ? 1 : tone === "enquired" ? 2 : tone === "interested" ? 3 : 4
  }
  return [...events].sort((a, b) => rank(a) - rank(b) || b.race_id.localeCompare(a.race_id))
}
