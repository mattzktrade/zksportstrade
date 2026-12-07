import { DEAL_SOLD_STAGES } from "@/lib/crm/deal-types"
import { primaryAccountType, type AccountKind } from "@/lib/crm/account-kinds"
import { raceMatchesFilter, raceSeriesKey } from "@/lib/crm/race-series"

export const MARKETING_BOOKING_FORM_STAGES = new Set([
  "awaiting_booking_form_send",
  "booking_form_sent",
  "awaiting_client_signature",
  "awaiting_zk_signature",
  "form_expired",
])

export const MARKETING_LIVE_ENQUIRY_STAGES = new Set([
  "contacted",
  "responded",
  "sourcing_required",
  "sourcing_complete",
  "price_sent",
  "follow_up",
])

export const MARKETING_RELATIONSHIPS = [
  "enquired",
  "booking_form",
  "booked",
  "attended",
  "attended_or_booked",
] as const

export type MarketingRelationship = (typeof MARKETING_RELATIONSHIPS)[number]

export type MarketingAudienceFilter = {
  raceIds?: string[]
  seriesKeys?: string[]
  relationship?: MarketingRelationship | null
  accountKinds?: AccountKind[]
  excludeTrade?: boolean
  sources?: string[]
  lifecycle?: "lead" | "client" | null
  spendMin?: number | null
  spendMax?: number | null
  hasEmail?: boolean
  primaryOnly?: boolean
  excludeUnsubscribed?: boolean
  excludeOptOut?: boolean
  excludeActiveSequence?: boolean
  excludeLiveSales?: boolean
}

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
  spend: number
  marketingOptIn: boolean | null
  unsubscribedAt: string | null
  suppressed: boolean
  activeSequence: boolean
  raceIds: string[]
  bookedRaceIds: string[]
  attendedRaceIds: string[]
  bookingFormRaceIds: string[]
  liveSalesRaceIds: string[]
  notInterestedRaceIds: string[]
  /** How they landed on a resolved audience list (UI only). */
  membershipSource?: "matched" | "added" | "snapshot"
}

export type AudienceOverrideKind = "include" | "exclude"

export type AudienceOverrideRow = {
  contactId: string
  kind: AudienceOverrideKind
}

export type AudienceMembershipOverrides = {
  includeContactIds?: string[]
  excludeContactIds?: string[]
}

export const DEFAULT_SENDABLE_FILTER: MarketingAudienceFilter = {
  hasEmail: true,
  primaryOnly: true,
  excludeUnsubscribed: true,
  excludeOptOut: true,
  excludeActiveSequence: true,
  excludeLiveSales: true,
  excludeTrade: true,
}

export function isBookedDealStage(stage: string | null | undefined): boolean {
  return (DEAL_SOLD_STAGES as readonly string[]).includes(stage ?? "")
}

export function isBookingFormDealStage(stage: string | null | undefined): boolean {
  return MARKETING_BOOKING_FORM_STAGES.has(stage ?? "")
}

export function isLiveSalesEnquiry(input: {
  stage: string | null | undefined
  enquiryStage: string | null | undefined
}): boolean {
  if (isBookingFormDealStage(input.stage)) return true
  return MARKETING_LIVE_ENQUIRY_STAGES.has(input.enquiryStage ?? "")
}

export function isNotInterestedDeal(input: {
  stage: string | null | undefined
  enquiryStage: string | null | undefined
}): boolean {
  if (isBookedDealStage(input.stage)) return false
  if (input.enquiryStage === "not_interested") return true
  return input.stage === "closed_lost" || input.stage === "cancelled"
}

function hasMatchingRace(raceIds: string[], filter: MarketingAudienceFilter): boolean {
  if ((filter.raceIds?.length ?? 0) === 0 && (filter.seriesKeys?.length ?? 0) === 0) {
    return raceIds.length > 0
  }
  return raceIds.some((id) => raceMatchesFilter(id, filter))
}

function matchingRaces(raceIds: string[], filter: MarketingAudienceFilter): string[] {
  return raceIds.filter((id) => raceMatchesFilter(id, filter))
}

