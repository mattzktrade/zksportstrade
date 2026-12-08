import { parseAccountKinds } from "@/lib/crm/account-kinds"
import { buildAccountFacts, loadAccountFactsInput } from "@/lib/crm/account-facts"
import { parseAccountLeadStage, parseAccountLifecycle } from "@/lib/crm/account-lifecycle"
import { CMS_STAFF_ROLES } from "@/lib/auth/permissions"
import { cache } from "react"
import { unstable_noStore as noStore } from "next/cache"
import { ADMIN_READ_TTL_MS, rememberTtl } from "@/lib/server/ttl-cache"
import { fetchAllRows, mapChunks } from "@/lib/supabase/fetch-all-rows"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"
import type {
  AccountSource,
  ClientDirectoryRow,
  LeadListRow,
  LeadSource,
  LeadStatus,
  StaffOption,
} from "@/lib/crm/lead-types"

function one<T>(value: T | T[] | null | undefined): T | null {
  if (value == null) return null
  return Array.isArray(value) ? (value[0] ?? null) : value
}

export async function getLeadListRows(): Promise<LeadListRow[]> {
  noStore()
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("crm_leads")
    .select(`
      id, reference, status, source, account_id, contact_id, owner_profile_id, race_id,
      package_id, quantity, interest, estimated_value, currency, next_action, next_action_due_at,
      notes, converted_deal_id, created_at, updated_at,
      crm_accounts(name),
      crm_contacts(full_name, email, phone),
      packages(name)
    `)
    .order("updated_at", { ascending: false })
    .limit(750)

  if (error || !data) return []

  const ownerIds = [...new Set(data.map((row) => row.owner_profile_id).filter(Boolean))] as string[]
  const raceIds = [...new Set(data.map((row) => row.race_id).filter(Boolean))] as string[]
  const [{ data: owners }, { data: races }] = await Promise.all([
    ownerIds.length
      ? supabase.from("profiles").select("id, full_name, email").in("id", ownerIds)
      : Promise.resolve({ data: [] as Array<{ id: string; full_name: string | null; email: string }> }),
    raceIds.length
      ? supabase.from("races").select("id, name").in("id", raceIds)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
  ])
  const ownerName = new Map(
    (owners ?? []).map((row) => [row.id, row.full_name?.trim() || row.email]),
  )
  const raceName = new Map((races ?? []).map((row) => [row.id, row.name]))

  return data.map((row) => {
    const account = one(row.crm_accounts as { name: string } | { name: string }[] | null)
    const contact = one(
      row.crm_contacts as
        | { full_name: string; email: string | null; phone: string | null }
        | Array<{ full_name: string; email: string | null; phone: string | null }>
        | null,
    )
    const product = one(row.packages as { name: string } | { name: string }[] | null)
    return {
      id: row.id,
      reference: row.reference,
      status: row.status as LeadStatus,
      source: row.source as LeadSource,
      account_id: row.account_id,
      contact_id: row.contact_id,
      owner_profile_id: row.owner_profile_id,
      race_id: row.race_id,
      package_id: row.package_id,
      quantity: Number(row.quantity ?? 1),
      account_name: account?.name ?? "Unknown account",
      contact_name: contact?.full_name ?? null,
      contact_email: contact?.email ?? null,
      contact_phone: contact?.phone ?? null,
      owner_name: row.owner_profile_id ? ownerName.get(row.owner_profile_id) ?? null : null,
      event_name: row.race_id ? raceName.get(row.race_id) ?? null : null,
      package_name: product?.name ?? null,
      interest: row.interest,
      estimated_value: row.estimated_value == null ? null : Number(row.estimated_value),
      currency: row.currency,
      next_action: row.next_action,
      next_action_due_at: row.next_action_due_at,
      notes: row.notes,
      converted_deal_id: row.converted_deal_id,
      created_at: row.created_at,
      updated_at: row.updated_at,
    }
  })
}

type DirectoryAccountRow = {
  id: string
  name: string
  account_type: string
  account_types: unknown
  email: string | null
  phone: string | null
  owner_profile_id: string | null
  portal_profile_id: string | null
  source: string | null
  lifecycle: string | null
  lifecycle_manual?: boolean | null
  lead_stage: string | null
  created_at: string
  updated_at: string
}

type DirectoryContactRow = {
  id: string
  account_id: string
  full_name: string
  email: string | null
  phone: string | null
  job_title: string | null
  is_primary: boolean
  active: boolean
}

const DIRECTORY_ACCOUNT_COLUMNS =
  "id, name, account_type, account_types, email, phone, owner_profile_id, portal_profile_id, source, lifecycle, lifecycle_manual, lead_stage, created_at, updated_at"

