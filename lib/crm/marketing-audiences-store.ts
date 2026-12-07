import { createAdminClient } from "@/lib/supabase/admin"
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows"
import { parseAccountKinds, type AccountKind } from "@/lib/crm/account-kinds"
import { DEAL_SOLD_STAGES } from "@/lib/crm/deal-types"
import {
  applyAudienceMembershipOverrides,
  filterAudienceMembers,
  isBookedDealStage,
  isBookingFormDealStage,
  isLiveSalesEnquiry,
  isNotInterestedDeal,
  type AudienceOverrideKind,
  type AudienceOverrideRow,
  type MarketingAudienceFilter,
  type MarketingAudienceMember,
} from "@/lib/crm/marketing-audience"
import { normalizeMarketingEmail } from "@/lib/crm/marketing-unsubscribe"

type Admin = NonNullable<ReturnType<typeof createAdminClient>>

function chunks<T>(values: T[], size = 80): T[][] {
  const out: T[][] = []
  for (let i = 0; i < values.length; i += size) out.push(values.slice(i, i + size))
  return out
}

function addRace(map: Map<string, Set<string>>, accountId: string, raceId: string | null | undefined) {
  const race = raceId?.trim()
  if (!accountId || !race) return
  const set = map.get(accountId) ?? new Set<string>()
  set.add(race)
  map.set(accountId, set)
}

export async function loadAudienceUniverse(): Promise<MarketingAudienceMember[]> {
  const admin = createAdminClient()
  if (!admin) return []
  return loadAudienceUniverseWith(admin)
}

