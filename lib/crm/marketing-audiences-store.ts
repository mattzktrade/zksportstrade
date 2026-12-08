import { createAdminClient } from "@/lib/supabase/admin"
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows"
import { parseAccountKinds } from "@/lib/crm/account-kinds"
import { buildAccountFacts, loadAccountFactsInput, type AccountFacts } from "@/lib/crm/account-facts"
import {
  resolveAudience,
  sanitizeAudienceFilter,
  type AbVariant,
  type AudienceEventFact,
  type AudienceOverrideKind,
  type AudienceOverrideRow,
  type MarketingAudienceFilter,
  type MarketingAudienceMember,
  type ResolvedAudience,
} from "@/lib/crm/marketing-audience"
import { normalizeMarketingEmail } from "@/lib/crm/marketing-unsubscribe"

type Admin = NonNullable<ReturnType<typeof createAdminClient>>

function chunks<T>(values: T[], size = 80): T[][] {
  const out: T[][] = []
  for (let i = 0; i < values.length; i += size) out.push(values.slice(i, i + size))
  return out
}

export async function loadAudienceUniverse(): Promise<MarketingAudienceMember[]> {
  const admin = createAdminClient()
  if (!admin) throw new Error("Admin client is not configured.")
  return loadAudienceUniverseWith(admin)
}

function audienceEvents(facts: AccountFacts | undefined): AudienceEventFact[] {
  return [...(facts?.events.values() ?? [])].map((fact) => ({
    raceId: fact.raceId,
    booked: fact.booked,
    attended: fact.attended,
    bookingForm: fact.bookingForm,
    enquired: fact.enquired,
    openEnquiry: fact.openEnquiry,
    notInterestedOnly: fact.notInterestedOnly,
    interested: fact.interested,
    refs: fact.bookingRefs,
  }))
}

/** Every active contact on every active account, with the same booking facts the Accounts page uses. */
export async function loadAudienceUniverseWith(admin: Admin): Promise<MarketingAudienceMember[]> {
  const [accountsRes, contactsRes, sequenceRes, suppressRes] = await Promise.all([
    fetchAllRows<{
      id: string
      name: string
      account_types: unknown
      source: string | null
      lifecycle: string | null
      portal_profile_id: string | null
    }>((from, to) =>
      admin
        .from("crm_accounts")
        .select("id, name, account_types, source, lifecycle, portal_profile_id")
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
      deal_id: string
      account_id: string | null
      status: string
      deals: { account_id: string | null } | { account_id: string | null }[] | null
    }>(
      (from, to) =>
        admin
          .from("marketing_outreach_enrollments")
          .select("deal_id, account_id, status, deals ( account_id )")
          .eq("status", "active")
          .order("deal_id")
          .range(from, to),
    ),
    fetchAllRows<{ email: string }>((from, to) =>
      admin.from("marketing_suppressions").select("email").order("email").range(from, to),
    ),
  ])
  if (accountsRes.error) throw new Error(`Accounts could not be loaded: ${accountsRes.error.message}`)
  if (contactsRes.error) throw new Error(`Contacts could not be loaded: ${contactsRes.error.message}`)
  if (sequenceRes.error) throw new Error(`Outreach sequences could not be loaded: ${sequenceRes.error.message}`)
  if (suppressRes.error) throw new Error(`Do-not-email list could not be loaded: ${suppressRes.error.message}`)

  const factsInput = await loadAccountFactsInput(
    admin,
    accountsRes.data.map((row) => ({ id: row.id, portal_profile_id: row.portal_profile_id })),
    fetchAllRows,
  )
  const factsByAccount = buildAccountFacts(factsInput)

  const suppressed = new Set(suppressRes.data.map((row) => normalizeMarketingEmail(row.email)).filter(Boolean))
  const accounts = new Map(accountsRes.data.map((row) => [row.id, row]))
  const activeSequenceAccounts = new Set<string>()
  for (const row of sequenceRes.data) {
    const deal = Array.isArray(row.deals) ? row.deals[0] : row.deals
    if (row.account_id) activeSequenceAccounts.add(row.account_id)
    if (deal?.account_id) activeSequenceAccounts.add(deal.account_id)
  }

  const eventsByAccount = new Map<string, AudienceEventFact[]>()
  const members: MarketingAudienceMember[] = []
  for (const contact of contactsRes.data) {
    const account = accounts.get(contact.account_id)
    if (!account) continue
    let events = eventsByAccount.get(account.id)
    if (!events) {
      events = audienceEvents(factsByAccount.get(account.id))
      eventsByAccount.set(account.id, events)
    }
    members.push({
      contactId: contact.id,
      accountId: contact.account_id,
      email: contact.email,
      name: contact.full_name,
      accountName: account.name,
      isPrimary: Boolean(contact.is_primary),
      accountKinds: parseAccountKinds(account.account_types),
      source: account.source,
      lifecycle: account.lifecycle,
      spend: Math.round((factsByAccount.get(account.id)?.spendUsd ?? 0) * 100) / 100,
      marketingOptIn: contact.marketing_opt_in,
      unsubscribedAt: contact.unsubscribed_at,
      suppressed: suppressed.has(normalizeMarketingEmail(contact.email)),
      activeSequence: activeSequenceAccounts.has(contact.account_id),
      events,
    })
  }
  // Primary contacts first so de-duplication by email keeps the primary record.
  return members.sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.contactId.localeCompare(b.contactId))
}

