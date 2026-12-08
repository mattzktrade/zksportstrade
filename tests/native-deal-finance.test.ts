import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { cancellationEligibleDate, daysOverdue, shouldLoadDealOrderFinance } from "../lib/crm/deal-finance"
import {
  isMissingOrderCancelPrepareFunction,
  shouldUseAppOrderCancelFallback,
  shouldUseRestatementSafeOrderCancel,
} from "../lib/inventory/cancel-order-stock"
import { DEFAULT_FINANCE_CC, DEFAULT_BOOKINGS_CC, DEFAULT_OPERATIONS_CC, NEVER_CC_ADDRESSES, getInvoiceFinanceCc, getBookingConfirmationCc, getOperationsEmailCc, invoiceEmailCc } from "../lib/email/config"
import { invoiceDisplayStatus, pickPreferredInvoice } from "../lib/invoices/status"

test("deal lists can attach stored invoices without calling Xero", () => {
  assert.equal(shouldLoadDealOrderFinance({ summary: true }), false)
  assert.equal(shouldLoadDealOrderFinance({ summary: true, includeFinance: true }), true)
  assert.equal(shouldLoadDealOrderFinance({}), true)
  const page = readFileSync("app/(admin)/admin/deals/board-actions.ts", "utf8")
  assert.match(page, /getDealListRows\(\{ stages: DEAL_BOARD_STAGES, summary: true \}\)/)
  assert.match(page, /getDealListRows\(\{ ids: \[selectedId\] \}\)/)
  assert.doesNotMatch(page, /includeFinance: true/)
  const deals = readFileSync("lib/crm/deals.ts", "utf8")
  assert.match(deals, /loadOrderFinance/)
  assert.doesNotMatch(deals, /xeroRequest|createXeroInvoiceForOrder/)
})

test("native invoice cancellation becomes eligible 28 days after due date", () => {
  assert.equal(cancellationEligibleDate("2026-08-01"), "2026-08-29")
  assert.equal(daysOverdue("2026-08-01", new Date("2026-08-29T12:00:00.000Z")), 28)
})

test("invoice emails only CC finance", () => {
  const previousInvoiceCc = process.env.XERO_INVOICE_CC
  const previousOrderCc = process.env.ORDER_CONFIRMATION_CC
  process.env.XERO_INVOICE_CC = "matt@zk-sports.com, accounts@zk-sports.com"
  process.env.ORDER_CONFIRMATION_CC = "matt@zk-sports.com"
  try {
    assert.deepEqual(getInvoiceFinanceCc("agent@example.com"), [DEFAULT_FINANCE_CC])
    assert.deepEqual(getInvoiceFinanceCc(DEFAULT_FINANCE_CC), [])
    assert.deepEqual(getInvoiceFinanceCc("matt@zk-sports.com"), [DEFAULT_FINANCE_CC])
    assert.deepEqual(invoiceEmailCc("agent@example.com"), [DEFAULT_FINANCE_CC])
    assert.deepEqual(invoiceEmailCc("agent@example.com", ["ops@agency.com", "agent@example.com", DEFAULT_FINANCE_CC]), [
      "ops@agency.com",
      DEFAULT_FINANCE_CC,
    ])
    assert.equal(NEVER_CC_ADDRESSES.has("matt@zk-sports.com"), true)
  } finally {
    if (previousInvoiceCc === undefined) delete process.env.XERO_INVOICE_CC
    else process.env.XERO_INVOICE_CC = previousInvoiceCc
    if (previousOrderCc === undefined) delete process.env.ORDER_CONFIRMATION_CC
    else process.env.ORDER_CONFIRMATION_CC = previousOrderCc
  }
  const configSource = readFileSync("lib/email/config.ts", "utf8")
  assert.doesNotMatch(configSource, /process\.env\.XERO_INVOICE_CC/)
  assert.doesNotMatch(configSource, /process\.env\.ORDER_CONFIRMATION_CC/)
  const invoiceSource = readFileSync("lib/email/send-xero-invoice.ts", "utf8")
  assert.match(invoiceSource, /invoiceEmailCc\(p\.agentEmail, p\.extraCc\)/)
  const xeroSource = readFileSync("lib/integrations/xero/invoices.ts", "utf8")
  assert.match(xeroSource, /loadDealClientCcEmails/)
  assert.match(xeroSource, /extraCc/)
})

