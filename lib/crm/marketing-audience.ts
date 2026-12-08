import { accountKindLabels, type AccountKind } from "@/lib/crm/account-kinds"
import { raceMatchesFilter, raceSeriesKey } from "@/lib/crm/race-series"

export {
  isBookedDealStage,
  isBookingFormDealStage,
  isLiveSalesEnquiry,
  isNotInterestedDeal,
} from "@/lib/crm/account-facts"

export const MARKETING_RELATIONSHIPS = [
  "booked",
  "attended",
  "attended_or_booked",
  "booking_form",
  "enquired",
] as const

export type MarketingRelationship = (typeof MARKETING_RELATIONSHIPS)[number]

export const MARKETING_RELATIONSHIP_LABELS: Record<MarketingRelationship, string> = {
  booked: "Booked",
  attended: "Attended (checked in)",
  attended_or_booked: "Booked or attended",
  booking_form: "Booking form out, not signed",
  enquired: "Enquired or interested, did not book",
}

/**
 * Who belongs in a group. Only these fields decide membership.
 * Whether someone can actually be emailed is a separate check (see `sendBlockReason`).
 */
export type MarketingAudienceFilter = {
  raceIds?: string[]
  seriesKeys?: string[]
  relationship?: MarketingRelationship | null
  /** "Direct clients only": the account must be tagged Direct client. */
  excludeTrade?: boolean
  accountKinds?: AccountKind[]
  sources?: string[]
  lifecycle?: "lead" | "client" | null
  spendMin?: number | null
  spendMax?: number | null
}

/** Keys older saved groups carry that no longer affect membership. */
const LEGACY_FILTER_KEYS = [
  "hasEmail",
  "primaryOnly",
  "excludeUnsubscribed",
  "excludeOptOut",
  "excludeActiveSequence",
  "excludeLiveSales",
] as const

export const DEFAULT_AUDIENCE_FILTER: MarketingAudienceFilter = {
  excludeTrade: true,
}

export function sanitizeAudienceFilter(filter: Record<string, unknown> | MarketingAudienceFilter | null | undefined) {
  const out: Record<string, unknown> = { ...(filter ?? {}) }
  for (const key of LEGACY_FILTER_KEYS) delete out[key]
  const relationship = out.relationship as string | undefined
  if (relationship && !(MARKETING_RELATIONSHIPS as readonly string[]).includes(relationship)) {
    out.relationship = "enquired"
  }
  return out as MarketingAudienceFilter
}

export type AudienceEventFact = {
  raceId: string
  booked: boolean
  attended: boolean
  bookingForm: boolean
  enquired: boolean
  openEnquiry: boolean
  notInterestedOnly: boolean
  interested: boolean
  refs: string[]
}

export type MembershipReason =
  | { kind: "booked" | "attended" | "booking_form" | "enquired" | "interested"; raceId: string; refs: string[] }
  | { kind: "added" }
  | { kind: "snapshot" }

export type MarketingAudienceMember = {
  contactId: string
  accountId: string
  email: string | null
  name: string
  accountName: string
  isPrimary: boolean
  accountKinds: AccountKind[]
  source: string | null
  lifecycle: string | null
  /** USD lifetime value, same figure as the Accounts page. */
  spend: number
  marketingOptIn: boolean | null
  unsubscribedAt: string | null
  suppressed: boolean
  activeSequence: boolean
  events: AudienceEventFact[]
  /** How they landed on a resolved audience list (UI only). */
  membershipSource?: "matched" | "added" | "snapshot"
  reason?: MembershipReason
}

export type LeftOutMember = { member: MarketingAudienceMember; reason: string }

export type AudienceOverrideKind = "include" | "exclude"

export type AudienceOverrideRow = {
  contactId: string
  kind: AudienceOverrideKind
}

export type AudienceMembershipOverrides = {
  includeContactIds?: string[]
  excludeContactIds?: string[]
}

function matchingEvents(member: MarketingAudienceMember, filter: MarketingAudienceFilter): AudienceEventFact[] {
  return member.events.filter((event) => raceMatchesFilter(event.raceId, filter))
}

