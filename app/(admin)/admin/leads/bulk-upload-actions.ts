"use server"

import type { SupabaseClient } from "@supabase/supabase-js"
import { revalidatePath } from "next/cache"
import { requireAdminAction } from "@/app/(admin)/actions"
import {
  accountBulkRecordsFromMatrix,
  parseAccountBulkCsv,
  parseAccountBulkRecords,
  type BulkUploadDefaults,
  type BulkUploadStaff,
  type ParsedAccountBulkUpload,
} from "@/lib/crm/account-bulk-upload"
import {
  accountBulkReportCsv,
  planAccountBulkImport,
  type BulkImportPlan,
  type BulkRowPlan,
  type BulkTargetPlan,
} from "@/lib/crm/account-bulk-match"
import { parseAccountKinds, primaryAccountType } from "@/lib/crm/account-kinds"
import { newAccountLifecycle } from "@/lib/crm/account-lifecycle"
import { ACCOUNT_SOURCES, type AccountSource } from "@/lib/crm/lead-types"
import { resolvePhoneCountry } from "@/lib/crm/phone-normalise"
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows"
import {
  companyAccountForDomain,
  corporateEmailDomain,
  type DomainGroupAccount,
} from "@/lib/crm/email-domain-account-groups"

const SPREADSHEET_MAX_BYTES = 20 * 1024 * 1024

type PreviewResult =
  | {
      ok: true
      counts: BulkImportPlan["counts"]
      sample: BulkRowPlan[]
      reportCsv: string
    }
  | { ok: false; message: string }

type ApplyResult =
  | {
      ok: true
      message: string
      accountsCreated: number
      contactsCreated: number
      matched: number
      skipped: number
      failed: number
      reportCsv: string
    }
  | { ok: false; message: string }

type ImportOptions = {
  defaults: BulkUploadDefaults
  raceId: string | null
  markClient: boolean
  note: string | null
}

type ExistingAccountRow = {
  id: string
  name: string
  email: string | null
  phone: string | null
  billing_country: string | null
  owner_profile_id: string | null
  lifecycle: string | null
  notes: string | null
}

type ExistingContactRow = {
  id: string
  account_id: string
  full_name: string
  email: string | null
  phone: string | null
  notes: string | null
}

type Gate = { supabase: SupabaseClient; profile: { id: string } }

function blank(value: FormDataEntryValue | string | null | undefined): string | null {
  const trimmed = typeof value === "string" ? value.trim() : ""
  return trimmed ? trimmed : null
}

function postgresUniqueViolation(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false
  return error.code === "23505" || /duplicate key/i.test(error.message ?? "")
}

async function loadStaff(supabase: SupabaseClient): Promise<BulkUploadStaff[]> {
  const { data } = await supabase
    .from("profiles")
    .select("id, full_name, email")
    .in("role", ["admin", "finance", "sales"])
  return (data ?? []).map((profile) => ({
    id: String(profile.id),
    name: String(profile.full_name?.trim() || profile.email || ""),
    email: profile.email ? String(profile.email) : null,
  }))
}

async function optionsFrom(
  supabase: SupabaseClient,
  formData: FormData,
): Promise<ImportOptions | { ok: false; message: string }> {
  const source = (blank(formData.get("source")) ?? "marketing") as AccountSource
  if (!(ACCOUNT_SOURCES as readonly string[]).includes(source)) {
    return { ok: false, message: "Choose a valid default source." }
  }
  const ownerProfileId = blank(formData.get("ownerProfileId"))
  if (ownerProfileId && !/^[0-9a-f-]{36}$/i.test(ownerProfileId)) {
    return { ok: false, message: "Choose a valid owner." }
  }
  let accountTypes: string[] = []
  try {
    const raw = blank(formData.get("accountTypes"))
    accountTypes = raw ? (JSON.parse(raw) as string[]) : []
  } catch {
    return { ok: false, message: "Choose a valid default type." }
  }
  const phoneCountry = blank(formData.get("phoneCountry"))
  if (phoneCountry && !resolvePhoneCountry(phoneCountry)) {
    return { ok: false, message: "Choose a valid default phone country." }
  }
  const raceId = blank(formData.get("raceId"))
  if (raceId) {
    const { data, error } = await supabase.from("races").select("id").eq("id", raceId).maybeSingle()
    if (error) return { ok: false, message: error.message }
    if (!data) return { ok: false, message: "That event was not found." }
  }
  return {
    defaults: {
      source,
      accountTypes: parseAccountKinds(accountTypes),
      ownerProfileId,
      staff: await loadStaff(supabase),
      phoneCountry,
    },
    raceId,
    markClient: formData.get("markClient") === "1",
    note: blank(formData.get("note"))?.slice(0, 500) ?? null,
  }
}