test("booking confirmations CC bookings and operations emails CC Jenny", () => {
  assert.equal(DEFAULT_BOOKINGS_CC, "bookings@zk-sports.com")
  assert.equal(DEFAULT_OPERATIONS_CC, "jenny@zk-sports.com")
  assert.deepEqual(getBookingConfirmationCc("agent@example.com"), [DEFAULT_BOOKINGS_CC])
  assert.deepEqual(getBookingConfirmationCc(DEFAULT_BOOKINGS_CC), [])
  assert.deepEqual(getOperationsEmailCc("client@example.com"), [DEFAULT_OPERATIONS_CC])
  assert.deepEqual(getOperationsEmailCc(DEFAULT_OPERATIONS_CC), [])
})

test("cancelling a deal leaves the Xero invoice for finance", () => {
  const actions = readFileSync("app/(admin)/admin/deals/deal-finance-actions.ts", "utf8")
  const cancelStart = actions.indexOf("export async function cancelNativeDealOrder")
  const cancelEnd = actions.indexOf("export async function markFinanceRowPaid")
  const cancel = actions.slice(cancelStart, cancelEnd)
  assert.equal(cancel.includes("voidXeroInvoiceForOrder"), false)
  assert.match(cancel, /p_xero_void_confirmed: false/)
  assert.match(cancel, /The Xero invoice was left for finance/)

  const migration = readFileSync(
    "supabase/migrations/20261014100000_cancel_leaves_xero_invoice.sql",
    "utf8",
  )
  assert.match(migration, /drop trigger if exists native_order_xero_void_confirmation_trg/)
  assert.doesNotMatch(migration, /xero_invoice_must_be_voided_first/)
  assert.match(migration, /paid_or_delivered_order_cannot_be_cancelled/)
  assert.match(migration, /xero_invoice_left_for_finance/)
  assert.match(migration, /status not in \('paid', 'delivered', 'cancelled'\)/)
  assert.match(migration, /inventory_prepare_order_cancel_release/)

  const restoreHelper = readFileSync(
    "supabase/migrations/20261019100000_restore_inventory_prepare_order_cancel_release.sql",
    "utf8",
  )
  assert.match(restoreHelper, /create or replace function public\.inventory_prepare_order_cancel_release/)
  assert.match(restoreHelper, /tickets_or_delivery_block_cancellation/)
  assert.match(restoreHelper, /lock_state = 'mutable'/)
  assert.doesNotMatch(restoreHelper, /xero_invoice_must_be_voided_first/)
  assert.match(actions, /shouldUseAppOrderCancelFallback/)

  const missingHelper =
    "function public.inventory_prepare_order_cancel_release(uuid) does not exist"
  assert.equal(isMissingOrderCancelPrepareFunction(missingHelper), true)
  assert.equal(shouldUseAppOrderCancelFallback(missingHelper), true)
  assert.equal(shouldUseRestatementSafeOrderCancel(missingHelper), false)
  assert.equal(shouldUseAppOrderCancelFallback("paid_or_delivered_order_cannot_be_cancelled"), false)

  const xero = readFileSync("lib/integrations/xero/invoices.ts", "utf8")
  assert.match(xero, /function cancelledCrmSale/)
  assert.match(xero, /Deal cancellation does not use this/)
  const paidStart = xero.indexOf("export async function markPortalInvoicePaidFromXero")
  const paid = xero.slice(paidStart)
  assert.match(paid, /inv\.status === "cancelled"/)
  assert.match(paid, /orderStatus === "cancelled"/)
  assert.match(paid, /deal\?\.stage === "cancelled"/)
})

test("agent My Bookings prefers a delivered invoice over a paid one", () => {
  const chosen = pickPreferredInvoice([
    { status: "paid" },
    { status: "delivered" },
    { status: "awaiting_payment" },
  ])
  assert.equal(chosen?.status, "delivered")
  assert.equal(invoiceDisplayStatus("delivered"), "delivered")
  assert.equal(invoiceDisplayStatus("paid"), "paid")
})