async function loadAudienceUniverseWith(admin: Admin): Promise<MarketingAudienceMember[]> {
  const [accountsRes, contactsRes, dealsRes, interestsRes, lineRes, ticketsRes, sequenceRes, suppressRes] =
    await Promise.all([
      fetchAllRows<{
        id: string
        name: string
        account_types: unknown
        source: string | null
        lifecycle: string | null
      }>((from, to) =>
        admin
          .from("crm_accounts")
          .select("id, name, account_types, source, lifecycle")
          .eq("active", true)
          .order("id")
          .range(from, to),
      ),
      fetchAllRows<{
        id: string
        account_id: string
        full_name: string
        email: string | null
        is_primary: boolean
        marketing_opt_in: boolean | null
        unsubscribed_at: string | null
      }>((from, to) =>
        admin
          .from("crm_contacts")
          .select("id, account_id, full_name, email, is_primary, marketing_opt_in, unsubscribed_at")
          .eq("active", true)
          .order("id")
          .range(from, to),
      ),
      fetchAllRows<{
        id: string
        account_id: string | null
        race_id: string | null
        stage: string
        enquiry_stage: string | null
        total_amount: number | null
        order_id: string | null
      }>((from, to) =>
        admin
          .from("deals")
          .select("id, account_id, race_id, stage, enquiry_stage, total_amount, order_id")
          .not("account_id", "is", null)
          .order("id")
          .range(from, to),
      ),
      fetchAllRows<{ account_id: string; race_id: string }>((from, to) =>
        admin.from("crm_account_event_interests").select("account_id, race_id").order("account_id").range(from, to),
      ),
      fetchAllRows<{ deal_id: string; packages: { race_id: string | null } | { race_id: string | null }[] | null }>(
        (from, to) =>
          admin
            .from("deal_line_items")
            .select("deal_id, packages ( race_id )")
            .order("deal_id")
            .range(from, to),
      ),
      fetchAllRows<{ race_id: string | null; deal_id: string | null; status: string | null; arrived_at: string | null }>(
        (from, to) =>
          admin
            .from("tickets")
            .select("race_id, deal_id, status, arrived_at")
            .order("id")
            .range(from, to),
      ),
      fetchAllRows<{ deal_id: string; status: string }>((from, to) =>
        admin
          .from("marketing_outreach_enrollments")
          .select("deal_id, status")
          .eq("status", "active")
          .order("deal_id")
          .range(from, to),
      ),
      fetchAllRows<{ email: string }>((from, to) =>
        admin.from("marketing_suppressions").select("email").order("email").range(from, to),
      ),
    ])

  const suppressed = new Set(
    (suppressRes.data ?? []).map((row) => normalizeMarketingEmail(row.email)).filter(Boolean),
  )
  const accounts = new Map((accountsRes.data ?? []).map((row) => [row.id, row]))
  const dealById = new Map((dealsRes.data ?? []).map((row) => [row.id, row]))
  const activeSequenceAccounts = new Set<string>()
  for (const row of sequenceRes.data ?? []) {
    const deal = dealById.get(row.deal_id)
    if (deal?.account_id) activeSequenceAccounts.add(deal.account_id)
  }

  const raceIds = new Map<string, Set<string>>()
  const booked = new Map<string, Set<string>>()
  const attended = new Map<string, Set<string>>()
  const bookingForm = new Map<string, Set<string>>()
  const liveSales = new Map<string, Set<string>>()
  const notInterested = new Map<string, Set<string>>()
  const spend = new Map<string, number>()

  for (const interest of interestsRes.data ?? []) addRace(raceIds, interest.account_id, interest.race_id)

  for (const line of lineRes.data ?? []) {
    const deal = dealById.get(line.deal_id)
    const pkg = Array.isArray(line.packages) ? line.packages[0] : line.packages
    if (deal?.account_id) addRace(raceIds, deal.account_id, pkg?.race_id)
  }

  for (const deal of dealsRes.data ?? []) {
    if (!deal.account_id) continue
    addRace(raceIds, deal.account_id, deal.race_id)
    if (isBookedDealStage(deal.stage)) {
      addRace(booked, deal.account_id, deal.race_id)
      const amount = Number(deal.total_amount)
      if (Number.isFinite(amount) && (DEAL_SOLD_STAGES as readonly string[]).includes(deal.stage)) {
        spend.set(deal.account_id, (spend.get(deal.account_id) ?? 0) + amount)
      }
    }
    if (isBookingFormDealStage(deal.stage)) addRace(bookingForm, deal.account_id, deal.race_id)
    if (isLiveSalesEnquiry({ stage: deal.stage, enquiryStage: deal.enquiry_stage })) {
      addRace(liveSales, deal.account_id, deal.race_id)
    }
    if (isNotInterestedDeal({ stage: deal.stage, enquiryStage: deal.enquiry_stage })) {
      addRace(notInterested, deal.account_id, deal.race_id)
    }
  }

  for (const ticket of ticketsRes.data ?? []) {
    const attendedTicket = ticket.status === "arrived" || Boolean(ticket.arrived_at)
    if (!attendedTicket) continue
    const deal = ticket.deal_id ? dealById.get(ticket.deal_id) : null
    if (deal?.account_id) addRace(attended, deal.account_id, ticket.race_id || deal.race_id)
  }

  const members: MarketingAudienceMember[] = []
  for (const contact of contactsRes.data ?? []) {
    const account = accounts.get(contact.account_id)
    if (!account) continue
    members.push({
      contactId: contact.id,
      accountId: contact.account_id,
      email: contact.email,
      name: contact.full_name,
      accountName: account.name,
      isPrimary: Boolean(contact.is_primary),
      accountKinds: parseAccountKinds(account.account_types) as AccountKind[],
      source: account.source,
      lifecycle: account.lifecycle,
      spend: spend.get(contact.account_id) ?? 0,
      marketingOptIn: contact.marketing_opt_in,
      unsubscribedAt: contact.unsubscribed_at,
      suppressed: suppressed.has(normalizeMarketingEmail(contact.email)),
      activeSequence: activeSequenceAccounts.has(contact.account_id),
      raceIds: [...(raceIds.get(contact.account_id) ?? [])],
      bookedRaceIds: [...(booked.get(contact.account_id) ?? [])],
      attendedRaceIds: [...(attended.get(contact.account_id) ?? [])],
      bookingFormRaceIds: [...(bookingForm.get(contact.account_id) ?? [])],
      liveSalesRaceIds: [...(liveSales.get(contact.account_id) ?? [])],
      notInterestedRaceIds: [...(notInterested.get(contact.account_id) ?? [])],
    })
  }
  return members
}

export type { AudienceOverrideRow }

export async function listAudienceOverrides(audienceId: string): Promise<AudienceOverrideRow[]> {
  const admin = createAdminClient()
  if (!admin) return []
  const { data } = await admin
    .from("marketing_audience_overrides")
    .select("contact_id, kind")
    .eq("audience_id", audienceId)
  return (data ?? []).map((row) => ({
    contactId: String(row.contact_id),
    kind: row.kind as AudienceOverrideKind,
  }))
}