async function parseUpload(formData: FormData, defaults: BulkUploadDefaults): Promise<ParsedAccountBulkUpload> {
  const file = formData.get("file")
  if (!(file instanceof File) || file.size === 0) throw new Error("Choose a CSV or Excel (.xlsx) file.")
  if (file.size > SPREADSHEET_MAX_BYTES) throw new Error("Please keep the spreadsheet to 20MB or smaller.")
  const name = file.name.toLowerCase()
  if (name.endsWith(".xls")) {
    throw new Error("Please save the workbook as .xlsx (Excel workbook), not the older .xls format.")
  }
  if (name.endsWith(".xlsx") || name.endsWith(".xlsm")) {
    const { matrixFromXlsx } = await import("@/lib/crm/enquiry-bulk-xlsx")
    const matrix = await matrixFromXlsx(Buffer.from(await file.arrayBuffer()))
    return parseAccountBulkRecords(accountBulkRecordsFromMatrix(matrix), defaults)
  }
  return parseAccountBulkCsv(await file.text(), defaults)
}

async function loadExisting(supabase: SupabaseClient) {
  const { data: accounts, error: accountError } = await fetchAllRows<ExistingAccountRow>((from, to) =>
    supabase
      .from("crm_accounts")
      .select("id, name, email, phone, billing_country, owner_profile_id, lifecycle, notes")
      .order("id")
      .range(from, to),
  )
  if (accountError) throw new Error(accountError.message)
  const { data: contacts, error: contactError } = await fetchAllRows<ExistingContactRow>((from, to) =>
    supabase
      .from("crm_contacts")
      .select("id, account_id, full_name, email, phone, notes")
      .order("id")
      .range(from, to),
  )
  if (contactError) throw new Error(contactError.message)
  return { accounts: accounts ?? [], contacts: contacts ?? [] }
}

function applyDomainGroups(
  parsed: ParsedAccountBulkUpload,
  existing: { accounts: ExistingAccountRow[]; contacts: ExistingContactRow[] },
) {
  const contactsByAccount = new Map<string, ExistingContactRow[]>()
  for (const contact of existing.contacts) {
    const list = contactsByAccount.get(contact.account_id) ?? []
    list.push(contact)
    contactsByAccount.set(contact.account_id, list)
  }
  const domainAccounts: DomainGroupAccount[] = existing.accounts.map((row) => {
    const contacts = contactsByAccount.get(row.id) ?? []
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      accountTypes: [],
      contactNames: contacts.map((contact) => contact.full_name.trim().toLowerCase()),
      contactEmails: contacts
        .map((contact) => contact.email?.trim().toLowerCase())
        .filter((email): email is string => Boolean(email)),
      dealCount: 0,
      orderCount: 0,
      supplierNames: [],
      createdAt: "1970-01-01T00:00:00.000Z",
    }
  })
  for (const row of parsed.rows) {
    if (row.errors.length || !row.accountNameFromContact || !row.email) continue
    const domain = corporateEmailDomain(row.email)
    if (!domain) continue
    const company = companyAccountForDomain(domainAccounts, domain)
    if (!company) continue
    row.accountName = company.name
    row.accountNameFromContact = false
    row.warnings = row.warnings.filter((warning) => !warning.startsWith("No company name"))
    row.warnings.push(`Matched existing company “${company.name}” from ${domain}.`)
  }
}

async function buildPlan(gate: Gate, formData: FormData) {
  const options = await optionsFrom(gate.supabase, formData)
  if ("ok" in options) return options
  const parsed = await parseUpload(formData, options.defaults)
  if (parsed.totalRows === 0) return { ok: false as const, message: "That file has no rows." }
  const existing = await loadExisting(gate.supabase)
  applyDomainGroups(parsed, existing)
  const plan = planAccountBulkImport(
    parsed.rows,
    {
      accounts: existing.accounts.map((row) => ({
        id: row.id,
        name: row.name,
        email: row.email,
        phone: row.phone,
        billingCountry: row.billing_country,
      })),
      contacts: existing.contacts.map((row) => ({
        id: row.id,
        accountId: row.account_id,
        name: row.full_name,
        email: row.email,
        phone: row.phone,
      })),
    },
    { phoneCountry: options.defaults.phoneCountry },
  )
  return { ok: true as const, options, plan, existing }
}