export function memberMatchesAudience(
  member: MarketingAudienceMember,
  filter: MarketingAudienceFilter,
): boolean {
  if (filter.primaryOnly !== false && !member.isPrimary) return false
  const email = member.email?.trim().toLowerCase() ?? ""
  if (filter.hasEmail !== false && (!email || !email.includes("@"))) return false
  if (filter.excludeUnsubscribed !== false && (member.unsubscribedAt || member.suppressed)) return false
  if (filter.excludeOptOut !== false && member.marketingOptIn === false) return false
  if (filter.excludeActiveSequence !== false && member.activeSequence) return false
  if (filter.excludeTrade && primaryAccountType(member.accountKinds) !== "direct_client") return false
  if (filter.accountKinds && filter.accountKinds.length > 0) {
    if (!filter.accountKinds.some((kind) => member.accountKinds.includes(kind))) return false
  }
  if (filter.sources && filter.sources.length > 0) {
    if (!filter.sources.includes(member.source ?? "")) return false
  }
  if (filter.lifecycle && member.lifecycle !== filter.lifecycle) return false
  if (filter.spendMin != null && member.spend < filter.spendMin) return false
  if (filter.spendMax != null && member.spend > filter.spendMax) return false

  const relationship = filter.relationship ?? "enquired"
  const booked = matchingRaces(member.bookedRaceIds, filter)
  const attended = matchingRaces(member.attendedRaceIds, filter)
  const bookingForm = matchingRaces(member.bookingFormRaceIds, filter)
  const live = matchingRaces(member.liveSalesRaceIds, filter)
  const notInterested = matchingRaces(member.notInterestedRaceIds, filter)
  const interested = matchingRaces(member.raceIds, filter)

  if (filter.excludeLiveSales !== false && live.length > 0 && relationship !== "booking_form") {
    return false
  }

  switch (relationship) {
    case "booked":
      return booked.length > 0
    case "attended":
      return attended.length > 0
    case "attended_or_booked":
      return attended.length > 0 || booked.length > 0
    case "booking_form":
      return bookingForm.length > 0
    case "enquired":
      if (booked.length > 0 || attended.length > 0) return false
      if (notInterested.length > 0 && interested.every((id) => notInterested.includes(id))) return false
      return interested.length > 0 || hasMatchingRace(member.raceIds, filter)
    default:
      return false
  }
}

export function dedupeMembersByEmail(members: MarketingAudienceMember[]): MarketingAudienceMember[] {
  const seen = new Set<string>()
  const out: MarketingAudienceMember[] = []
  for (const member of members) {
    const email = member.email?.trim().toLowerCase() ?? ""
    const key = email || `id:${member.contactId}`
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
  return dedupeMembersByEmail(members.filter((member) => memberMatchesAudience(member, filter)))
}

/**
 * Live audience membership: filter matches ∪ includes − excludes.
 * Callers still apply isCurrentlySendable when building a send queue.
 */
export function applyAudienceMembershipOverrides(
  universe: MarketingAudienceMember[],
  filter: MarketingAudienceFilter,
  overrides: AudienceMembershipOverrides = {},
): MarketingAudienceMember[] {
  const exclude = new Set((overrides.excludeContactIds ?? []).map(String))
  const include = new Set((overrides.includeContactIds ?? []).map(String))
  const matched = filterAudienceMembers(universe, filter)
  const byId = new Map(universe.map((row) => [row.contactId, row]))
  const out = new Map<string, MarketingAudienceMember>()

  for (const member of matched) {
    if (exclude.has(member.contactId)) continue
    out.set(member.contactId, { ...member, membershipSource: "matched" })
  }
  for (const contactId of include) {
    if (exclude.has(contactId) || out.has(contactId)) continue
    const member = byId.get(contactId)
    if (!member) continue
    out.set(contactId, { ...member, membershipSource: "added" })
  }

  return dedupeMembersByEmail([...out.values()])
}

/** Pure membership for UI / tests (no DB). */
export function resolveAudienceMembersLocal(
  universe: MarketingAudienceMember[],
  filter: MarketingAudienceFilter,
  options?: {
    frozen?: boolean
    snapshotContactIds?: string[]
    overrides?: AudienceOverrideRow[]
  },
): MarketingAudienceMember[] {
  if (options?.frozen) {
    const ids = new Set((options.snapshotContactIds ?? []).map(String))
    return universe
      .filter((row) => ids.has(row.contactId))
      .map((row) => ({ ...row, membershipSource: "snapshot" as const }))
  }
  return applyAudienceMembershipOverrides(universe, filter, {
    includeContactIds: (options?.overrides ?? []).filter((row) => row.kind === "include").map((row) => row.contactId),
    excludeContactIds: (options?.overrides ?? []).filter((row) => row.kind === "exclude").map((row) => row.contactId),
  })
}

export function isCurrentlySendable(member: MarketingAudienceMember): boolean {
  const email = member.email?.trim().toLowerCase() ?? ""
  if (!email.includes("@")) return false
  if (member.unsubscribedAt || member.suppressed) return false
  if (member.marketingOptIn === false) return false
  if (member.activeSequence) return false
  return true
}

export function firstNameFrom(fullName: string | null | undefined): string {
  const trimmed = (fullName ?? "").trim()
  if (!trimmed) return "there"
  return trimmed.split(/\s+/)[0] ?? "there"
}

export function seriesKeysFromRaceIds(raceIds: string[]): string[] {
  return [...new Set(raceIds.map((id) => raceSeriesKey(id)).filter(Boolean))]
}