export type { AudienceOverrideRow }

export async function listAudienceOverrides(audienceId: string): Promise<AudienceOverrideRow[]> {
  const admin = createAdminClient()
  if (!admin) return []
  const { data, error } = await fetchAllRows<{ contact_id: string; kind: string }>((from, to) =>
    admin
      .from("marketing_audience_overrides")
      .select("contact_id, kind")
      .eq("audience_id", audienceId)
      .order("contact_id")
      .range(from, to),
  )
  if (error) throw new Error(`Group overrides could not be loaded: ${error.message}`)
  return (data ?? []).map((row) => ({
    contactId: String(row.contact_id),
    kind: row.kind as AudienceOverrideKind,
  }))
}

export async function listAudienceOverridesByAudience(): Promise<Record<string, AudienceOverrideRow[]>> {
  const admin = createAdminClient()
  if (!admin) return {}
  const { data, error } = await fetchAllRows<{ audience_id: string; contact_id: string; kind: string }>((from, to) =>
    admin
      .from("marketing_audience_overrides")
      .select("audience_id, contact_id, kind")
      .order("audience_id")
      .order("contact_id")
      .range(from, to),
  )
  if (error) throw new Error(`Group overrides could not be loaded: ${error.message}`)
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
  const { data, error } = await fetchAllRows<{ audience_id: string; contact_id: string }>((from, to) =>
    admin
      .from("marketing_audience_members")
      .select("audience_id, contact_id")
      .order("audience_id")
      .order("contact_id")
      .range(from, to),
  )
  if (error) throw new Error(`Group snapshots could not be loaded: ${error.message}`)
  const out: Record<string, string[]> = {}
  for (const row of data ?? []) {
    const audienceId = String(row.audience_id)
    const list = out[audienceId] ?? []
    list.push(String(row.contact_id))
    out[audienceId] = list
  }
  return out
}

export async function resolveAudienceFull(
  filter: MarketingAudienceFilter,
  options?: { audienceId?: string | null; frozen?: boolean } | null,
): Promise<ResolvedAudience> {
  const admin = createAdminClient()
  if (!admin) throw new Error("Admin client is not configured.")
  const audienceId = options?.audienceId ?? null
  const frozen = Boolean(options?.frozen)
  const universe = await loadAudienceUniverseWith(admin)
  const clean = sanitizeAudienceFilter(filter)

  if (frozen && audienceId) {
    const { data, error } = await fetchAllRows<{ contact_id: string }>((from, to) =>
      admin
        .from("marketing_audience_members")
        .select("contact_id")
        .eq("audience_id", audienceId)
        .order("contact_id")
        .range(from, to),
    )
    if (error) throw new Error(`Snapshot could not be loaded: ${error.message}`)
    const ids = new Set((data ?? []).map((row) => String(row.contact_id)))
    return {
      members: universe
        .filter((row) => ids.has(row.contactId))
        .map((row) => ({ ...row, membershipSource: "snapshot" as const, reason: { kind: "snapshot" as const } })),
      leftOut: [],
    }
  }

  const overrides = audienceId ? await listAudienceOverrides(audienceId) : []
  return resolveAudience(universe, clean, {
    includeContactIds: overrides.filter((row) => row.kind === "include").map((row) => row.contactId),
    excludeContactIds: overrides.filter((row) => row.kind === "exclude").map((row) => row.contactId),
  })
}

