import assert from "node:assert/strict"
import test from "node:test"
import {
  allowedDealTransitions,
  canTransitionDeal,
  dealStageFromOperations,
  HAPPY_PATH_STAGES,
  nextActionForDealStage,
} from "../lib/crm/deal-workflow"
import {
  canonicalDealStage,
  DEAL_NEXT_ACTION_OPTIONS,
  DEAL_STAGE_LABELS,
  DEAL_STAGES,
  dealCanCreateInternalXeroInvoice,
  dealConfirmedOffPlatform,
  dealHidesInternalInvoiceResend,
  dealStageCountsAsSold,
  dealStageHasSignedBookingForm,
  dealStageHoldsPurchasedStock,
  dealStageIsConfirmed,
  dealStageIsOpenPipeline,
  dealStageIsUnsignedPipeline,
  dealStageReservesSellable,
} from "../lib/crm/deal-types"

test("changing a deal stage suggests a matching next action from the combobox list", () => {
  assert.equal(nextActionForDealStage("awaiting_payment"), "Follow up payment")
  assert.equal(nextActionForDealStage("paid_confirmed"), "Hand over to fulfilment")
  assert.equal(nextActionForDealStage("in_fulfilment"), "Complete fulfilment")
  assert.equal(nextActionForDealStage("fulfilled"), "No action — closed")
  assert.equal(nextActionForDealStage("booking_form_sent"), "Chase client signature")
  for (const stage of DEAL_STAGES) {
    assert.ok(
      (DEAL_NEXT_ACTION_OPTIONS as readonly string[]).includes(nextActionForDealStage(stage)),
      `${stage} next action must be a selectable option`,
    )
  }
})

test("deal workflow allows jumping to any valid stage", () => {
  assert.equal(canTransitionDeal("draft", "proposal"), true)
  assert.equal(canTransitionDeal("draft", "paid_confirmed"), true)
  assert.equal(canTransitionDeal("proposal", "fulfilled"), true)
  assert.equal(canTransitionDeal("proposal", "signed"), true)
  assert.equal(canTransitionDeal("awaiting_client_signature", "awaiting_payment"), true)
  assert.equal(canTransitionDeal("paid_confirmed", "fulfilled"), true)
  assert.equal(canTransitionDeal("fulfilled", "draft"), true)
})

test("open deals can close and closed deals can be reopened", () => {
  assert.ok(allowedDealTransitions("proposal").includes("closed_lost"))
  assert.ok(allowedDealTransitions("proposal").includes("cancelled"))
  assert.ok(allowedDealTransitions("proposal").includes("paid_confirmed"))
  assert.ok(allowedDealTransitions("closed_lost").includes("draft"))
  assert.ok(allowedDealTransitions("fulfilled").includes("paid_confirmed"))
})

test("deal stage labels match the sales pipeline language", () => {
  assert.equal(DEAL_STAGE_LABELS.proposal, "Price sent")
  assert.equal(DEAL_STAGE_LABELS.awaiting_booking_form_send, "Ready to send")
  assert.equal(DEAL_STAGE_LABELS.form_expired, "Form Expired")
  assert.ok(DEAL_STAGES.includes("form_expired"))
  assert.equal(dealStageIsUnsignedPipeline("form_expired"), true)
  assert.equal(dealStageCountsAsSold("form_expired"), false)
  assert.equal(canTransitionDeal("awaiting_client_signature", "form_expired"), true)
  assert.equal(canTransitionDeal("form_expired", "awaiting_booking_form_send"), true)
  assert.equal(DEAL_STAGE_LABELS.booking_form_sent, "Awaiting client signature")
  assert.equal(DEAL_STAGE_LABELS.awaiting_client_signature, "Awaiting client signature")
  assert.equal(DEAL_STAGES.includes("booking_form_sent"), false)
  assert.ok(DEAL_STAGES.includes("awaiting_booking_form_send"))
  assert.ok(DEAL_STAGES.includes("awaiting_client_signature"))
  assert.ok(HAPPY_PATH_STAGES.includes("awaiting_booking_form_send"))
  assert.equal(canonicalDealStage("booking_form_sent"), "awaiting_client_signature")
  assert.equal(canonicalDealStage("proposal"), "proposal")
  assert.equal(canTransitionDeal("proposal", "booking_form_sent"), false)
  assert.equal(canTransitionDeal("proposal", "awaiting_booking_form_send"), true)
  assert.equal(canTransitionDeal("proposal", "awaiting_client_signature"), true)
  assert.ok(!allowedDealTransitions("proposal").includes("booking_form_sent"))
})