function pick(
  events: AudienceEventFact[],
  test: (event: AudienceEventFact) => boolean,
  kind: Exclude<MembershipReason, { kind: "added" } | { kind: "snapshot" }>["kind"],
): MembershipReason | null {
  const event = events.find(test)
  return event ? { kind, raceId: event.raceId, refs: event.refs } : null
}

export type AudienceEvaluation =
  | { match: true; reason: MembershipReason }
  /** `reason` is set when they touched the chosen events but a rule kept them out. */
  | { match: false; reason: string | null }

export function evaluateAudienceMember(
  member: MarketingAudienceMember,
  filter: MarketingAudienceFilter,
): AudienceEvaluation {
  const events = matchingEvents(member, filter)
  if (events.length === 0) return { match: false, reason: null }

  const relationship = filter.relationship ?? "enquired"
  let reason: MembershipReason | null = null
  switch (relationship) {
    case "booked":
      reason = pick(events, (event) => event.booked, "booked")
      break
    case "attended":
      reason = pick(events, (event) => event.attended, "attended")
      break
    case "attended_or_booked":
      reason =
        pick(events, (event) => event.attended, "attended") ?? pick(events, (event) => event.booked, "booked")
      break
    case "booking_form":
      if (events.some((event) => event.booked)) return { match: false, reason: "Already booked" }
      reason = pick(events, (event) => event.bookingForm, "booking_form")
      break
    case "enquired": {
      if (events.some((event) => event.booked || event.attended)) {
        return { match: false, reason: "Already booked" }
      }
      if (events.some((event) => event.openEnquiry)) {
        return { match: false, reason: "Open enquiry with sales" }
      }
      reason =
        pick(events, (event) => event.enquired && !event.notInterestedOnly, "enquired") ??
        pick(events, (event) => event.interested, "interested")
      if (!reason && events.some((event) => event.enquired)) {
        return { match: false, reason: "Told sales they are not interested" }
      }
      break
    }
  }
  if (!reason) return { match: false, reason: null }

  if (filter.excludeTrade) {
    if (member.accountKinds.length === 0) return { match: false, reason: "Account has no type set" }
    if (!member.accountKinds.includes("direct_client")) {
      return { match: false, reason: `Not a direct client (${accountKindLabels(member.accountKinds)})` }
    }
  }
  if (filter.accountKinds && filter.accountKinds.length > 0) {
    if (!filter.accountKinds.some((kind) => member.accountKinds.includes(kind))) {
      return { match: false, reason: "Account type not in this group" }
    }
  }
  if (filter.sources && filter.sources.length > 0 && !filter.sources.includes(member.source ?? "")) {
    return { match: false, reason: "Source not in this group" }
  }
  if (filter.lifecycle && member.lifecycle !== filter.lifecycle) {
    return { match: false, reason: filter.lifecycle === "client" ? "Not a client" : "Not a lead" }
  }
  if (filter.spendMin != null && member.spend < filter.spendMin) return { match: false, reason: "Spend below this band" }
  if (filter.spendMax != null && member.spend > filter.spendMax) return { match: false, reason: "Spend above this band" }
  return { match: true, reason }
}

export function memberMatchesAudience(member: MarketingAudienceMember, filter: MarketingAudienceFilter): boolean {
  return evaluateAudienceMember(member, filter).match
}

function emailKey(member: MarketingAudienceMember): string {
  const email = member.email?.trim().toLowerCase() ?? ""
  return email || `id:${member.contactId}`
}

export function dedupeMembersByEmail(members: MarketingAudienceMember[]): MarketingAudienceMember[] {
  const seen = new Set<string>()
  const out: MarketingAudienceMember[] = []
  for (const member of members) {
    const key = emailKey(member)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(member)
  }
  return out
}