export async function previewAccountBulkUpload(formData: FormData): Promise<PreviewResult> {
  const gate = await requireAdminAction("accounts.manage")
  if (!gate.ok) return gate
  try {
    const built = await buildPlan(gate, formData)
    if (!built.ok) return built
    return {
      ok: true,
      counts: built.plan.counts,
      sample: built.plan.rows.slice(0, 150),
      reportCsv: accountBulkReportCsv(built.plan.rows),
    }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Could not read that file." }
  }
}

function appendLines(current: string | null, lines: string[]): string | null {
  const existing = current?.trim() ?? ""
  const fresh = lines.map((line) => line.trim()).filter((line) => line && !existing.includes(line))
  if (!fresh.length) return existing || null
  return [existing, ...fresh].filter(Boolean).join("\n")
}

async function insertAccount(
  gate: Gate,
  target: BulkTargetPlan,
  options: ImportOptions,
  firstRow: number,
): Promise<string> {
  const created = newAccountLifecycle()
  const base = {
    account_type: primaryAccountType(target.accountTypes),
    account_types: target.accountTypes,
    source: target.source,
    email: target.email,
    phone: target.phone,
    notes: [options.note, ...target.accountNotes, ...target.accountOnlyNoteLines].filter(Boolean).join("\n") || null,
    owner_profile_id: target.ownerProfileId,
    lifecycle: options.markClient ? "client" : created.lifecycle,
    lead_stage: created.leadStage,
    billing_city: target.city,
    billing_country: target.country,
    created_by: gate.profile.id,
    ...(options.markClient ? { lifecycle_manual: true } : {}),
  }
  const insert = (name: string) =>
    gate.supabase.from("crm_accounts").insert({ ...base, name }).select("id").maybeSingle()
  let { data, error } = await insert(target.accountName)
  if (postgresUniqueViolation(error)) {
    ;({ data, error } = await insert(`${target.accountName} (row ${firstRow})`.slice(0, 180)))
  }
  if (error || !data?.id) throw new Error(error?.message ?? "Could not create the account.")
  return String(data.id)
}

