import { sendXeroInvoiceEmail } from "@/lib/email/send-xero-invoice"
import { loadDealClientCcEmails } from "@/lib/booking-forms/deal-cc-emails"
import { enqueueOpportunityOutcomeServer } from "@/lib/integrations/enqueue-server"
import { attachInvoicePdfToOpportunity } from "@/lib/integrations/salesforce/invoice-file"
import { xeroFetchInvoicePdf, xeroRequest, xeroCallsUsedThisProcess, XERO_PROCESS_CALL_BUDGET } from "@/lib/integrations/xero/client"
import { isXeroRateLimitCooldownActive } from "@/lib/integrations/xero/settings-store"
import {
  bookingFormSnapshotInvoiceLines,
  dealLinesToXeroSourceLines,
  invoiceFromUsdAmount,
  parseDealInvoiceCurrency,
} from "@/lib/crm/deal-invoice-currency"
import {
  getXeroAbuDhabiTaxType,
  getXeroInvoiceItemCode,
  getXeroInvoiceLineDefaults,
  xeroInvoiceItemCodeForLine,
  resolveXeroInvoiceCurrency,
  resolveXeroInvoiceCurrencyRate,
} from "@/lib/integrations/xero/invoice-line-defaults"
import { createAdminClient } from "@/lib/supabase/admin"
import {
  allOrderInvoicesPaid,
  earliestOpenInvoiceDueDate,
  isInvoiceIssuable,
  loadOrderInvoices,
  scaleLineAmountsToTotal,
  type OrderInvoiceRow,
} from "@/lib/invoices/order-invoices"
import { aggregateInvoiceStatus } from "@/lib/invoices/status"

type XeroContact = { ContactID?: string; Name?: string; EmailAddress?: string }
type XeroInvoice = {
  InvoiceID?: string
  InvoiceNumber?: string
  Status?: string
  Reference?: string
  AmountDue?: number
  AmountPaid?: number
  Total?: number
}
type XeroBillingAddress = {
  line1?: string | null
  line2?: string | null
  city?: string | null
  postcode?: string | null
  country?: string | null
}

/** Default on; set env to `false` to create DRAFT invoices or skip email. */
function xeroInvoiceAutoAuthorise(): boolean {
  return process.env.XERO_INVOICE_AUTO_AUTHORISE !== "false"
}

function xeroInvoiceEmailOnCreate(): boolean {
  return process.env.XERO_INVOICE_EMAIL_ON_CREATE !== "false"
}