/** Everyone in the group. Callers apply `isCurrentlySendable` when building a send queue. */
export async function resolveAudienceMembers(
  filter: MarketingAudienceFilter,
  options?: { audienceId?: string | null; frozen?: boolean } | null,
): Promise<MarketingAudienceMember[]> {
  return (await resolveAudienceFull(filter, options)).members
}

export type MarketingAudienceRow = {
  id: string
  name: string
  slug: string | null
  description: string | null
  filter: MarketingAudienceFilter
  frozen: boolean
  createdAt: string
  abPairId: string | null
  abVariant: AbVariant | null
  abSourceAudienceId: string | null
  memberCount?: number
}

const AUDIENCE_SELECT =
  "id, name, slug, description, filter, frozen, created_at, ab_pair_id, ab_variant, ab_source_audience_id"
const AUDIENCE_SELECT_LEGACY = "id, name, slug, description, filter, frozen, created_at"

function mapAudienceRow(row: {
  id: unknown
  name: unknown
  slug?: string | null
  description?: string | null
  filter?: unknown
  frozen?: boolean
  created_at?: unknown
  ab_pair_id?: string | null
  ab_variant?: string | null
  ab_source_audience_id?: string | null
}): MarketingAudienceRow {
  const variant = row.ab_variant === "A" || row.ab_variant === "B" ? row.ab_variant : null
  return {
    id: String(row.id),
    name: String(row.name),
    slug: row.slug ?? null,
    description: row.description ?? null,
    filter: (row.filter ?? {}) as MarketingAudienceFilter,
    frozen: Boolean(row.frozen),
    createdAt: String(row.created_at ?? ""),
    abPairId: row.ab_pair_id ?? null,
    abVariant: variant,
    abSourceAudienceId: row.ab_source_audience_id ?? null,
  }
}

function missingAbColumns(message: string) {
  return /ab_pair_id|ab_variant|ab_source_audience_id/.test(message)
}

export async function listMarketingAudiences(): Promise<MarketingAudienceRow[]> {
  const admin = createAdminClient()
  if (!admin) return []
  const withAb = await admin
    .from("marketing_audiences")
    .select(AUDIENCE_SELECT)
    .order("updated_at", { ascending: false })
  if (withAb.error && missingAbColumns(withAb.error.message)) {
    const fallback = await admin
      .from("marketing_audiences")
      .select(AUDIENCE_SELECT_LEGACY)
      .order("updated_at", { ascending: false })
    return (fallback.data ?? []).map(mapAudienceRow)
  }
  if (withAb.error) return []
  return (withAb.data ?? []).map(mapAudienceRow)
}

export async function getMarketingAudience(id: string): Promise<MarketingAudienceRow | null> {
  const admin = createAdminClient()
  if (!admin) return null
  const withAb = await admin.from("marketing_audiences").select(AUDIENCE_SELECT).eq("id", id).maybeSingle()
  if (withAb.error && missingAbColumns(withAb.error.message)) {
    const fallback = await admin.from("marketing_audiences").select(AUDIENCE_SELECT_LEGACY).eq("id", id).maybeSingle()
    return fallback.data ? mapAudienceRow(fallback.data) : null
  }
  if (withAb.error) return null
  return withAb.data ? mapAudienceRow(withAb.data) : null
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