test("unsigned deals do not reserve sellable stock", () => {
  assert.equal(dealStageReservesSellable("draft"), false)
  assert.equal(dealStageReservesSellable("proposal"), false)
  assert.equal(dealStageReservesSellable("booking_form_sent"), false)
  assert.equal(dealStageReservesSellable("awaiting_client_signature"), false)
  assert.equal(dealStageReservesSellable("awaiting_zk_signature"), false)
  assert.equal(dealStageReservesSellable("signed"), false)
  assert.equal(dealStageReservesSellable("awaiting_invoice"), false)
  assert.equal(dealStageReservesSellable("awaiting_payment"), false)
  assert.equal(dealStageCountsAsSold("proposal"), false)
  assert.equal(dealStageHasSignedBookingForm("proposal"), false)
  assert.equal(dealStageHasSignedBookingForm("awaiting_client_signature"), false)
  assert.equal(dealStageHasSignedBookingForm("awaiting_zk_signature"), true)
  assert.equal(dealStageHasSignedBookingForm("signed"), true)
  assert.equal(dealStageCountsAsSold("signed"), true)
  assert.equal(dealStageCountsAsSold("awaiting_invoice"), true)
  assert.equal(dealStageCountsAsSold("awaiting_payment"), true)
  assert.equal(dealStageCountsAsSold("paid_confirmed"), true)
  assert.equal(dealStageHoldsPurchasedStock("proposal"), false)
  assert.equal(dealStageHoldsPurchasedStock("awaiting_zk_signature"), false)
  assert.equal(dealStageHoldsPurchasedStock("signed"), true)
  assert.equal(dealStageHoldsPurchasedStock("awaiting_payment"), true)
  assert.equal(dealStageIsUnsignedPipeline("draft"), true)
  assert.equal(dealStageIsUnsignedPipeline("proposal"), true)
  assert.equal(dealStageIsUnsignedPipeline("awaiting_booking_form_send"), true)
  assert.equal(dealStageIsUnsignedPipeline("awaiting_zk_signature"), true)
  assert.equal(dealStageCountsAsSold("awaiting_booking_form_send"), false)
  assert.equal(dealStageReservesSellable("awaiting_booking_form_send"), false)
  assert.equal(dealStageIsUnsignedPipeline("signed"), false)
  assert.equal(dealStageIsUnsignedPipeline("awaiting_invoice"), false)
  assert.equal(dealStageIsUnsignedPipeline("awaiting_payment"), false)
  assert.equal(dealStageIsUnsignedPipeline("paid_confirmed"), false)
})

test("only paid stages are ready to fulfil; unpaid signed deals stay awaiting payment", () => {
  assert.equal(dealStageIsConfirmed("proposal"), false)
  assert.equal(dealStageIsConfirmed("awaiting_payment"), false)
  assert.equal(dealStageIsConfirmed("paid_confirmed"), true)
  assert.equal(dealStageIsConfirmed("in_fulfilment"), true)
  assert.equal(dealStageIsConfirmed("fulfilled"), true)
  assert.equal(dealStageIsOpenPipeline("proposal"), true)
  assert.equal(dealStageIsOpenPipeline("awaiting_payment"), true)
  assert.equal(dealStageIsOpenPipeline("paid_confirmed"), false)
  assert.equal(dealStageIsOpenPipeline("cancelled"), false)
  assert.equal(
    dealConfirmedOffPlatform({ order_id: null, stage: "paid_confirmed" }),
    true,
  )
  assert.equal(
    dealConfirmedOffPlatform({ order_id: "order-1", stage: "paid_confirmed" }),
    false,
  )
  assert.equal(
    dealConfirmedOffPlatform({ order_id: null, stage: "proposal" }),
    false,
  )
  assert.equal(
    dealCanCreateInternalXeroInvoice({ stage: "paid_confirmed", xero_invoice_id: null }),
    true,
  )
  assert.equal(
    dealHidesInternalInvoiceResend({
      stage: "paid_confirmed",
      xero_invoice_id: "xero-1",
      invoice_emailed_at: null,
    }),
    true,
  )
})

test("operations guest request and delivery advance a won deal", () => {
  assert.equal(
    dealStageFromOperations({
      currentStage: "paid_confirmed",
      guestDetailsStatus: "requested",
      deliveryStatus: "not_ready",
    }),
    "in_fulfilment",
  )
  assert.equal(
    dealStageFromOperations({
      currentStage: "paid_confirmed",
      guestDetailsStatus: "complete",
      deliveryStatus: "not_ready",
    }),
    "in_fulfilment",
  )
  assert.equal(
    dealStageFromOperations({
      currentStage: "in_fulfilment",
      guestDetailsStatus: "requested",
      deliveryStatus: "delivered",
    }),
    "fulfilled",
  )
  assert.equal(
    dealStageFromOperations({
      currentStage: "paid_confirmed",
      guestDetailsStatus: "requested",
      deliveryStatus: "delivered",
    }),
    "fulfilled",
  )
  assert.equal(
    dealStageFromOperations({
      currentStage: "awaiting_payment",
      guestDetailsStatus: "requested",
      deliveryStatus: "not_ready",
    }),
    null,
  )
  assert.equal(
    dealStageFromOperations({
      currentStage: "fulfilled",
      guestDetailsStatus: "complete",
      deliveryStatus: "delivered",
    }),
    null,
  )
  assert.equal(
    dealStageFromOperations({
      currentStage: "in_fulfilment",
      guestDetailsStatus: "requested",
      deliveryStatus: "not_ready",
    }),
    null,
  )
})