/** One key per attempt: inline retries inside xeroRequest share it, later attempts get a new one. */
export function xeroAttemptIdempotencyKey(baseKey: string, now = Date.now()): string {
  return `${baseKey}-${now.toString(36)}`
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(isoDate)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export type CreateXeroInvoiceOptions = {
  replaceKey?: string
  invoiceId?: string
  skipEmail?: boolean
  preserveDealStage?: boolean
  allowPrepaid?: boolean
  markCrmPaid?: boolean
}

function pickInvoiceForXeroCreate(
  invoices: OrderInvoiceRow[],
  options?: CreateXeroInvoiceOptions,
): OrderInvoiceRow | undefined {
  if (options?.invoiceId) return invoices.find((row) => row.id === options.invoiceId)
  const issuable = invoices.find((row) => isInvoiceIssuable(row))
  if (issuable) return issuable
  const withXero = invoices.find((row) => row.xero_invoice_id)
  if (withXero) return withXero
  if (options?.allowPrepaid || options?.skipEmail) {
    return invoices.find((row) => !row.xero_invoice_id && row.status !== "cancelled")
  }
  return undefined
}

function formatXeroRaceLabel(input: {
  raceName?: string | null
  circuit?: string | null
  eventDate?: string | null
}): string | null {
  const rawName = input.raceName?.trim() || input.circuit?.trim()
  if (!rawName) return null

  const eventName = rawName.replace(/\s+Grand Prix$/i, " F1 GP")
  const year = input.eventDate?.trim().slice(0, 4)
  if (year && /^\d{4}$/.test(year) && !eventName.includes(year)) {
    return `${year} ${eventName}`
  }
  return eventName
}

function isAbuDhabiEvent(input: {
  raceId?: string | null
  raceName?: string | null
  circuit?: string | null
  country?: string | null
  countryCode?: string | null
}): boolean {
  return [input.raceId, input.raceName, input.circuit, input.country, input.countryCode]
    .some((value) => {
      const normalized = value?.trim().toLowerCase()
      return normalized === "uae" || normalized?.includes("abu dhabi") || normalized?.includes("abudhabi")
    })
}

const XERO_COUNTRY_ALIASES: Record<string, string> = {
  "kingdom of bahrain": "Bahrain",
  uae: "United Arab Emirates",
  "u.a.e.": "United Arab Emirates",
  "u.a.e": "United Arab Emirates",
  uk: "United Kingdom",
  "great britain": "United Kingdom",
  usa: "United States",
  "united states of america": "United States",
}

function sanitizeXeroCountry(country?: string | null): string | undefined {
  const raw = country?.trim()
  if (!raw) return undefined
  return XERO_COUNTRY_ALIASES[raw.toLowerCase()] ?? raw
}

function buildXeroAddresses(address?: XeroBillingAddress): Array<Record<string, string>> | undefined {
  const line1 = address?.line1?.trim()
  const line2 = address?.line2?.trim()
  const city = address?.city?.trim()
  const postcode = address?.postcode?.trim()
  const country = sanitizeXeroCountry(address?.country)
  if (!line1 && !line2 && !city && !postcode && !country) return undefined

  return [
    {
      AddressType: "POBOX",
      ...(line1 ? { AddressLine1: line1 } : {}),
      ...(line2 ? { AddressLine2: line2 } : {}),
      ...(city ? { City: city } : {}),
      ...(postcode ? { PostalCode: postcode } : {}),
      ...(country ? { Country: country } : {}),
    },
  ]
}

async function findOrCreateXeroContact(input: {
  name: string
  email: string
  phone?: string
  billingAddress?: XeroBillingAddress
}): Promise<string> {
  const email = input.email.trim().toLowerCase()
  const addresses = buildXeroAddresses(input.billingAddress)
  const where = encodeURIComponent(`EmailAddress=="${email}"`)
  const found = await xeroRequest<{ Contacts?: XeroContact[] }>(
    "GET",
    `/api.xro/2.0/Contacts?where=${where}`,
  )
  const existingId = found.Contacts?.[0]?.ContactID
  if (existingId) {
    if (addresses) {
      try {
        await xeroRequest("POST", "/api.xro/2.0/Contacts", {
          body: {
            Contacts: [
              {
                ContactID: existingId,
                Addresses: addresses,
              },
            ],
          },
        })
      } catch (error) {
        console.warn(
          "[xero] Contact address update skipped:",
          error instanceof Error ? error.message : error,
        )
      }
    }
    return existingId
  }

  const contactBody = {
    Name: input.name.trim() || email,
    EmailAddress: email,
    Phones: input.phone?.trim()
      ? [{ PhoneType: "DEFAULT", PhoneNumber: input.phone.trim() }]
      : undefined,
  }
  let created: { Contacts?: XeroContact[] }
  try {
    created = await xeroRequest<{ Contacts?: XeroContact[] }>("POST", "/api.xro/2.0/Contacts", {
      body: { Contacts: [{ ...contactBody, Addresses: addresses }] },
    })
  } catch (error) {
    if (!addresses) throw error
    console.warn(
      "[xero] Contact create with address failed, retrying without address:",
      error instanceof Error ? error.message : error,
    )
    created = await xeroRequest<{ Contacts?: XeroContact[] }>("POST", "/api.xro/2.0/Contacts", {
      body: { Contacts: [contactBody] },
    })
  }
  const id = created.Contacts?.[0]?.ContactID
  if (!id) throw new Error("Xero did not return a ContactID.")
  return id
}

/** Best-effort: attach Xero invoice PDF to the linked Salesforce Opportunity. */
async function syncInvoicePdfToSalesforce(orderId: string): Promise<void> {
  if (await isXeroRateLimitCooldownActive()) return
  if (xeroCallsUsedThisProcess() + 1 >= XERO_PROCESS_CALL_BUDGET) return

  const admin = createAdminClient()
  if (!admin) return

  const { data: order } = await admin
    .from("orders")
    .select("reference, salesforce_opportunity_id")
    .eq("id", orderId)
    .maybeSingle()
  const opportunityId = order?.salesforce_opportunity_id?.trim()
  if (!order || !opportunityId) return

  const invoices = await loadOrderInvoices(admin, orderId)
  const inv = invoices.find((row) => row.xero_invoice_id) ?? null
  if (!inv?.xero_invoice_id) return

  try {
    const pdf = await xeroFetchInvoicePdf(inv.xero_invoice_id)
    await attachInvoicePdfToOpportunity({
      opportunityId,
      orderReference: order.reference,
      xeroInvoiceNumber: inv.xero_invoice_number ?? null,
      pdf,
    })
  } catch (e) {
    console.warn(
      "[salesforce] Invoice PDF attach skipped:",
      e instanceof Error ? e.message : e,
    )
  }
}

async function loadDealInvoicePricedLines(
  admin: NonNullable<ReturnType<typeof createAdminClient>>,
  dealId: string,
  invoiceCurrency: string,
): Promise<{ lines: ReturnType<typeof dealLinesToXeroSourceLines>; fxRate: number | null } | null> {
  const [{ data: deal }, { data: rows, error }] = await Promise.all([
    admin
      .from("deals")
      .select("invoice_currency, invoice_fx_rate")
      .eq("id", dealId)
      .maybeSingle(),
    admin
      .from("deal_line_items")
      .select("package_id, quantity, unit_sale_price, invoice_unit_sale_price, sort_order, packages(name)")
      .eq("deal_id", dealId)
      .order("sort_order")
      .order("id"),
  ])
  if (error) throw new Error(error.message)
  if (!rows?.length) return null
  const currency = parseDealInvoiceCurrency(deal?.invoice_currency || invoiceCurrency)
  const fxRate = Number(deal?.invoice_fx_rate ?? 0) > 0 ? Number(deal?.invoice_fx_rate) : null
  return {
    fxRate,
    lines: dealLinesToXeroSourceLines(
      rows.map((row) => {
        const pkg = Array.isArray(row.packages) ? row.packages[0] : row.packages
        const packageName =
          pkg && typeof pkg === "object" && "name" in pkg
            ? String((pkg as { name?: string | null }).name || "Package")
            : "Package"
        const stored = row.invoice_unit_sale_price
        const invoiceUnitPrice =
          stored != null && Number.isFinite(Number(stored))
            ? Number(stored)
            : invoiceFromUsdAmount(Number(row.unit_sale_price ?? 0), currency, fxRate)
        return {
          packageId: String(row.package_id),
          description: packageName,
          quantity: Number(row.quantity ?? 0),
          invoiceUnitPrice,
        }
      }),
      currency,
    ),
  }
}

/**
 * Creates an ACCREC invoice in Xero for a portal order and marks portal invoice awaiting_payment.
 * Pass replaceKey after voiding the previous Xero invoice so Xero does not replay the original create.
 */
export async function createXeroInvoiceForOrder(
  orderId: string,
  options?: CreateXeroInvoiceOptions,
): Promise<{
  xeroInvoiceId: string
  xeroInvoiceNumber: string | null
}> {
  const admin = createAdminClient()
  if (!admin) throw new Error("Supabase service role is not configured.")

  const { data: order, error: orderErr } = await admin.from("orders").select("*").eq("id", orderId).maybeSingle()
  if (orderErr) throw new Error(orderErr.message)
  if (!order) throw new Error(`Order ${orderId} not found.`)

  if (!options?.allowPrepaid && (order.channel === "wix" || order.channel === "website")) {
    throw new Error("Prepaid checkout orders skip Xero invoice creation.")
  }

  let invoices = await loadOrderInvoices(admin, orderId)
  if (!invoices.length) throw new Error("Invoice row not found for order.")

  if (options?.replaceKey) {
    if (invoices.some((row) => row.status === "paid" || row.status === "delivered")) {
      throw new Error("Mark the invoice unpaid before replacing it.")
    }
    await voidXeroInvoiceForOrder(orderId)
    const { error: clearErr } = await admin
      .from("invoices")
      .update({
        xero_invoice_id: null,
        xero_invoice_number: null,
        xero_sync_status: "pending",
        xero_sync_error: null,
      })
      .eq("order_id", orderId)
      .neq("status", "cancelled")
    if (clearErr) throw new Error(clearErr.message)
    invoices = await loadOrderInvoices(admin, orderId)
  }

  const requested = pickInvoiceForXeroCreate(invoices, options)
  if (!requested) throw new Error("Invoice row not found for order.")
  const inv = requested as OrderInvoiceRow & Record<string, unknown>

  if (inv.xero_invoice_id && !options?.replaceKey) {
    if (order.deal_id && !options?.preserveDealStage) {
      const paid = allOrderInvoicesPaid(invoices)
      const aggregate = aggregateInvoiceStatus(invoices)
      await admin
        .from("deals")
        .update({
          stage: paid
            ? "paid_confirmed"
            : aggregate === "awaiting_invoice"
              ? "awaiting_invoice"
              : "awaiting_payment",
          next_action: paid
            ? "Hand over to fulfilment"
            : aggregate === "awaiting_invoice"
              ? "Authorise draft invoice in Xero"
              : "Await Xero payment",
          updated_at: new Date().toISOString(),
        })
        .eq("id", order.deal_id)
    }
    if (options?.markCrmPaid && inv.status !== "paid" && inv.status !== "delivered" && inv.status !== "cancelled") {
      await admin
        .from("invoices")
        .update({
          status: "paid",
          paid_at: new Date().toISOString(),
          cancellation_eligible_at: null,
        })
        .eq("id", inv.id)
    }
    await syncInvoicePdfToSalesforce(orderId)
    return { xeroInvoiceId: inv.xero_invoice_id, xeroInvoiceNumber: inv.xero_invoice_number ?? null }
  }

  const [
    { data: agent },
    { data: crmAccount },
    { data: crmContact },
    { data: nativeOrderLines, error: nativeLinesError },
  ] = await Promise.all([
    order.agent_profile_id
      ? admin
          .from("profiles")
          .select("company_name, full_name, email")
          .eq("id", order.agent_profile_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    order.crm_account_id
      ? admin
          .from("crm_accounts")
          .select(
            "name, email, phone, billing_address_line1, billing_address_line2, billing_city, billing_postcode, billing_country",
          )
          .eq("id", order.crm_account_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    order.crm_contact_id
      ? admin
          .from("crm_contacts")
          .select("full_name, email, phone")
          .eq("id", order.crm_contact_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    admin
      .from("order_line_items")
      .select("package_id, description, quantity, unit_price, line_total, currency, sort_order")
      .eq("order_id", orderId)
      .order("sort_order"),
  ])
  if (nativeLinesError) throw new Error(nativeLinesError.message)

  const packageIds = [
    ...new Set(
      (nativeOrderLines?.length
        ? nativeOrderLines.map((line) => String(line.package_id))
        : [String(order.package_id)]
      ).filter(Boolean),
    ),
  ]
  const { data: packageRows, error: packagesError } = await admin
    .from("packages")
    .select("id, name, circuit, race_id, event_date, country, country_code")
    .in("id", packageIds)
  if (packagesError) throw new Error(packagesError.message)
  const packageMap = new Map((packageRows ?? []).map((pkg) => [String(pkg.id), pkg]))
  const raceIds = [
    ...new Set((packageRows ?? []).map((pkg) => pkg.race_id).filter(Boolean).map(String)),
  ]
  const { data: raceRows, error: racesError } = raceIds.length
    ? await admin
        .from("races")
        .select("id, name, event_date, country, country_code")
        .in("id", raceIds)
    : { data: [], error: null }
  if (racesError) throw new Error(racesError.message)
  const raceMap = new Map((raceRows ?? []).map((race) => [String(race.id), race]))

  const billingEmail = (
    crmContact?.email ||
    crmAccount?.email ||
    agent?.email ||
    order.client_email ||
    ""
  ).trim().toLowerCase()
  if (!billingEmail) throw new Error("The billing account needs an email address before invoicing.")
  const billToName = (
    crmAccount?.name ||
    agent?.company_name ||
    agent?.full_name ||
    order.client_name ||
    billingEmail
  ).trim()
  const contactId = await findOrCreateXeroContact({
    name: billToName,
    email: billingEmail,
    phone: crmAccount?.phone || crmContact?.phone || order.client_phone,
    billingAddress: {
      line1: crmAccount?.billing_address_line1 || order.billing_address_line1,
      line2: crmAccount?.billing_address_line2 || order.billing_address_line2,
      city: crmAccount?.billing_city || order.billing_city,
      postcode: crmAccount?.billing_postcode || order.billing_postcode,
      country: crmAccount?.billing_country || order.billing_country,
    },
  })

  const today = new Date().toISOString().slice(0, 10)
  const dueDays = Number(process.env.XERO_INVOICE_DUE_DAYS ?? "7")
  const dueDate =
    typeof inv.due_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(inv.due_date)
      ? inv.due_date
      : addDays(today, Number.isFinite(dueDays) ? dueDays : 7)
  const installmentCount = Number(inv.installment_count ?? 1)
  const installmentIndex = Number(inv.installment_index ?? 1)
  const invoiceAmount = Number(inv.amount ?? order.total_amount)
  const invoiceReference = String(inv.reference || order.reference)
  const splitInvoice = installmentCount > 1

  const { accountCode, taxType } = await getXeroInvoiceLineDefaults()
  const invoiceCurrency = String(inv.currency || order.currency || "USD")
  let snapshotData: unknown = null
  let snapshotFxRate: number | null = null
  if (order.booking_form_id) {
    const { data: form } = await admin
      .from("booking_forms")
      .select("snapshot_data")
      .eq("id", order.booking_form_id)
      .maybeSingle()
    snapshotData = form?.snapshot_data ?? null
    const reporting =
      snapshotData && typeof snapshotData === "object" && !Array.isArray(snapshotData)
        ? (snapshotData as { reporting?: { fxRate?: number } }).reporting
        : null
    snapshotFxRate = reporting?.fxRate ?? null
  }
  const snapshotLines = bookingFormSnapshotInvoiceLines(snapshotData)
  const currenciesDiffer =
    invoiceCurrency.toUpperCase() !== String(order.currency || "USD").toUpperCase()
  const dealInvoiceLines =
    !snapshotLines?.length && currenciesDiffer && order.deal_id
      ? await loadDealInvoicePricedLines(admin, String(order.deal_id), invoiceCurrency)
      : null
  if (dealInvoiceLines?.fxRate && !snapshotFxRate) snapshotFxRate = dealInvoiceLines.fxRate
  const currencyCode = await resolveXeroInvoiceCurrency(invoiceCurrency)
  const currencyRate = await resolveXeroInvoiceCurrencyRate(invoiceCurrency, snapshotFxRate)
  const itemCode = await getXeroInvoiceItemCode()
  const autoAuthorise = xeroInvoiceAutoAuthorise()
  const useSnapshotLines = Boolean(snapshotLines && snapshotLines.length > 0 && currenciesDiffer)
  const useDealInvoiceLines = Boolean(dealInvoiceLines?.lines.length && currenciesDiffer)
  const sourceLines = useSnapshotLines && snapshotLines
    ? snapshotLines
    : useDealInvoiceLines && dealInvoiceLines
      ? dealInvoiceLines.lines
      : nativeOrderLines?.length
        ? nativeOrderLines
        : [
            {
              package_id: order.package_id,
              description: "",
              quantity: order.guests,
              unit_price: order.unit_price,
              line_total: order.total_amount,
              currency: order.currency,
              sort_order: 0,
            },
          ]
  const billedLines = splitInvoice
    ? scaleLineAmountsToTotal(
        sourceLines.map((line) => ({
          ...line,
          quantity: Number(line.quantity),
          unit_price: Number(line.unit_price),
          line_total: Number(line.line_total ?? Number(line.quantity) * Number(line.unit_price)),
        })),
        invoiceAmount,
      )
    : sourceLines
  const invoiceLines = billedLines.map((line) => {
    const pkg = packageMap.get(String(line.package_id))
    const race = pkg?.race_id ? raceMap.get(String(pkg.race_id)) : null
    const raceLabel = formatXeroRaceLabel({
      raceName: race?.name,
      circuit: pkg?.circuit,
      eventDate: race?.event_date ?? pkg?.event_date,
    })
    const packageName = pkg?.name ?? String(line.description || "Package")
    const baseDescription =
      String(line.description || "").trim() ||
      `${packageName}${raceLabel ? ` (${raceLabel})` : ""}`
    const installmentLabel = String(inv.installment_label ?? "").trim()
    const description = splitInvoice
      ? `${baseDescription} — Payment ${installmentIndex} of ${installmentCount}${installmentLabel ? ` (${installmentLabel})` : ` (${Number(inv.installment_percent ?? 0).toFixed(0)}%)`}`
      : baseDescription
    const abuDhabi = isAbuDhabiEvent({
      raceId: pkg?.race_id,
      raceName: race?.name,
      circuit: pkg?.circuit,
      country: race?.country ?? pkg?.country,
      countryCode: race?.country_code ?? pkg?.country_code,
    })
    return {
      description,
      packageName,
      quantity: Number(line.quantity),
      unitAmount: Number(line.unit_price),
      abuDhabi,
    }
  })
  const includesAbuDhabiTax = invoiceLines.some((line) => line.abuDhabi)
  const lineAmountTypes = includesAbuDhabiTax ? "Inclusive" : "Exclusive"
  const abuDhabiTaxType = includesAbuDhabiTax ? await getXeroAbuDhabiTaxType() : null
  if (includesAbuDhabiTax && !abuDhabiTaxType) {
    throw new Error(
      "Xero has no 5% revenue tax rate for Abu Dhabi invoices. Set XERO_ABU_DHABI_TAX_TYPE to a valid TaxType in this organisation.",
    )
  }
  const where = encodeURIComponent(`Reference=="${String(invoiceReference).replaceAll('"', '\\"')}"`)
  const existing = await xeroRequest<{ Invoices?: XeroInvoice[] }>(
    "GET",
    `/api.xro/2.0/Invoices?where=${where}`,
  )
  let xeroInv = existing.Invoices?.find(
    (candidate) => candidate.InvoiceID && !["DELETED", "VOIDED"].includes((candidate.Status ?? "").toUpperCase()),
  )
  if (!xeroInv) {
    const baseKey = options?.replaceKey
      ? `zk-invoice-${orderId}-r${options.replaceKey}${splitInvoice ? `-${inv.id}` : ""}`
      : splitInvoice
        ? `zk-invoice-${orderId}-${inv.id}`
        : `zk-invoice-${orderId}`
    const result = await xeroRequest<{ Invoices?: XeroInvoice[] }>(
      "POST",
      "/api.xro/2.0/Invoices",
      {
        // Xero replays the stored response for a reused key, including a 500 from an outage.
        // The Reference lookup above is what prevents duplicate invoices across attempts.
        idempotencyKey: xeroAttemptIdempotencyKey(baseKey),
        body: {
          Invoices: [
            {
              Type: "ACCREC",
              Contact: { ContactID: contactId },
              Date: today,
              DueDate: dueDate,
              Reference: invoiceReference,
              ...(currencyCode ? { CurrencyCode: currencyCode } : {}),
              ...(currencyRate ? { CurrencyRate: currencyRate } : {}),
              LineAmountTypes: lineAmountTypes,
              Status: autoAuthorise ? "AUTHORISED" : "DRAFT",
              ...(autoAuthorise && !options?.skipEmail ? { SentToContact: true } : {}),
              LineItems: invoiceLines.map((line) => {
                const lineItemCode = xeroInvoiceItemCodeForLine({
                  itemCode,
                  taxInclusive: line.abuDhabi,
                })
                return {
                  ...(lineItemCode ? { ItemCode: lineItemCode } : {}),
                  Description: line.description,
                  Quantity: line.quantity,
                  UnitAmount: line.unitAmount,
                  AccountCode: accountCode,
                  TaxType: line.abuDhabi ? abuDhabiTaxType : taxType,
                }
              }),
            },
          ],
        },
      },
    )
    xeroInv = result.Invoices?.[0]
  }
  if (!xeroInv?.InvoiceID) throw new Error("Xero did not return InvoiceID.")

  const issuedAt = new Date().toISOString()
  const xeroStatus = (xeroInv.Status ?? "").toUpperCase()
  const awaitingPayment = xeroStatus !== "DRAFT"
  const crmStatus = options?.markCrmPaid
    ? "paid"
    : awaitingPayment
      ? "awaiting_payment"
      : "awaiting_invoice"
  const { error: upErr } = await admin
    .from("invoices")
    .update({
      xero_invoice_id: xeroInv.InvoiceID,
      xero_invoice_number: xeroInv.InvoiceNumber ?? null,
      xero_sync_status: "synced",
      xero_synced_at: issuedAt,
      xero_sync_error: null,
      status: crmStatus,
      issued_at: issuedAt,
      due_date: dueDate,
      cancellation_eligible_at: options?.markCrmPaid ? null : addDays(dueDate, 28),
      ...(options?.markCrmPaid ? { paid_at: issuedAt } : {}),
      xero_amount_due: xeroInv.AmountDue ?? invoiceAmount,
      xero_amount_paid: xeroInv.AmountPaid ?? 0,
      xero_total: xeroInv.Total ?? invoiceAmount,
    })
    .eq("id", inv.id)
  if (upErr) throw new Error(upErr.message)

  if (order.deal_id && !options?.preserveDealStage) {
    const latest = await loadOrderInvoices(admin, orderId)
    const nextDue = earliestOpenInvoiceDueDate(latest) ?? dueDate
    await admin
      .from("deals")
      .update({
        stage: awaitingPayment ? "awaiting_payment" : "awaiting_invoice",
        next_action: awaitingPayment ? "Await Xero payment" : "Authorise draft invoice in Xero",
        next_action_due_at: `${nextDue}T00:00:00.000Z`,
        updated_at: issuedAt,
      })
      .eq("id", order.deal_id)
  }

  if (
    !options?.skipEmail &&
    xeroInvoiceEmailOnCreate() &&
    xeroInv.Status === "AUTHORISED" &&
    !inv.invoice_emailed_at
  ) {
    const packageName = invoiceLines.map((line) => line.packageName).join(", ")
    const extraCc = await loadDealClientCcEmails(admin, order.deal_id)
    const emailResult = await sendXeroInvoiceEmail({
      agentEmail: billingEmail,
      agentName: billToName,
      orderReference: order.reference,
      xeroInvoiceId: xeroInv.InvoiceID,
      xeroInvoiceNumber: xeroInv.InvoiceNumber ?? null,
      packageName,
      clientName: order.client_name,
      guests: invoiceLines.reduce((sum, line) => sum + line.quantity, 0),
      totalAmount: invoiceAmount,
      currency: invoiceCurrency,
      dueDate,
      extraCc,
    })
    if (!emailResult.ok) {
      console.warn(
        "[xero] Invoice email via Resend failed:",
        emailResult.error ?? emailResult.skipped ?? "unknown",
      )
      let fallbackSent = false
      try {
        await xeroRequest("POST", `/api.xro/2.0/Invoices/${xeroInv.InvoiceID}/Email`, { body: {} })
        fallbackSent = true
        console.warn("[xero] Fell back to Xero email API (no CC support).")
      } catch (e) {
        console.warn("[xero] Invoice email send skipped:", e instanceof Error ? e.message : e)
      }
      await admin
        .from("invoices")
        .update({
          invoice_emailed_at: fallbackSent ? issuedAt : null,
          invoice_email_error: fallbackSent
            ? null
            : emailResult.error ?? emailResult.skipped ?? "Invoice email failed.",
        })
        .eq("id", inv.id)
    } else {
      await admin
        .from("invoices")
        .update({ invoice_emailed_at: issuedAt, invoice_email_error: null })
        .eq("id", inv.id)
    }
  }

  await syncInvoicePdfToSalesforce(orderId)

  return {
    xeroInvoiceId: xeroInv.InvoiceID,
    xeroInvoiceNumber: xeroInv.InvoiceNumber ?? null,
  }
}

export async function resendXeroInvoiceForOrder(orderId: string): Promise<void> {
  const admin = createAdminClient()
  if (!admin) throw new Error("Supabase service role is not configured.")
  const [{ data: order, error: orderError }, invoices] =
    await Promise.all([
      admin.from("orders").select("*").eq("id", orderId).maybeSingle(),
      loadOrderInvoices(admin, orderId),
    ])
  if (orderError || !order) throw new Error(orderError?.message ?? "Order not found.")
  const invoice = invoices.find((row) => row.xero_invoice_id && row.status !== "cancelled") ?? invoices[0]
  if (!invoice) throw new Error("Invoice not found.")
  if (!invoice.xero_invoice_id) throw new Error("The Xero invoice has not been created yet.")
  if (invoice.status === "cancelled") throw new Error("A cancelled invoice cannot be resent.")

  const [{ data: account }, { data: contact }, { data: agent }, { data: lines }] =
    await Promise.all([
      order.crm_account_id
        ? admin.from("crm_accounts").select("name, email").eq("id", order.crm_account_id).maybeSingle()
        : Promise.resolve({ data: null }),
      order.crm_contact_id
        ? admin.from("crm_contacts").select("full_name, email").eq("id", order.crm_contact_id).maybeSingle()
        : Promise.resolve({ data: null }),
      order.agent_profile_id
        ? admin.from("profiles").select("company_name, full_name, email").eq("id", order.agent_profile_id).maybeSingle()
        : Promise.resolve({ data: null }),
      admin
        .from("order_line_items")
        .select("description, quantity")
        .eq("order_id", orderId)
        .order("sort_order"),
    ])
  const recipientEmail = contact?.email || account?.email || agent?.email || order.client_email
  if (!recipientEmail) throw new Error("The billing contact has no email address.")
  const recipientName =
    account?.name || agent?.company_name || agent?.full_name || contact?.full_name || order.client_name
  const packageName =
    lines?.map((line) => String(line.description)).filter(Boolean).join(", ") || "Package"
  const guests =
    lines?.reduce((sum, line) => sum + Number(line.quantity ?? 0), 0) || Number(order.guests)
  const extraCc = await loadDealClientCcEmails(admin, order.deal_id)
  const result = await sendXeroInvoiceEmail({
    agentEmail: recipientEmail,
    agentName: recipientName,
    orderReference: order.reference,
    xeroInvoiceId: invoice.xero_invoice_id,
    xeroInvoiceNumber: invoice.xero_invoice_number ?? null,
    packageName,
    clientName: order.client_name,
    guests,
    totalAmount: Number(invoice.amount ?? order.total_amount),
    currency: invoice.currency || order.currency,
    dueDate: invoice.due_date ?? new Date().toISOString().slice(0, 10),
    extraCc,
  })
  if (!result.ok) throw new Error(result.error ?? result.skipped ?? "Invoice email failed.")
  await admin
    .from("invoices")
    .update({
      invoice_emailed_at: new Date().toISOString(),
      invoice_email_error: null,
    })
    .eq("id", invoice.id)
}

function cancelledCrmSale(input: {
  invoiceStatus?: string | null
  orderStatus?: string | null
  dealStage?: string | null
}): boolean {
  return (
    input.invoiceStatus === "cancelled" ||
    input.orderStatus === "cancelled" ||
    input.dealStage === "cancelled" ||
    input.dealStage === "closed_lost"
  )
}

export async function reconcileXeroInvoiceForOrder(
  orderId: string,
  actorProfileId?: string | null,
  invoiceId?: string | null,
): Promise<string> {
  const admin = createAdminClient()
  if (!admin) throw new Error("Supabase service role is not configured.")
  const invoices = await loadOrderInvoices(admin, orderId)
  const invoice = invoiceId
    ? invoices.find((row) => row.id === invoiceId)
    : invoices.find((row) => row.xero_invoice_id) ?? invoices[0]
  if (!invoice) throw new Error("Invoice not found.")
  if (!invoice.xero_invoice_id) throw new Error("The Xero invoice has not been created yet.")
  const remote = await xeroRequest<{ Invoices?: XeroInvoice[] }>(
    "GET",
    `/api.xro/2.0/Invoices/${encodeURIComponent(invoice.xero_invoice_id)}`,
  )
  const status = (remote.Invoices?.[0]?.Status ?? "").toUpperCase()
  const { data: order, error: orderError } = await admin
    .from("orders")
    .select("deal_id, status")
    .eq("id", orderId)
    .maybeSingle()
  if (orderError) throw new Error(orderError.message)
  let dealStage: string | null = null
  if (order?.deal_id) {
    const { data: deal, error: dealError } = await admin
      .from("deals")
      .select("stage")
      .eq("id", order.deal_id)
      .maybeSingle()
    if (dealError) throw new Error(dealError.message)
    dealStage = deal?.stage ?? null
  }
  if (
    cancelledCrmSale({
      invoiceStatus: invoice.status,
      orderStatus: order?.status,
      dealStage,
    })
  ) {
    return status || "UNKNOWN"
  }
  if (status === "PAID") {
    await markPortalInvoicePaidFromXero(invoice.xero_invoice_id)
    if (actorProfileId) {
      await admin
        .from("invoices")
        .update({ reconciled_by: actorProfileId })
        .eq("id", invoice.id)
    }
  } else {
    const remoteInvoice = remote.Invoices?.[0]
    await admin
      .from("invoices")
      .update({
        ...(status === "AUTHORISED" ? { status: "awaiting_payment" } : {}),
        reconciled_at: new Date().toISOString(),
        reconciled_by: actorProfileId ?? null,
        xero_amount_due: remoteInvoice?.AmountDue ?? null,
        xero_amount_paid: remoteInvoice?.AmountPaid ?? null,
        xero_total: remoteInvoice?.Total ?? null,
        reconciliation_note: `${actorProfileId ? "Manual" : "Automated"} Xero reconciliation: ${status || "unknown"}`,
      })
      .eq("id", invoice.id)
    if (status === "AUTHORISED") {
      if (order?.deal_id && !allOrderInvoicesPaid(await loadOrderInvoices(admin, orderId))) {
        await admin
          .from("deals")
          .update({
            stage: "awaiting_payment",
            next_action: "Await Xero payment",
            updated_at: new Date().toISOString(),
          })
          .eq("id", order.deal_id)
        if (actorProfileId) {
          await admin.from("deal_activities").insert({
            deal_id: order.deal_id,
            actor_profile_id: actorProfileId,
            action: "invoice_reconciled",
            summary: `Reconciled Xero invoice status: ${status || "unknown"}`,
            metadata: { order_id: orderId, xero_invoice_id: invoice.xero_invoice_id },
          })
        }
      }
    }
  }
  return status || "UNKNOWN"
}

/** Void the current Xero invoice so a replacement can be created. Deal cancellation does not use this. */
export async function prepareXeroInvoiceReplacement(orderId: string): Promise<string> {
  const admin = createAdminClient()
  if (!admin) throw new Error("Supabase service role is not configured.")
  const invoices = await loadOrderInvoices(admin, orderId)
  if (!invoices.length) throw new Error("Invoice not found.")
  if (invoices.some((invoice) => invoice.status === "paid" || invoice.status === "delivered")) {
    throw new Error("Mark the invoice unpaid before replacing it.")
  }
  if (invoices.every((invoice) => invoice.status === "cancelled")) {
    throw new Error("A cancelled invoice cannot be replaced.")
  }
  await voidXeroInvoiceForOrder(orderId)
  const { error: clearErr } = await admin
    .from("invoices")
    .update({
      xero_invoice_id: null,
      xero_invoice_number: null,
      xero_sync_status: "pending",
      xero_sync_error: null,
      status: "awaiting_invoice",
    })
    .eq("order_id", orderId)
    .neq("status", "cancelled")
  if (clearErr) throw new Error(clearErr.message)
  return `${Date.now()}`
}

/** Voids the Xero invoice. Used only when replacing an invoice, not when a deal or order is cancelled. */
export async function voidXeroInvoiceForOrder(orderId: string): Promise<void> {
  const admin = createAdminClient()
  if (!admin) throw new Error("Supabase service role is not configured.")
  const invoices = await loadOrderInvoices(admin, orderId)
  if (!invoices.length) throw new Error("Invoice not found.")
  if (invoices.some((invoice) => invoice.status === "paid" || invoice.status === "delivered")) {
    throw new Error("A paid or delivered invoice cannot be voided.")
  }
  let lastXeroId: string | null = null
  for (const invoice of invoices) {
    if (!invoice.xero_invoice_id) continue
    lastXeroId = invoice.xero_invoice_id
    const remote = await xeroRequest<{ Invoices?: XeroInvoice[] }>(
      "GET",
      `/api.xro/2.0/Invoices/${encodeURIComponent(invoice.xero_invoice_id)}`,
    )
    const status = (remote.Invoices?.[0]?.Status ?? "").toUpperCase()
    if (status === "PAID") throw new Error("Xero reports this invoice as paid; it cannot be cancelled.")
    if (status !== "VOIDED" && status !== "DELETED") {
      await xeroRequest(
        "POST",
        `/api.xro/2.0/Invoices/${encodeURIComponent(invoice.xero_invoice_id)}`,
        {
          idempotencyKey: xeroAttemptIdempotencyKey(`zk-void-${orderId}-${invoice.xero_invoice_id}`),
          body: {
            Invoices: [{ InvoiceID: invoice.xero_invoice_id, Status: "VOIDED" }],
          },
        },
      )
    }
  }
  if (!lastXeroId) return
  const { error: confirmationError } = await admin
    .from("xero_void_confirmations")
    .upsert(
      {
        order_id: orderId,
        xero_invoice_id: lastXeroId,
        confirmed_at: new Date().toISOString(),
      },
      { onConflict: "order_id" },
    )
  if (confirmationError) {
    throw new Error(`Xero was voided, but local confirmation failed: ${confirmationError.message}`)
  }
}

/** Mark a portal or native-deal invoice paid when Xero shows PAID. */
export async function markPortalInvoicePaidFromXero(xeroInvoiceId: string): Promise<void> {
  const remote = await xeroRequest<{ Invoices?: XeroInvoice[] }>(
    "GET",
    `/api.xro/2.0/Invoices/${encodeURIComponent(xeroInvoiceId)}`,
  )
  const status = (remote.Invoices?.[0]?.Status ?? "").toUpperCase()
  if (status !== "PAID") return

  const admin = createAdminClient()
  if (!admin) throw new Error("Supabase service role is not configured.")

  const { data: inv, error } = await admin
    .from("invoices")
    .select("id, status, order_id, orders(status, deal_id)")
    .eq("xero_invoice_id", xeroInvoiceId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!inv) return

  if (inv.status === "paid" || inv.status === "delivered" || inv.status === "cancelled") return

  const orderRelation = inv.orders as
    | { deal_id?: string | null; status?: string | null }
    | { deal_id?: string | null; status?: string | null }[]
    | null
  const orderStatus = Array.isArray(orderRelation) ? orderRelation[0]?.status : orderRelation?.status
  const dealId = Array.isArray(orderRelation) ? orderRelation[0]?.deal_id : orderRelation?.deal_id
  if (orderStatus === "cancelled") return
  if (dealId) {
    const { data: deal, error: dealError } = await admin
      .from("deals")
      .select("stage")
      .eq("id", dealId)
      .maybeSingle()
    if (dealError) throw new Error(dealError.message)
    if (deal?.stage === "cancelled" || deal?.stage === "closed_lost") return
  }

  const { error: upErr } = await admin
    .from("invoices")
    .update({
      status: "paid",
      xero_amount_due: remote.Invoices?.[0]?.AmountDue ?? 0,
      xero_amount_paid: remote.Invoices?.[0]?.AmountPaid ?? remote.Invoices?.[0]?.Total ?? null,
      xero_total: remote.Invoices?.[0]?.Total ?? null,
      paid_at: new Date().toISOString(),
      reconciled_at: new Date().toISOString(),
      payment_reminder_error: null,
    })
    .eq("id", inv.id)
  if (upErr) throw new Error(upErr.message)

  if (inv.order_id) {
    const invoices = await loadOrderInvoices(admin, String(inv.order_id))
    const fullyPaid = allOrderInvoicesPaid(invoices)
    await admin.from("orders").update({ status: "confirmed" }).eq("id", inv.order_id)
    if (dealId && fullyPaid) {
      const paidAt = new Date().toISOString()
      await admin
        .from("deals")
        .update({
          stage: "paid_confirmed",
          next_action: "Hand over to fulfilment",
          next_action_due_at: paidAt,
          updated_at: paidAt,
        })
        .eq("id", dealId)
      await admin.from("deal_activities").insert({
        deal_id: dealId,
        action: "payment_confirmed",
        summary: "Xero confirmed the invoice as paid",
        metadata: { order_id: inv.order_id, xero_invoice_id: xeroInvoiceId },
      })
    } else if (dealId) {
      const nextDue = earliestOpenInvoiceDueDate(invoices)
      await admin
        .from("deals")
        .update({
          stage: "awaiting_payment",
          next_action: "Await remaining installment",
          next_action_due_at: nextDue ? `${nextDue}T00:00:00.000Z` : new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", dealId)
    }
    if (fullyPaid) {
      const enq = await enqueueOpportunityOutcomeServer(String(inv.order_id), "won")
      if (!enq.ok) console.warn("[xero webhook] Salesforce Closed Won not queued:", enq.message)
    }
  }
}
