import type { AccountKind } from "@/lib/crm/account-kinds"
import { accountBulkKey, type ParsedAccountBulkRow } from "@/lib/crm/account-bulk-upload"
import type { AccountSource } from "@/lib/crm/lead-types"
import { normaliseBulkPhone, phoneMatchDigits, phonesMatch } from "@/lib/crm/phone-normalise"

export type ExistingBulkAccount = {
  id: string
  name: string
  email: string | null
  phone: string | null
  billingCountry: string | null
}

export type ExistingBulkContact = {
  id: string
  accountId: string
  name: string
  email: string | null
  phone: string | null
}

export type BulkRowOutcome = "create" | "match" | "merge" | "company" | "error"

export type BulkRowPlan = {
  rowNumber: number
  outcome: BulkRowOutcome
  targetKey: string | null
  accountName: string
  contactName: string
  email: string | null
  phone: string | null
  phoneRaw: string | null
  phoneStatus: ParsedAccountBulkRow["phoneStatus"]
  matchedBy: "email" | "phone" | null
  mergedIntoRow: number | null
  message: string
  warnings: string[]
}

export type BulkContactPlan = {
  existingContactId: string | null
  name: string
  email: string | null
  phone: string | null
  jobTitle: string | null
  noteLines: string[]
  rowNumbers: number[]
  /** For matched contacts: what is already saved, so only blanks are filled. */
  existingEmail: string | null
  existingPhone: string | null
}

export type BulkTargetPlan = {
  key: string
  kind: "new_direct" | "existing" | "company"
  accountName: string
  existingAccountId: string | null
  accountTypes: AccountKind[]
  source: AccountSource
  ownerProfileId: string | null
  email: string | null
  phone: string | null
  city: string | null
  country: string | null
  accountNotes: string[]
  contacts: BulkContactPlan[]
  /** Notes for an existing account when the person could not be tied to one of its contacts. */
  accountOnlyNoteLines: string[]
}

export type BulkImportPlan = {
  rows: BulkRowPlan[]
  targets: BulkTargetPlan[]
  counts: {
    total: number
    newAccounts: number
    matchedExisting: number
    mergedInFile: number
    companyRows: number
    phonesToCheck: number
    errors: number
  }
}

type PersonRef = { accountId: string; contactId: string | null }

function phoneKey(digits: string): string {
  return digits.length >= 9 ? digits.slice(-9) : digits
}

function rowPlanBase(row: ParsedAccountBulkRow): Omit<BulkRowPlan, "outcome" | "targetKey" | "message"> {
  return {
    rowNumber: row.rowNumber,
    accountName: row.accountName,
    contactName: row.contactName,
    email: row.email,
    phone: row.phone,
    phoneRaw: row.phoneRaw,
    phoneStatus: row.phoneStatus,
    matchedBy: null,
    mergedIntoRow: null,
    warnings: [...row.warnings],
  }
}

function newContact(row: ParsedAccountBulkRow, existing: ExistingBulkContact | null): BulkContactPlan {
  const contact: BulkContactPlan = {
    existingContactId: existing?.id ?? null,
    name: row.contactName,
    email: row.email,
    phone: row.phone,
    jobTitle: row.jobTitle,
    noteLines: row.contactNotes ? [row.contactNotes] : [],
    rowNumbers: [row.rowNumber],
    existingEmail: existing?.email?.trim().toLowerCase() || null,
    existingPhone: existing?.phone?.trim() || null,
  }
  if (existing) {
    if (row.email && contact.existingEmail && row.email !== contact.existingEmail) {
      contact.noteLines.push(`Email in import sheet (row ${row.rowNumber}): ${row.email}`)
    }
    if (row.phone && contact.existingPhone && !phonesMatch(row.phone, contact.existingPhone)) {
      contact.noteLines.push(`Phone in import sheet (row ${row.rowNumber}): ${row.phoneRaw ?? row.phone}`)
    }
  }
  return contact
}

