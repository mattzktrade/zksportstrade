import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import {
  dealCanCreateInternalXeroInvoice,
  dealConfirmedOffPlatform,
  dealHidesInternalInvoiceResend,
} from "../lib/crm/deal-types"
import { dealLinesToXeroSourceLines } from "../lib/crm/deal-invoice-currency"

test("internal Xero invoice is offered only for paid deals without a Xero invoice", () => {
  assert.equal(
    dealCanCreateInternalXeroInvoice({ stage: "paid_confirmed", xero_invoice_id: null }),
    true,
  )
  assert.equal(
    dealCanCreateInternalXeroInvoice({ stage: "in_fulfilment", xero_invoice_id: null }),
    true,
  )
  assert.equal(
    dealCanCreateInternalXeroInvoice({ stage: "fulfilled", xero_invoice_id: null }),
    true,
  )
  assert.equal(
    dealCanCreateInternalXeroInvoice({ stage: "awaiting_payment", xero_invoice_id: null }),
    false,
  )
  assert.equal(
    dealCanCreateInternalXeroInvoice({ stage: "proposal", xero_invoice_id: null }),
    false,
  )
  assert.equal(
    dealCanCreateInternalXeroInvoice({ stage: "paid_confirmed", xero_invoice_id: "inv-1" }),
    false,
  )
  assert.equal(
    dealConfirmedOffPlatform({ order_id: null, stage: "paid_confirmed" }),
    true,
  )
})

test("Resend is hidden on paid internal invoices that were never emailed", () => {
  assert.equal(
    dealHidesInternalInvoiceResend({
      stage: "paid_confirmed",
      xero_invoice_id: "inv-1",
      invoice_emailed_at: null,
    }),
    true,
  )
  assert.equal(
    dealHidesInternalInvoiceResend({
      stage: "paid_confirmed",
      xero_invoice_id: "inv-1",
      invoice_emailed_at: "2026-12-01T00:00:00.000Z",
    }),
    false,
  )
  assert.equal(
    dealHidesInternalInvoiceResend({
      stage: "awaiting_payment",
      xero_invoice_id: "inv-1",
      invoice_emailed_at: null,
    }),
    false,
  )
})

test("deal invoice unit prices become Xero lines when currency is not USD", () => {
  const lines = dealLinesToXeroSourceLines(
    [
      {
        packageId: "pkg-1",
        description: "Friday Skybridge Terrace",
        quantity: 1,
        invoiceUnitPrice: 650,
      },
    ],
    "AED",
  )
  assert.equal(lines.length, 1)
  assert.equal(lines[0]?.unit_price, 650)
  assert.equal(lines[0]?.line_total, 650)
  assert.equal(lines[0]?.currency, "AED")
  assert.equal(lines[0]?.package_id, "pkg-1")
})

test("internal paid invoice path is isolated from signed-deal automation and client email", () => {
  const helper = readFileSync("lib/crm/internal-paid-invoice.ts", "utf8")
  assert.doesNotMatch(helper, /ensureNativeDealOrderAndInvoice/)
  assert.doesNotMatch(helper, /admin_create_order_from_signed_deal/)
  assert.doesNotMatch(helper, /syncBookingFormDealInventory/)
  assert.doesNotMatch(helper, /enqueueOrderPlacedServer/)
  assert.match(helper, /channel: "native_deal"/)
  assert.match(helper, /salesforce_sync_status: "skipped"/)
  assert.match(helper, /agent_profile_id: null/)
  assert.match(helper, /skipEmail: true/)
  assert.match(helper, /preserveDealStage: true/)
  assert.match(helper, /markCrmPaid: true/)
  assert.match(helper, /allowPrepaid: isPrepaidCheckoutChannel/)
  assert.doesNotMatch(helper, /stage: "awaiting_invoice"/)
  assert.doesNotMatch(helper, /stage: "awaiting_payment"/)

  const actions = readFileSync("app/(admin)/admin/deals/deal-finance-actions.ts", "utf8")
  const internalStart = actions.indexOf("export async function createInternalPaidDealInvoice")
  const retryStart = actions.indexOf("export async function retryNativeDealInvoice")
  const internal = actions.slice(internalStart, retryStart)
  assert.match(internal, /ensureInternalPaidDealInvoice/)
  assert.doesNotMatch(internal, /ensureNativeDealOrderAndInvoice/)

  const panel = readFileSync("app/(admin)/admin/deals/deal-finance-panel.tsx", "utf8")
  assert.match(panel, /Create Xero invoice/)
  assert.match(panel, /It will not be emailed to the client/)
  assert.match(panel, /createInternalPaidDealInvoice/)
  assert.match(panel, /dealCanCreateInternalXeroInvoice/)
  assert.match(panel, /dealHidesInternalInvoiceResend/)
  assert.match(panel, /Create order &amp; queue invoice/)

  const xero = readFileSync("lib/integrations/xero/invoices.ts", "utf8")
  assert.match(xero, /skipEmail/)
  assert.match(xero, /preserveDealStage/)
  assert.match(xero, /allowPrepaid/)
  assert.match(xero, /markCrmPaid/)
  assert.match(xero, /autoAuthorise && !options\?\.skipEmail/)
  assert.match(xero, /Prepaid checkout orders skip Xero invoice creation/)
  assert.match(xero, /!options\?\.allowPrepaid && \(order\.channel === "wix" \|\| order\.channel === "website"\)/)
  assert.match(xero, /if \(order\.deal_id && !options\?\.preserveDealStage\)/)
  assert.match(xero, /!options\?\.skipEmail &&/)
  assert.match(xero, /xeroInvoiceEmailOnCreate\(\)/)
  assert.match(xero, /loadDealInvoicePricedLines/)
  assert.match(xero, /dealLinesToXeroSourceLines/)

  const enqueue = readFileSync("lib/integrations/enqueue-server.ts", "utf8")
  assert.match(enqueue, /skip_email: true/)
  assert.match(enqueue, /preserve_deal_stage: true/)
  assert.match(enqueue, /allow_prepaid: true/)
  assert.match(enqueue, /mark_crm_paid: true/)

  const outbox = readFileSync("lib/integrations/process-outbox.ts", "utf8")
  assert.match(outbox, /skip_email === true/)
  assert.match(outbox, /preserve_deal_stage === true/)
  assert.match(outbox, /allow_prepaid === true/)
  assert.match(outbox, /mark_crm_paid === true/)

  const help = readFileSync("lib/admin/help-guide.ts", "utf8")
  assert.match(help, /create a Xero invoice from the deal for accounts/)
  assert.doesNotMatch(help, /Do not try to invoice them again/)
})