export async function applyAccountBulkUpload(formData: FormData): Promise<ApplyResult> {
  const gate = await requireAdminAction("accounts.manage")
  if (!gate.ok) return gate

  let built
  try {
    built = await buildPlan(gate, formData)
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Could not read that file." }
  }
  if (!built.ok) return built
  const { options, plan, existing } = built
  if (plan.counts.errors === plan.counts.total) {
    return { ok: false, message: "There are no valid rows to import." }
  }

  const accountsById = new Map(existing.accounts.map((row) => [row.id, row]))
  const contactsById = new Map(existing.contacts.map((row) => [row.id, row]))
  const contactCount = new Map<string, number>()
  for (const contact of existing.contacts) {
    contactCount.set(contact.account_id, (contactCount.get(contact.account_id) ?? 0) + 1)
  }
  const rowsByTarget = new Map<string, BulkRowPlan[]>()
  for (const row of plan.rows) {
    if (!row.targetKey) continue
    const list = rowsByTarget.get(row.targetKey) ?? []
    list.push(row)
    rowsByTarget.set(row.targetKey, list)
  }

  const resultByRow = new Map<number, string>()
  let accountsCreated = 0
  let contactsCreated = 0
  let failed = 0
  const now = () => new Date().toISOString()

  for (const target of plan.targets) {
    const targetRows = rowsByTarget.get(target.key) ?? []
    try {
      let accountId = target.existingAccountId
      let createdAccount = false
      if (!accountId) {
        accountId = await insertAccount(gate, target, options, targetRows[0]?.rowNumber ?? 0)
        createdAccount = true
        accountsCreated += 1
      }

      let hasContacts = (contactCount.get(accountId) ?? 0) > 0
      for (const contact of target.contacts) {
        if (contact.existingContactId) {
          const saved = contactsById.get(contact.existingContactId)
          const patch: Record<string, string | null> = {}
          if (!contact.existingEmail && contact.email) patch.email = contact.email
          if (!contact.existingPhone && contact.phone) patch.phone = contact.phone
          const notes = appendLines(saved?.notes ?? null, contact.noteLines)
          if (notes !== (saved?.notes?.trim() || null)) patch.notes = notes
          if (Object.keys(patch).length) {
            const { error } = await gate.supabase
              .from("crm_contacts")
              .update({ ...patch, updated_at: now() })
              .eq("id", contact.existingContactId)
            if (error) throw new Error(error.message)
          }
          continue
        }
        const { error } = await gate.supabase.from("crm_contacts").insert({
          account_id: accountId,
          full_name: contact.name,
          email: contact.email,
          phone: contact.phone,
          job_title: contact.jobTitle,
          notes: contact.noteLines.join("\n") || null,
          is_primary: !hasContacts,
          active: true,
          created_by: gate.profile.id,
        })
        if (error) throw new Error(error.message)
        hasContacts = true
        contactsCreated += 1
      }

      if (!createdAccount) {
        const saved = accountsById.get(accountId)
        const patch: Record<string, string | boolean | null> = {}
        if (!saved?.email && target.email) patch.email = target.email
        if (!saved?.phone && target.phone) patch.phone = target.phone
        if (!saved?.billing_country && target.country) patch.billing_country = target.country
        if (!saved?.owner_profile_id && target.ownerProfileId) patch.owner_profile_id = target.ownerProfileId
        const notes = appendLines(saved?.notes ?? null, [
          ...(options.note ? [options.note] : []),
          ...target.accountNotes,
          ...target.accountOnlyNoteLines,
        ])
        if (notes !== (saved?.notes?.trim() || null)) patch.notes = notes
        if (options.markClient && saved?.lifecycle !== "client") {
          patch.lifecycle = "client"
          patch.lifecycle_manual = true
        }
        if (Object.keys(patch).length) {
          const { error } = await gate.supabase
            .from("crm_accounts")
            .update({ ...patch, updated_at: now() })
            .eq("id", accountId)
          if (error) throw new Error(error.message)
        }
      }

      if (options.raceId) {
        const { error } = await gate.supabase
          .from("crm_account_event_interests")
          .upsert({ account_id: accountId, race_id: options.raceId }, {
            onConflict: "account_id,race_id",
            ignoreDuplicates: true,
          })
        if (error) throw new Error(error.message)
      }

      for (const row of targetRows) {
        resultByRow.set(
          row.rowNumber,
          row.outcome === "merge"
            ? `Merged into row ${row.mergedIntoRow}`
            : row.outcome === "match"
              ? "Updated existing"
              : createdAccount && row === targetRows[0]
                ? "New account"
                : "Contact added",
        )
      }
    } catch (error) {
      failed += targetRows.length
      const message = error instanceof Error ? error.message : "Failed"
      for (const row of targetRows) resultByRow.set(row.rowNumber, `Failed: ${message}`)
    }
  }

  revalidatePath("/admin/leads")
  revalidatePath("/admin/clients", "layout")
  revalidatePath("/admin/deals", "layout")

  const matched = plan.counts.matchedExisting
  const skipped = plan.counts.errors + plan.counts.mergedInFile
  const bits: string[] = []
  if (accountsCreated) bits.push(`${accountsCreated} new account${accountsCreated === 1 ? "" : "s"}`)
  if (contactsCreated) bits.push(`${contactsCreated} contact${contactsCreated === 1 ? "" : "s"} added`)
  if (matched) bits.push(`${matched} already in the CRM and updated`)
  let message = bits.length ? `${bits.join(", ")}.` : "Nothing new was added."
  if (plan.counts.mergedInFile) {
    message += ` ${plan.counts.mergedInFile} duplicate row${plan.counts.mergedInFile === 1 ? "" : "s"} merged.`
  }
  if (plan.counts.errors) message += ` ${plan.counts.errors} row${plan.counts.errors === 1 ? "" : "s"} not imported.`
  if (failed) message += ` ${failed} row${failed === 1 ? "" : "s"} failed.`
  if (plan.counts.phonesToCheck) {
    message += ` ${plan.counts.phonesToCheck} phone${plan.counts.phonesToCheck === 1 ? "" : "s"} to check — see the report.`
  }

  return {
    ok: true,
    message,
    accountsCreated,
    contactsCreated,
    matched,
    skipped,
    failed,
    reportCsv: accountBulkReportCsv(plan.rows, resultByRow),
  }
}