/** Folds a later sheet row for the same person into the contact; differences go to notes. */
function mergeIntoContact(contact: BulkContactPlan, row: ParsedAccountBulkRow, plan: BulkRowPlan) {
  contact.rowNumbers.push(row.rowNumber)
  if (row.email) {
    if (!contact.email) contact.email = row.email
    else if (row.email !== contact.email) {
      contact.noteLines.push(`Other email in sheet (row ${row.rowNumber}): ${row.email}`)
      plan.warnings.push(`Different email from row ${contact.rowNumbers[0]} — kept in the contact note.`)
    }
  }
  if (row.phone) {
    if (!contact.phone) contact.phone = row.phone
    else if (!phonesMatch(row.phone, contact.phone)) {
      contact.noteLines.push(`Other phone in sheet (row ${row.rowNumber}): ${row.phoneRaw ?? row.phone}`)
      plan.warnings.push(`Different phone from row ${contact.rowNumbers[0]} — kept in the contact note.`)
    }
  }
  if (!contact.jobTitle && row.jobTitle) contact.jobTitle = row.jobTitle
  if (row.contactNotes && !contact.noteLines.includes(row.contactNotes)) contact.noteLines.push(row.contactNotes)
}

/**
 * Decides, row by row, whether each person is new, already in the CRM (email first, then
 * phone), or repeated earlier in the sheet. Rows without a company are never tied to an
 * existing account by name alone.
 */