async function loadDirectoryAccounts(supabase: Awaited<ReturnType<typeof createClient>>) {
  const load = (columns: string) =>
    fetchAllRows<DirectoryAccountRow>((from, to) =>
      supabase.from("crm_accounts").select(columns).eq("active", true).order("id").range(from, to) as never,
    )
  const res = await load(DIRECTORY_ACCOUNT_COLUMNS)
  // lifecycle_manual arrives with the two-way lifecycle migration.
  if (res.error && /lifecycle_manual/i.test(res.error.message)) {
    return load(DIRECTORY_ACCOUNT_COLUMNS.replace(", lifecycle_manual", ""))
  }
  return res
}

export const getClientDirectoryRows = cache(async (): Promise<ClientDirectoryRow[]> => {
  noStore()
  return rememberTtl("client-directory-rows", ADMIN_READ_TTL_MS, loadClientDirectoryRows)
})

async function loadClientDirectoryRows(): Promise<ClientDirectoryRow[]> {
  const supabase = await createClient()
  const factsClient = createAdminClient() ?? supabase
  const [accountsRes, contactsRes] = await Promise.all([
    loadDirectoryAccounts(supabase),
    fetchAllRows<DirectoryContactRow>((from, to) =>
      supabase
        .from("crm_contacts")
        .select("id, account_id, full_name, email, phone, job_title, is_primary, active")
        .eq("active", true)
        .order("id")
        .range(from, to),
    ),
  ])

  if (accountsRes.error) throw new Error(`Accounts could not be loaded: ${accountsRes.error.message}`)
  if (contactsRes.error) throw new Error(`Contacts could not be loaded: ${contactsRes.error.message}`)
  const data = accountsRes.data

  const factsInput = await loadAccountFactsInput(
    factsClient,
    data.map((row) => ({ id: row.id, portal_profile_id: row.portal_profile_id })),
    fetchAllRows,
  )
  const factsByAccount = buildAccountFacts(factsInput)

  const contactsByAccount = new Map<string, DirectoryContactRow[]>()
  for (const contact of contactsRes.data) {
    const list = contactsByAccount.get(contact.account_id) ?? []
    list.push(contact)
    contactsByAccount.set(contact.account_id, list)
  }

  const ownerIds = [...new Set(data.map((row) => row.owner_profile_id).filter(Boolean))] as string[]
  const ownerChunks = await mapChunks(ownerIds, 80, async (chunk) => {
    const { data: rows } = await supabase.from("profiles").select("id, full_name, email").in("id", chunk)
    return rows ?? []
  })
  const ownerName = new Map(ownerChunks.flat().map((row) => [row.id, row.full_name?.trim() || row.email]))

  return data.map((account) => {
    const facts = factsByAccount.get(account.id)
    const contacts = (contactsByAccount.get(account.id) ?? [])
      .map(({ active: _active, account_id: _accountId, ...contact }) => contact)
      .sort((a, b) => Number(b.is_primary) - Number(a.is_primary) || a.full_name.localeCompare(b.full_name))
    const events = [...(facts?.events.values() ?? [])].map((fact) => ({
      race_id: fact.raceId,
      booked: fact.booked,
      attended: fact.attended,
      enquired: fact.enquired && !fact.booked && !fact.attended,
      interested: fact.interested,
      open_enquiry: fact.openEnquiry,
      lost_only: fact.lostOnly,
      booking_refs: fact.bookingRefs,
    }))
    const lastDeal = facts?.lastDealActivityAt ?? null
    return {
      id: account.id,
      name: account.name,
      account_type: account.account_type,
      account_types: parseAccountKinds(account.account_types),
      email: account.email,
      phone: account.phone,
      owner_profile_id: account.owner_profile_id ?? null,
      owner_name: account.owner_profile_id
        ? ownerName.get(account.owner_profile_id) ?? null
        : null,
      source: (account.source as AccountSource | null) ?? "manual",
      lifecycle: parseAccountLifecycle(account.lifecycle),
      lead_stage: parseAccountLeadStage(account.lead_stage),
      lifecycle_manual: Boolean(account.lifecycle_manual),
      has_booking: Boolean(facts?.hasLiveBooking),
      created_at: account.created_at,
      contacts,
      deal_count: facts?.dealCount ?? 0,
      lifetime_spend: Math.round((facts?.spendUsd ?? 0) * 100) / 100,
      last_activity_at: lastDeal && lastDeal > account.updated_at ? lastDeal : account.updated_at,
      interest_race_ids: events.filter((event) => event.interested).map((event) => event.race_id),
      events,
    }
  }).sort((a, b) => {
    return b.last_activity_at.localeCompare(a.last_activity_at) || a.name.localeCompare(b.name)
  })
}

export async function getSalesStaffOptions(): Promise<StaffOption[]> {
  noStore()
  return rememberTtl("sales-staff-options", ADMIN_READ_TTL_MS, loadSalesStaffOptions)
}

async function loadSalesStaffOptions(): Promise<StaffOption[]> {
  const supabase = createAdminClient() ?? (await createClient())
  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, email, role")
    .in("role", [...CMS_STAFF_ROLES])
    .order("full_name")

  if (error || !data) return []
  return data.map((profile) => ({
    id: profile.id,
    name: profile.full_name?.trim() || profile.email,
    role: profile.role,
  }))
}

