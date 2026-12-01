import { enqueueInvoiceCreateServer } from "@/lib/integrations/enqueue-server"
import { drainOutboxNow, scheduleOutboxDrain } from "@/lib/integrations/schedule-drain"
import { isPrepaidCheckoutChannel } from "@/lib/orders/channel"
import { loadOrderInvoices } from "@/lib/invoices/order-invoices"
import { createAdminClient } from "@/lib/supabase/admin"
import {
  invoiceTotalFromLines,
  parseDealInvoiceCurrency,
  roundDealMoney,
  type DealInvoiceCurrency,
} from "@/lib/crm/deal-invoice-currency"
import { dealStageIsConfirmed, type DealStage } from "@/lib/crm/deal-types"

export const INTERNAL_XERO_INVOICE_OPTIONS = {
  skipEmail: true,
  preserveDealStage: true,
  markCrmPaid: true,
} as const

export type InternalPaidInvoiceResult = {
  orderId: string
  alreadyCreated: boolean
  warning?: string
}

type AdminClient = NonNullable<ReturnType<typeof createAdminClient>>

function uniqueViolation(error: { code?: string; message?: string } | null | undefined): boolean {
  const code = error?.code ?? ""
  const message = error?.message ?? ""
  return code === "23505" || /duplicate key|unique constraint/i.test(message)
}