export function planAccountBulkImport(
  rows: ParsedAccountBulkRow[],
  existing: { accounts: ExistingBulkAccount[]; contacts: ExistingBulkContact[] },
  options: { phoneCountry?: string | null } = {},
): BulkImportPlan {
  const accountsById = new Map(existing.accounts.map((account) => [account.id, account]))
  const accountsByName = new Map<string, ExistingBulkAccount>()
  for (const account of existing.accounts) accountsByName.set(accountBulkKey(account.name), account)
  const contactsById = new Map(existing.contacts.map((contact) => [contact.id, contact]))
  const contactCountByAccount = new Map<string, number>()
  for (const contact of existing.contacts) {
    contactCountByAccount.set(contact.accountId, (contactCountByAccount.get(contact.accountId) ?? 0) + 1)
  }

  const byEmail = new Map<string, PersonRef>()
  const byPhone = new Map<string, Array<PersonRef & { digits: string }>>()
  const addPhone = (ref: PersonRef, phone: string | null, country: string | null) => {
    if (!phone) return
    const normalised = normaliseBulkPhone(phone, { country, defaultCountry: options.phoneCountry ?? null })
    const digits = phoneMatchDigits(normalised.value)
    if (digits.length < 8) return
    const key = phoneKey(digits)
    const list = byPhone.get(key) ?? []
    list.push({ ...ref, digits })
    byPhone.set(key, list)
  }
  for (const contact of existing.contacts) {
    const ref = { accountId: contact.accountId, contactId: contact.id }
    const email = contact.email?.trim().toLowerCase()
    if (email && !byEmail.has(email)) byEmail.set(email, ref)
    addPhone(ref, contact.phone, accountsById.get(contact.accountId)?.billingCountry ?? null)
  }
  for (const account of existing.accounts) {
    const ref = { accountId: account.id, contactId: null }
    const email = account.email?.trim().toLowerCase()
    if (email && !byEmail.has(email)) byEmail.set(email, ref)
    addPhone(ref, account.phone, account.billingCountry)
  }
  const findPhone = (phone: string | null): PersonRef | null => {
    const digits = phoneMatchDigits(phone)
    if (digits.length < 8) return null
    const hit = (byPhone.get(phoneKey(digits)) ?? []).find((entry) => phonesMatch(entry.digits, digits))
    return hit ? { accountId: hit.accountId, contactId: hit.contactId } : null
  }

  const usedNames = new Set(accountsByName.keys())
  const uniqueName = (row: ParsedAccountBulkRow): { name: string; clash: string | null } => {
    const base = row.accountName.trim()
    if (!usedNames.has(accountBulkKey(base))) {
      usedNames.add(accountBulkKey(base))
      return { name: base, clash: null }
    }
    let name = `${base} (${row.email ?? row.phone ?? `row ${row.rowNumber}`})`.slice(0, 180)
    if (usedNames.has(accountBulkKey(name))) name = `${base} (row ${row.rowNumber})`.slice(0, 180)
    usedNames.add(accountBulkKey(name))
    return { name, clash: base }
  }

  const targets = new Map<string, BulkTargetPlan>()
  const sheetEmail = new Map<string, { key: string; contact: BulkContactPlan }>()
  const sheetPhones: Array<{ digits: string; key: string; contact: BulkContactPlan }> = []
  const plans: BulkRowPlan[] = []

  const rememberSheet = (key: string, contact: BulkContactPlan, row: ParsedAccountBulkRow) => {
    if (row.email && !sheetEmail.has(row.email)) sheetEmail.set(row.email, { key, contact })
    const digits = phoneMatchDigits(row.phone)
    if (digits.length >= 8) sheetPhones.push({ digits, key, contact })
  }
  const findSheet = (row: ParsedAccountBulkRow, sameKey?: string) => {
    if (row.email) {
      const hit = sheetEmail.get(row.email)
      if (hit && (!sameKey || hit.key === sameKey)) return { ...hit, by: "email" as const }
    }
    const digits = phoneMatchDigits(row.phone)
    if (digits.length >= 8) {
      const hit = sheetPhones.find((entry) => phonesMatch(entry.digits, digits) && (!sameKey || entry.key === sameKey))
      if (hit) return { key: hit.key, contact: hit.contact, by: "phone" as const }
    }
    return null
  }

  const ensureTarget = (
    key: string,
    kind: BulkTargetPlan["kind"],
    row: ParsedAccountBulkRow,
    accountName: string,
    existingAccountId: string | null,
  ): BulkTargetPlan => {
    let target = targets.get(key)
    if (!target) {
      target = {
        key,
        kind,
        accountName,
        existingAccountId,
        accountTypes: row.accountTypes,
        source: row.source,
        ownerProfileId: null,
        email: null,
        phone: null,
        city: null,
        country: null,
        accountNotes: [],
        contacts: [],
        accountOnlyNoteLines: [],
      }
      targets.set(key, target)
    }
    if (!target.ownerProfileId && row.ownerProfileId) target.ownerProfileId = row.ownerProfileId
    if (!target.email && row.email) target.email = row.email
    if (!target.phone && row.phone) target.phone = row.phone
    if (!target.city && row.city) target.city = row.city
    if (!target.country && row.country) target.country = row.country
    if (row.notes && !target.accountNotes.includes(row.notes)) target.accountNotes.push(row.notes)
    return target
  }

  for (const row of rows) {
    const base = rowPlanBase(row)
    if (row.errors.length) {
      plans.push({ ...base, outcome: "error", targetKey: null, message: row.errors.join(" ") })
      continue
    }

    if (!row.accountNameFromContact) {
      const companyKey = `company:${accountBulkKey(row.accountName)}`
      const company = accountsByName.get(accountBulkKey(row.accountName)) ?? null
      const target = ensureTarget(companyKey, "company", row, company?.name ?? row.accountName, company?.id ?? null)
      const repeat = findSheet(row, companyKey)
      if (repeat) {
        const plan: BulkRowPlan = {
          ...base,
          outcome: "merge",
          targetKey: companyKey,
          matchedBy: repeat.by,
          mergedIntoRow: repeat.contact.rowNumbers[0] ?? null,
          message: `Same person as row ${repeat.contact.rowNumbers[0]} — merged.`,
        }
        mergeIntoContact(repeat.contact, row, plan)
        plans.push(plan)
        continue
      }
      let matchedContact: ExistingBulkContact | null = null
      let matchedBy: "email" | "phone" | null = null
      if (company) {
        const emailRef = row.email ? byEmail.get(row.email) : null
        const phoneRef = findPhone(row.phone)
        if (emailRef?.contactId && emailRef.accountId === company.id) {
          matchedContact = contactsById.get(emailRef.contactId) ?? null
          matchedBy = "email"
        } else if (phoneRef?.contactId && phoneRef.accountId === company.id) {
          matchedContact = contactsById.get(phoneRef.contactId) ?? null
          matchedBy = "phone"
        }
      }
      const contact = newContact(row, matchedContact)
      target.contacts.push(contact)
      rememberSheet(companyKey, contact, row)
      plans.push({
        ...base,
        outcome: matchedContact ? "match" : "company",
        targetKey: companyKey,
        accountName: target.accountName,
        matchedBy,
        message: matchedContact
          ? `Already a contact at ${target.accountName} (matched by ${matchedBy}).`
          : company
            ? `New contact at existing company ${target.accountName}.`
            : `New company ${target.accountName}.`,
      })
      continue
    }

    const repeat = findSheet(row)
    if (repeat) {
      const target = targets.get(repeat.key)
      const plan: BulkRowPlan = {
        ...base,
        outcome: "merge",
        targetKey: repeat.key,
        accountName: target?.accountName ?? row.accountName,
        matchedBy: repeat.by,
        mergedIntoRow: repeat.contact.rowNumbers[0] ?? null,
        message: `Same person as row ${repeat.contact.rowNumbers[0]} (same ${repeat.by}) — merged.`,
      }
      mergeIntoContact(repeat.contact, row, plan)
      if (target && !target.country && row.country) target.country = row.country
      plans.push(plan)
      continue
    }

    const emailRef = row.email ? byEmail.get(row.email) ?? null : null
    const phoneRef = emailRef ? null : findPhone(row.phone)
    const ref = emailRef ?? phoneRef
    const account = ref ? accountsById.get(ref.accountId) ?? null : null
    if (ref && account) {
      const key = `acct:${account.id}`
      const target = ensureTarget(key, "existing", row, account.name, account.id)
      const matchedBy = emailRef ? "email" : "phone"
      const existingContact = ref.contactId ? contactsById.get(ref.contactId) ?? null : null
      const contact = newContact(row, existingContact)
      if (existingContact || (contactCountByAccount.get(account.id) ?? 0) === 0) {
        target.contacts.push(contact)
      } else {
        target.accountOnlyNoteLines.push(
          ...contact.noteLines,
          ...(row.phone && account.phone && !phonesMatch(row.phone, account.phone)
            ? [`Phone in import sheet (row ${row.rowNumber}): ${row.phoneRaw ?? row.phone}`]
            : []),
        )
      }
      rememberSheet(key, contact, row)
      const plan: BulkRowPlan = {
        ...base,
        outcome: "match",
        targetKey: key,
        accountName: account.name,
        matchedBy,
        message: `Already in the CRM as ${account.name} (matched by ${matchedBy}).`,
      }
      if (existingContact) {
        if (accountBulkKey(existingContact.name) !== accountBulkKey(row.contactName)) {
          plan.warnings.push(`Matched by ${matchedBy} to contact "${existingContact.name}" — the name in the sheet is different.`)
        }
      } else if (accountBulkKey(account.name) !== accountBulkKey(row.contactName)) {
        plan.warnings.push(`Matched by ${matchedBy} to account "${account.name}" — the name in the sheet is different.`)
      }
      plans.push(plan)
      continue
    }

    const { name, clash } = uniqueName(row)
    const key = `new:${row.rowNumber}`
    const target = ensureTarget(key, "new_direct", row, name, null)
    const contact = newContact(row, null)
    target.contacts.push(contact)
    rememberSheet(key, contact, row)
    const plan: BulkRowPlan = {
      ...base,
      outcome: "create",
      targetKey: key,
      accountName: name,
      message: `New account ${name}.`,
    }
    if (clash) {
      plan.warnings.push(
        `Possible duplicate: an account called "${clash}" already exists but no email or phone matched — saved as "${name}".`,
      )
    }
    plans.push(plan)
  }

  return {
    rows: plans,
    targets: [...targets.values()],
    counts: {
      total: plans.length,
      newAccounts: [...targets.values()].filter((target) => target.kind === "new_direct" || (target.kind === "company" && !target.existingAccountId)).length,
      matchedExisting: plans.filter((plan) => plan.outcome === "match").length,
      mergedInFile: plans.filter((plan) => plan.outcome === "merge").length,
      companyRows: plans.filter((plan) => plan.outcome === "company").length,
      phonesToCheck: plans.filter((plan) => plan.phoneStatus === "check").length,
      errors: plans.filter((plan) => plan.outcome === "error").length,
    },
  }
}

const REPORT_HEADERS = [
  "Row",
  "Outcome",
  "Account",
  "Contact",
  "Email",
  "Phone saved",
  "Phone as typed",
  "Phone check",
  "Detail",
  "Warnings",
]

const OUTCOME_LABELS: Record<BulkRowOutcome, string> = {
  create: "New account",
  match: "Already in CRM",
  merge: "Duplicate in sheet",
  company: "Company contact",
  error: "Not imported",
}

function csvCell(value: string | number | null | undefined): string {
  const text = value == null ? "" : String(value)
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

export function accountBulkReportCsv(rows: BulkRowPlan[], resultByRow: Map<number, string> = new Map()): string {
  const lines = [REPORT_HEADERS.join(",")]
  for (const row of rows) {
    lines.push(
      [
        row.rowNumber,
        resultByRow.get(row.rowNumber) ?? OUTCOME_LABELS[row.outcome],
        row.accountName,
        row.contactName,
        row.email,
        row.phone,
        row.phoneRaw,
        row.phoneStatus === "check" ? "Check" : "",
        row.message,
        row.warnings.filter((warning) => !warning.startsWith("No company name")).join(" | "),
      ]
        .map(csvCell)
        .join(","),
    )
  }
  return lines.join("\n")
}