export async function listAudienceOverridesByAudience(): Promise<Record<string, AudienceOverrideRow[]>> {
  const admin = createAdminClient()
  if (!admin) return {}
  const { data, error } = await admin.from("marketing_audience_overrides").select("audience_id, contact_id, kind")
  if (error) {
    // Table may not exist until the migration is applied.
    console.warn("[marketing] audience overrides unavailable:", error.message)
    return {}
  }
  const out: Record<string, AudienceOverrideRow[]> = {}
  for (const row of data ?? []) {
    const audienceId = String(row.audience_id)
    const list = out[audienceId] ?? []
    list.push({ contactId: String(row.contact_id), kind: row.kind as AudienceOverrideKind })
    out[audienceId] = list
  }
  return out
}

export async function listAudienceSnapshotIdsByAudience(): Promise<Record<string, string[]>> {
  const admin = createAdminClient()
  if (!admin) return {}
  const { data } = await admin.from("marketing_audience_members").select("audience_id, contact_id")
  const out: Record<string, string[]> = {}
  for (const row of data ?? []) {
    const audienceId = String(row.audience_id)
    const list = out[audienceId] ?? []
    list.push(String(row.contact_id))
    out[audienceId] = list
  }
  return out
}

export async function resolveAudienceMembers(
  filter: MarketingAudienceFilter,
  options?: { audienceId?: string | null; frozen?: boolean } | null,
): Promise<MarketingAudienceMember[]> {
  const admin = createAdminClient()
  if (!admin) return []
  const audienceId = options?.audienceId ?? null
  const frozen = Boolean(options?.frozen)
  const universe = await loadAudienceUniverseWith(admin)

  if (frozen && audienceId) {
    const { data } = await admin
      .from("marketing_audience_members")
      .select("contact_id")
      .eq("audience_id", audienceId)
    const ids = new Set((data ?? []).map((row) => String(row.contact_id)))
    return universe
      .filter((row) => ids.has(row.contactId))
      .map((row) => ({ ...row, membershipSource: "snapshot" as const }))
  }

  if (audienceId) {
    const overrides = await listAudienceOverrides(audienceId)
    return applyAudienceMembershipOverrides(universe, filter, {
      includeContactIds: overrides.filter((row) => row.kind === "include").map((row) => row.contactId),
      excludeContactIds: overrides.filter((row) => row.kind === "exclude").map((row) => row.contactId),
    })
  }

  return filterAudienceMembers(universe, filter).map((row) => ({ ...row, membershipSource: "matched" as const }))
}

export type MarketingAudienceRow = {
  id: string
  name: string
  slug: string | null
  description: string | null
  filter: MarketingAudienceFilter
  frozen: boolean
  createdAt: string
  memberCount?: number
}

export async function listMarketingAudiences(): Promise<MarketingAudienceRow[]> {
  const admin = createAdminClient()
  if (!admin) return []
  const { data } = await admin
    .from("marketing_audiences")
    .select("id, name, slug, description, filter, frozen, created_at")
    .order("updated_at", { ascending: false })
  return (data ?? []).map((row) => ({
    id: String(row.id),
    name: String(row.name),
    slug: row.slug ?? null,
    description: row.description ?? null,
    filter: (row.filter ?? {}) as MarketingAudienceFilter,
    frozen: Boolean(row.frozen),
    createdAt: String(row.created_at),
  }))
}

export async function getMarketingAudience(id: string): Promise<MarketingAudienceRow | null> {
  const admin = createAdminClient()
  if (!admin) return null
  const { data } = await admin
    .from("marketing_audiences")
    .select("id, name, slug, description, filter, frozen, created_at")
    .eq("id", id)
    .maybeSingle()
  if (!data) return null
  return {
    id: String(data.id),
    name: String(data.name),
    slug: data.slug ?? null,
    description: data.description ?? null,
    filter: (data.filter ?? {}) as MarketingAudienceFilter,
    frozen: Boolean(data.frozen),
    createdAt: String(data.created_at),
  }
}

export async function saveAudienceMembersSnapshot(admin: Admin, audienceId: string, members: MarketingAudienceMember[]) {
  await admin.from("marketing_audience_members").delete().eq("audience_id", audienceId)
  for (const slice of chunks(members, 200)) {
    if (slice.length === 0) continue
    await admin.from("marketing_audience_members").insert(
      slice.map((member) => ({
        audience_id: audienceId,
        contact_id: member.contactId,
        account_id: member.accountId,
        email: member.email,
      })),
    )
  }
}

export { chunks }