function newOrderReference(): string {
  const year = new Date().getUTCFullYear()
  const token = crypto.randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()
  return `ZK-${year}-${token}`
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

export async function ensureInternalPaidDealInvoice(dealId: string): Promise<InternalPaidInvoiceResult> {
  const admin = createAdminClient()
  if (!admin) throw new Error("Supabase service role is not configured.")

  const { data: deal, error: dealError } = await admin
    .from("deals")
    .select(
      "id, reference, stage, order_id, account_id, primary_contact_id, currency, total_amount, invoice_currency, invoice_fx_rate, invoice_total_amount",
    )
    .eq("id", dealId)
    .maybeSingle()
  if (dealError) throw new Error(dealError.message)
  if (!deal) throw new Error("Deal not found.")
  if (!dealStageIsConfirmed(deal.stage as DealStage)) {
    throw new Error("Internal invoices can only be created for paid or fulfilled deals.")
  }

  let orderId = typeof deal.order_id === "string" && deal.order_id ? deal.order_id : null
  if (!orderId) {
    orderId = await createOrderFromPaidDeal(admin, deal)
  }

  const { data: order, error: orderError } = await admin
    .from("orders")
    .select("id, reference, channel, total_amount, currency")
    .eq("id", orderId)
    .maybeSingle()
  if (orderError) throw new Error(orderError.message)
  if (!order) throw new Error("Order not found for this deal.")

  const invoices = await loadOrderInvoices(admin, orderId)
  if (invoices.some((invoice) => invoice.xero_invoice_id)) {
    return { orderId, alreadyCreated: true }
  }
  if (!invoices.length) {
    await insertInvoiceRow(admin, {
      orderId,
      reference: String(order.reference),
      amount: invoiceAmountForDeal(deal),
      currency: parseDealInvoiceCurrency(deal.invoice_currency || deal.currency),
    })
  }

  const queued = await enqueueInvoiceCreateServer(orderId, {
    retry: true,
    ...INTERNAL_XERO_INVOICE_OPTIONS,
    allowPrepaid: isPrepaidCheckoutChannel(String(order.channel ?? "")),
  })
  if (!queued.ok) {
    return { orderId, alreadyCreated: false, warning: queued.message }
  }

  let drainWarning: string | undefined
  try {
    const drain = await drainOutboxNow({ orderId, maxRounds: 20 })
    if (drain.failed > 0) {
      drainWarning = drain.failures?.[0]?.error ?? "Xero invoice creation failed. Retry from the deal."
    } else if (drain.skipped && drain.message) {
      scheduleOutboxDrain({ orderId, maxRounds: 20 })
      drainWarning = drain.message
    }
  } catch (error) {
    scheduleOutboxDrain({ orderId, maxRounds: 20 })
    drainWarning = error instanceof Error ? error.message : "Xero invoice drain failed."
  }

  const latest = await loadOrderInvoices(admin, orderId)
  if (!latest.some((invoice) => invoice.xero_invoice_id) && !drainWarning) {
    drainWarning = "Xero invoice creation queued. Refresh the deal if the number does not appear."
  }

  if (!drainWarning && latest.some((invoice) => invoice.xero_invoice_id)) {
    await admin.from("deal_activities").insert({
      deal_id: dealId,
      action: "internal_invoice_created",
      summary: "Created Xero invoice for accounts. It was not emailed to the client.",
      metadata: { order_id: orderId, internal: true },
    })
  }

  return {
    orderId,
    alreadyCreated: false,
    warning: drainWarning,
  }
}

function invoiceAmountForDeal(deal: {
  invoice_currency?: string | null
  invoice_total_amount?: number | null
  total_amount?: number | null
  currency?: string | null
}): number {
  const currency = parseDealInvoiceCurrency(deal.invoice_currency || deal.currency)
  const invoiceTotal = Number(deal.invoice_total_amount ?? 0)
  if (currency !== "USD" && invoiceTotal > 0) return roundDealMoney(invoiceTotal)
  return roundDealMoney(Number(deal.total_amount ?? 0))
}

async function createOrderFromPaidDeal(
  admin: AdminClient,
  deal: {
    id: string
    account_id: string | null
    primary_contact_id: string | null
    currency: string | null
    total_amount: number | null
    invoice_currency?: string | null
    invoice_fx_rate?: number | null
    invoice_total_amount?: number | null
  },
): Promise<string> {
  if (!deal.account_id || !deal.primary_contact_id) {
    throw new Error("This deal needs a billing account and primary contact before a Xero invoice can be created.")
  }

  const [{ data: account, error: accountError }, { data: contact, error: contactError }, { data: lines, error: lineError }] =
    await Promise.all([
      admin
        .from("crm_accounts")
        .select(
          "id, name, email, phone, billing_address_line1, billing_address_line2, billing_city, billing_postcode, billing_country",
        )
        .eq("id", deal.account_id)
        .maybeSingle(),
      admin
        .from("crm_contacts")
        .select("id, full_name, email, phone")
        .eq("id", deal.primary_contact_id)
        .maybeSingle(),
      admin
        .from("deal_line_items")
        .select(
          "id, package_id, quantity, unit_sale_price, invoice_unit_sale_price, sourcing_mode, supplier_id, expected_unit_cost, sort_order, packages(name)",
        )
        .eq("deal_id", deal.id)
        .order("sort_order")
        .order("id"),
    ])
  if (accountError) throw new Error(accountError.message)
  if (contactError) throw new Error(contactError.message)
  if (lineError) throw new Error(lineError.message)
  if (!account || !contact) throw new Error("The billing account or primary contact is missing.")

  const billingEmail = text(contact.email) || text(account.email)
  if (!billingEmail) {
    throw new Error("Add a billing email on the account or contact before creating a Xero invoice.")
  }
  if (!lines?.length) throw new Error("This deal has no products to invoice.")

  const guests = lines.reduce((sum, line) => sum + Math.max(0, Number(line.quantity ?? 0)), 0)
  if (guests <= 0) throw new Error("This deal has no products to invoice.")

  const orderCurrency = (text(deal.currency) || "USD").toUpperCase()
  const orderTotal = roundDealMoney(Number(deal.total_amount ?? 0))
  const invoiceCurrency = parseDealInvoiceCurrency(deal.invoice_currency || deal.currency)
  const invoiceTotal = invoiceAmountFromLines(lines, invoiceCurrency, Number(deal.invoice_total_amount ?? 0), orderTotal)
  const primaryPackageId = String(lines[0]?.package_id ?? "")
  if (!primaryPackageId) throw new Error("This deal has no products to invoice.")

  const orderId = await insertOrderRow(admin, {
    dealId: deal.id,
    accountId: account.id,
    contactId: contact.id,
    packageId: primaryPackageId,
    guests,
    unitPrice: guests > 0 ? roundDealMoney(orderTotal / guests) : 0,
    totalAmount: orderTotal,
    currency: orderCurrency,
    clientName: text(contact.full_name) || text(account.name) || billingEmail,
    clientEmail: billingEmail.toLowerCase(),
    clientPhone: text(contact.phone) || text(account.phone),
    billing: {
      line1: text(account.billing_address_line1),
      line2: text(account.billing_address_line2),
      city: text(account.billing_city),
      postcode: text(account.billing_postcode),
      country: text(account.billing_country),
    },
  })

  const existingLines = await admin
    .from("order_line_items")
    .select("id")
    .eq("order_id", orderId)
    .limit(1)
  if (!existingLines.data?.length) {
    const { error: insertLinesError } = await admin.from("order_line_items").insert(
      lines.map((line, index) => {
        const quantity = Math.max(0, Number(line.quantity ?? 0))
        const unitPrice = Number(line.unit_sale_price ?? 0)
        const pkg = Array.isArray(line.packages) ? line.packages[0] : line.packages
        const packageName =
          pkg && typeof pkg === "object" && "name" in pkg ? text((pkg as { name?: string | null }).name) : ""
        return {
          order_id: orderId,
          deal_line_item_id: line.id,
          package_id: String(line.package_id),
          description: packageName || "Package",
          quantity,
          unit_price: unitPrice,
          line_total: roundDealMoney(unitPrice * quantity),
          currency: orderCurrency,
          sort_order: Number(line.sort_order ?? index),
          sourcing_mode: line.sourcing_mode ?? "owned",
          supplier_id: line.supplier_id ?? null,
          expected_unit_cost: line.expected_unit_cost ?? null,
        }
      }),
    )
    if (insertLinesError) throw new Error(insertLinesError.message)
  }

  await insertInvoiceRow(admin, {
    orderId,
    reference: await orderReference(admin, orderId),
    amount: invoiceTotal,
    currency: invoiceCurrency,
  })

  const now = new Date().toISOString()
  await admin.from("deals").update({ order_id: orderId, updated_at: now }).eq("id", deal.id).is("order_id", null)
  await admin.from("deal_activities").insert({
    deal_id: deal.id,
    action: "internal_invoice_order_created",
    summary: "Created a portal order so a Xero invoice can be issued for accounts.",
    metadata: { order_id: orderId, internal: true },
  })

  return orderId
}

function invoiceAmountFromLines(
  lines: Array<{ quantity?: number | null; invoice_unit_sale_price?: number | null }>,
  invoiceCurrency: DealInvoiceCurrency,
  storedInvoiceTotal: number,
  usdTotal: number,
): number {
  if (storedInvoiceTotal > 0) return roundDealMoney(storedInvoiceTotal)
  if (invoiceCurrency === "USD") return roundDealMoney(usdTotal)
  const fromLines = invoiceTotalFromLines(
    lines.map((line) => ({
      quantity: Number(line.quantity ?? 0),
      invoiceUnitPrice: Number(line.invoice_unit_sale_price ?? 0),
    })),
  )
  return fromLines > 0 ? fromLines : roundDealMoney(usdTotal)
}

async function insertOrderRow(
  admin: AdminClient,
  input: {
    dealId: string
    accountId: string
    contactId: string
    packageId: string
    guests: number
    unitPrice: number
    totalAmount: number
    currency: string
    clientName: string
    clientEmail: string
    clientPhone: string
    billing: { line1: string; line2: string; city: string; postcode: string; country: string }
  },
): Promise<string> {
  const { data: existing } = await admin.from("orders").select("id").eq("deal_id", input.dealId).maybeSingle()
  if (existing?.id) return String(existing.id)

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const reference = newOrderReference()
    const { data, error } = await admin
      .from("orders")
      .insert({
        reference,
        agent_profile_id: null,
        package_id: input.packageId,
        status: "confirmed",
        guests: input.guests,
        unit_price: input.unitPrice,
        total_amount: input.totalAmount,
        currency: input.currency,
        client_name: input.clientName,
        client_email: input.clientEmail,
        client_phone: input.clientPhone,
        client_nationality: "",
        shipping_address_line1: input.billing.line1,
        shipping_address_line2: input.billing.line2,
        shipping_city: input.billing.city,
        shipping_postcode: input.billing.postcode,
        shipping_country: input.billing.country,
        billing_address_line1: input.billing.line1,
        billing_address_line2: input.billing.line2,
        billing_city: input.billing.city,
        billing_postcode: input.billing.postcode,
        billing_country: input.billing.country,
        channel: "native_deal",
        salesforce_sync_status: "skipped",
        crm_account_id: input.accountId,
        crm_contact_id: input.contactId,
        deal_id: input.dealId,
      })
      .select("id")
      .single()
    if (!error && data?.id) return String(data.id)
    if (uniqueViolation(error)) {
      const { data: raced } = await admin.from("orders").select("id").eq("deal_id", input.dealId).maybeSingle()
      if (raced?.id) return String(raced.id)
      continue
    }
    throw new Error(error?.message ?? "Could not create an order for this invoice.")
  }

  const { data: raced } = await admin.from("orders").select("id").eq("deal_id", input.dealId).maybeSingle()
  if (raced?.id) return String(raced.id)
  throw new Error("Could not create an order for this invoice.")
}

async function orderReference(admin: AdminClient, orderId: string): Promise<string> {
  const { data } = await admin.from("orders").select("reference").eq("id", orderId).maybeSingle()
  return String(data?.reference ?? newOrderReference())
}

async function insertInvoiceRow(
  admin: AdminClient,
  input: { orderId: string; reference: string; amount: number; currency: string },
): Promise<void> {
  const existing = await loadOrderInvoices(admin, input.orderId)
  if (existing.length) return
  const today = new Date().toISOString().slice(0, 10)
  const { error } = await admin.from("invoices").insert({
    order_id: input.orderId,
    reference: input.reference,
    amount: input.amount,
    currency: input.currency,
    status: "awaiting_invoice",
    issued_at: null,
    due_date: today,
  })
  if (error && !uniqueViolation(error)) throw new Error(error.message)
}