export function filterAudienceMembers(
  members: MarketingAudienceMember[],
  filter: MarketingAudienceFilter,
): MarketingAudienceMember[] {
  const out: MarketingAudienceMember[] = []
  for (const member of members) {
    const result = evaluateAudienceMember(member, filter)
    if (result.match) out.push({ ...member, membershipSource: "matched", reason: result.reason })
  }
  return dedupeMembersByEmail(out)
}

export type ResolvedAudience = {
  members: MarketingAudienceMember[]
  leftOut: LeftOutMember[]
}

/** Live membership: filter matches + people added by hand − people removed by hand. */
export function resolveAudience(
  universe: MarketingAudienceMember[],
  filter: MarketingAudienceFilter,
  overrides: AudienceMembershipOverrides = {},
): ResolvedAudience {
  const exclude = new Set((overrides.excludeContactIds ?? []).map(String))
  const include = new Set((overrides.includeContactIds ?? []).map(String))
  const members = new Map<string, MarketingAudienceMember>()
  const leftOut = new Map<string, LeftOutMember>()

  for (const member of universe) {
    const result = evaluateAudienceMember(member, filter)
    if (result.match) {
      if (exclude.has(member.contactId)) {
        leftOut.set(member.contactId, { member, reason: "Removed by hand" })
        continue
      }
      members.set(member.contactId, { ...member, membershipSource: "matched", reason: result.reason })
    } else if (result.reason && !include.has(member.contactId)) {
      leftOut.set(member.contactId, { member, reason: result.reason })
    }
  }
  const byId = new Map(universe.map((row) => [row.contactId, row]))
  for (const contactId of include) {
    if (exclude.has(contactId) || members.has(contactId)) continue
    const member = byId.get(contactId)
    if (!member) continue
    members.set(contactId, { ...member, membershipSource: "added", reason: { kind: "added" } })
  }

  const deduped = dedupeMembersByEmail([...members.values()])
  const kept = new Set(deduped.map((row) => row.contactId))
  const inGroupEmails = new Set(deduped.map(emailKey))
  return {
    members: deduped,
    leftOut: [...leftOut.values()].filter(
      (row) => !kept.has(row.member.contactId) && !inGroupEmails.has(emailKey(row.member)),
    ),
  }
}

export function applyAudienceMembershipOverrides(
  universe: MarketingAudienceMember[],
  filter: MarketingAudienceFilter,
  overrides: AudienceMembershipOverrides = {},
): MarketingAudienceMember[] {
  return resolveAudience(universe, filter, overrides).members
}

/** Pure membership for UI / tests (no DB). */
export function resolveAudienceLocal(
  universe: MarketingAudienceMember[],
  filter: MarketingAudienceFilter,
  options?: {
    frozen?: boolean
    snapshotContactIds?: string[]
    overrides?: AudienceOverrideRow[]
  },
): ResolvedAudience {
  if (options?.frozen) {
    const ids = new Set((options.snapshotContactIds ?? []).map(String))
    return {
      members: universe
        .filter((row) => ids.has(row.contactId))
        .map((row) => ({ ...row, membershipSource: "snapshot" as const, reason: { kind: "snapshot" as const } })),
      leftOut: [],
    }
  }
  return resolveAudience(universe, filter, {
    includeContactIds: (options?.overrides ?? []).filter((row) => row.kind === "include").map((row) => row.contactId),
    excludeContactIds: (options?.overrides ?? []).filter((row) => row.kind === "exclude").map((row) => row.contactId),
  })
}

export function resolveAudienceMembersLocal(
  universe: MarketingAudienceMember[],
  filter: MarketingAudienceFilter,
  options?: Parameters<typeof resolveAudienceLocal>[2],
): MarketingAudienceMember[] {
  return resolveAudienceLocal(universe, filter, options).members
}

/** Why a group member will not get the email, or null if they will. */
export function sendBlockReason(member: MarketingAudienceMember): string | null {
  const email = member.email?.trim().toLowerCase() ?? ""
  if (!email.includes("@")) return "No email"
  if (member.unsubscribedAt) return "Unsubscribed"
  if (member.suppressed) return "On the do-not-email list"
  if (member.marketingOptIn === false) return "Opted out of marketing"
  if (member.activeSequence) return "In an active outreach sequence"
  return null
}

export function isCurrentlySendable(member: MarketingAudienceMember): boolean {
  return sendBlockReason(member) === null
}

export function summarizeSendability(members: MarketingAudienceMember[]): {
  willReceive: number
  wontReceive: number
  reasons: Array<{ reason: string; count: number }>
} {
  const counts = new Map<string, number>()
  let willReceive = 0
  for (const member of members) {
    const reason = sendBlockReason(member)
    if (!reason) {
      willReceive += 1
      continue
    }
    counts.set(reason, (counts.get(reason) ?? 0) + 1)
  }
  return {
    willReceive,
    wontReceive: members.length - willReceive,
    reasons: [...counts.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
  }
}

export function firstNameFrom(fullName: string | null | undefined): string {
  const trimmed = (fullName ?? "").trim()
  if (!trimmed) return "there"
  return trimmed.split(/\s+/)[0] ?? "there"
}

export function seriesKeysFromRaceIds(raceIds: string[]): string[] {
  return [...new Set(raceIds.map((id) => raceSeriesKey(id)).filter(Boolean))]
}

export type AbVariant = "A" | "B"

export function stripAbVariantSuffix(name: string): string {
  return name.replace(/\s*\(([AB])\)\s*$/i, "").trim()
}

export function abSplitNames(name: string): { a: string; b: string } {
  const base = stripAbVariantSuffix(name) || name.trim() || "Group"
  return { a: `${base} (A)`, b: `${base} (B)` }
}

/** Avoid clashing with an earlier A/B copy of the same live group. */
export function uniqueAbSplitNames(name: string, takenNames: string[], stamp = "copy"): { a: string; b: string } {
  const taken = new Set(takenNames.map((row) => row.trim().toLowerCase()).filter(Boolean))
  const first = abSplitNames(name)
  if (!taken.has(first.a.toLowerCase()) && !taken.has(first.b.toLowerCase())) return first
  const base = stripAbVariantSuffix(name) || name.trim() || "Group"
  for (let n = 0; n < 50; n += 1) {
    const suffix = n === 0 ? stamp : `${stamp} ${n + 1}`
    const a = `${base} (A) · ${suffix}`
    const b = `${base} (B) · ${suffix}`
    if (!taken.has(a.toLowerCase()) && !taken.has(b.toLowerCase())) return { a, b }
  }
  return { a: `${base} (A) · ${stamp} ${Date.now()}`, b: `${base} (B) · ${stamp} ${Date.now()}` }
}

/**
 * Shuffle then give A the first ceil(n/2) people so sizes differ by at most one.
 * Pass `random` in tests for a stable shuffle.
 */
export function partitionAudienceForAbTest<T extends { contactId: string; email?: string | null }>(
  members: T[],
  random: () => number = Math.random,
): { a: T[]; b: T[] } {
  const shuffled = [...members]
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1))
    const current = shuffled[i]!
    shuffled[i] = shuffled[j]!
    shuffled[j] = current
  }
  const mid = Math.ceil(shuffled.length / 2)
  return { a: shuffled.slice(0, mid), b: shuffled.slice(mid) }
}

export function orderPairedAudiences<T extends { id: string; abPairId?: string | null; abVariant?: AbVariant | null }>(
  rows: T[],
): T[] {
  const used = new Set<string>()
  const out: T[] = []
  for (const row of rows) {
    if (used.has(row.id)) continue
    if (!row.abPairId) {
      used.add(row.id)
      out.push(row)
      continue
    }
    const pair = rows.filter((item) => item.abPairId === row.abPairId)
    const a = pair.find((item) => item.abVariant === "A")
    const b = pair.find((item) => item.abVariant === "B")
    for (const item of [a, b, ...pair.filter((item) => item !== a && item !== b)]) {
      if (!item || used.has(item.id)) continue
      used.add(item.id)
      out.push(item)
    }
  }
  return out
}
