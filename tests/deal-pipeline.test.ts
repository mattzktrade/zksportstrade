import assert from "node:assert/strict"
import test from "node:test"
import { readFileSync } from "node:fs"
import {
  ACTIVE_ENQUIRY_STAGES,
  activeEnquiryStage,
  isForwardEnquiryMove,
  DEAL_BOARD_COLUMNS,
  ENQUIRY_CONVERT_STAGE,
  ENQUIRY_CRM_STAGES,
  ENQUIRY_PIPELINE_STAGES,
  ENQUIRY_SELECTABLE_STAGE_GROUPS,
  ENQUIRY_SKIPAHEAD_STAGES,
  ENQUIRY_STAGE_TABS,
  adminCreatedRecordPath,
  adminDealListPath,
  adminEnquiryListPath,
  adminPipelineHome,
  createdDealPipeline,
  defaultEnquiryAction,
  enquiryCrmStageFromDeal,
  enquiryDealStage,
  enquiryInterestLabel,
  enquiryLineAvailability,
  enquiryNeedsSourcing,
  enquiryNotesPreview,
  enquirySelectableStageAllowsHold,
  enquirySelectableStageLabel,
  enquiryStageLabel,
  enquiryTemperatureFromDeal,
  isDealBoardStage,
  isEnquiryPipelineStage,
  isEnquirySelectableStage,
  isEnquirySkipaheadStage,
  isExpiredEnquiry,
  isOpenEnquiry,
  nextEnquiryCrmStage,
  resolvedEnquiryTemperature,
  suggestedEnquiryAction,
  suggestedSelectableStageAction,
  enquiryAttentionReason,
  enquiryNeedsAttention,
} from "../lib/crm/deal-pipeline"

test("enquiry stages stay off the deals board", () => {
  for (const stage of ENQUIRY_PIPELINE_STAGES) {
    assert.equal(isEnquiryPipelineStage(stage), true)
    assert.equal(isDealBoardStage(stage), false)
  }
  assert.equal(isEnquiryPipelineStage("awaiting_booking_form_send"), false)
  assert.equal(isDealBoardStage("awaiting_booking_form_send"), true)
  assert.equal(isDealBoardStage("signed"), true)
  assert.equal(isDealBoardStage("closed_lost"), true)
  assert.equal(isDealBoardStage("form_expired"), true)
  assert.equal(isEnquiryPipelineStage("form_expired"), false)
  assert.equal(isEnquiryPipelineStage("booking_form_sent"), false)
})

test("enquiry CRM stages cover the sales progression without using closed lost", () => {
  assert.deepEqual(
    ENQUIRY_STAGE_TABS.map((tab) => tab.id),
    ["all", ...ACTIVE_ENQUIRY_STAGES],
  )
  assert.deepEqual(ACTIVE_ENQUIRY_STAGES, [
    "new",
    "contacted",
    "sourcing_required",
    "sourcing_complete",
    "follow_up",
    "not_interested",
    "expired",
  ])
  assert.ok(ENQUIRY_CRM_STAGES.includes("responded"))
  assert.ok(ENQUIRY_CRM_STAGES.includes("price_sent"))
  assert.equal(enquiryStageLabel("new"), "New")
  assert.equal(enquiryStageLabel("contacted"), "In conversation")
  assert.equal(enquiryStageLabel("responded"), "In conversation")
  assert.equal(enquiryStageLabel("sourcing_required"), "Sourcing")
  assert.equal(enquiryStageLabel("sourcing_complete"), "Sourced: send price")
  assert.equal(enquiryStageLabel("price_sent"), "Deciding")
  assert.equal(enquiryStageLabel("follow_up"), "Deciding")
  assert.equal(enquiryStageLabel("not_interested"), "Not interested")
  assert.equal(enquiryStageLabel("expired"), "Expired")
  assert.equal(enquiryDealStage("expired", "proposal"), "proposal")
  assert.equal(suggestedEnquiryAction("expired"), "No further action")
  assert.equal(enquiryStageLabel("draft"), "New")
  assert.equal(enquiryStageLabel("sourcing"), "Sourcing")
  assert.equal(enquiryStageLabel("proposal"), "Deciding")
  assert.equal(enquiryDealStage("not_interested", "sourcing"), "sourcing")
  assert.equal(enquiryDealStage("not_interested", "signed"), "draft")
  assert.notEqual(enquiryDealStage("not_interested", "proposal"), "closed_lost")
  assert.equal(enquiryDealStage("follow_up"), "proposal")
  assert.equal(ENQUIRY_CONVERT_STAGE, "awaiting_booking_form_send")
})

test("automatic moves only go forward through the funnel", () => {
  assert.equal(isForwardEnquiryMove("new", "contacted"), true)
  assert.equal(isForwardEnquiryMove("contacted", "sourcing_required"), true)
  assert.equal(isForwardEnquiryMove("sourcing_complete", "follow_up"), true)
  assert.equal(isForwardEnquiryMove("follow_up", "not_interested"), true)
  assert.equal(isForwardEnquiryMove("follow_up", "contacted"), false)
  assert.equal(isForwardEnquiryMove("follow_up", "follow_up"), false)
  assert.equal(isForwardEnquiryMove("sourcing_required", "contacted"), false)
  assert.equal(isForwardEnquiryMove("not_interested", "contacted"), false)
  assert.equal(isForwardEnquiryMove("expired", "follow_up"), false)
})

test("retired stages read as the ones that replaced them", () => {
  assert.equal(activeEnquiryStage("responded"), "contacted")
  assert.equal(activeEnquiryStage("price_sent"), "follow_up")
  assert.equal(activeEnquiryStage("sourcing_required"), "sourcing_required")
  assert.equal(isForwardEnquiryMove("responded", "contacted"), false)
  assert.equal(isForwardEnquiryMove("price_sent", "follow_up"), false)
  assert.equal(enquiryCrmStageFromDeal({ stage: "draft", enquiry_stage: "responded" }), "contacted")
  assert.equal(enquiryCrmStageFromDeal({ stage: "proposal", enquiry_stage: "price_sent" }), "follow_up")
  assert.equal(enquiryCrmStageFromDeal({ stage: "proposal", enquiry_stage: null }), "follow_up")
})

test("a Spoke call in Deciding keeps the lead in Deciding", () => {
  const src = readFileSync("app/(admin)/admin/enquiries/call-actions.ts", "utf8")
  assert.match(src, /isForwardEnquiryMove\(currentStage, plan\.enquiryStage\)/)
  assert.match(src, /if \(moveStage &&/)
})

test("sourcing only starts from an earlier stage", () => {
  const src = readFileSync("lib/assistant/run.ts", "utf8")
  assert.match(src, /isForwardEnquiryMove\(enquiryCrmStageFromDeal\(previous\), "sourcing_required"\)/)
  const notices = readFileSync("lib/crm/sourcing-notifications.ts", "utf8")
  assert.match(notices, /matt@zk-sports\.com/)
  assert.match(notices, /samantha@zk-sports\.com/)
})

test("staff record the price with one tap and land in Deciding", () => {
  const src = readFileSync("app/(admin)/admin/enquiries/enquiries-client.tsx", "utf8")
  assert.match(src, /Price sent: move to Deciding/)
  assert.match(src, /saveStage\("follow_up"\)/)
  const page = readFileSync("app/(admin)/admin/deals/page.tsx", "utf8")
  assert.match(page, /redirect\("\/admin\/enquiries\?stage=follow_up"\)/)
})

test("staff can start or jump an enquiry to later deal stages including won/paid", () => {
  assert.ok(ENQUIRY_SKIPAHEAD_STAGES.includes("paid_confirmed"))
  assert.ok(ENQUIRY_SKIPAHEAD_STAGES.includes("signed"))
  assert.ok(ENQUIRY_SKIPAHEAD_STAGES.includes("awaiting_booking_form_send"))
  assert.equal(isEnquirySkipaheadStage("closed_lost"), false)
  assert.equal(isEnquirySelectableStage("paid_confirmed"), true)
  assert.equal(isEnquirySkipaheadStage("paid_confirmed"), true)
  assert.equal(isEnquirySkipaheadStage("new"), false)
  assert.equal(enquirySelectableStageLabel("paid_confirmed"), "Won / Paid confirmed")
  assert.equal(suggestedSelectableStageAction("paid_confirmed"), "Hand over to fulfilment")
  assert.equal(enquirySelectableStageAllowsHold("new"), true)
  assert.equal(enquirySelectableStageAllowsHold("awaiting_booking_form_send"), true)
  assert.equal(enquirySelectableStageAllowsHold("paid_confirmed"), false)
  assert.equal(enquirySelectableStageAllowsHold("signed"), false)
  assert.deepEqual(
    ENQUIRY_SELECTABLE_STAGE_GROUPS.map((group) => group.label),
    ["Enquiry", "Deal — skip booking form"],
  )
  assert.deepEqual(createdDealPipeline({}), {
    selectableStage: "new",
    enquiryStage: "new",
    dealStage: "draft",
    reserve: false,
  })
  assert.deepEqual(createdDealPipeline({ reserve: true }), {
    selectableStage: "follow_up",
    enquiryStage: "follow_up",
    dealStage: "proposal",
    reserve: true,
  })
  assert.deepEqual(createdDealPipeline({ stage: "contacted" }), {
    selectableStage: "contacted",
    enquiryStage: "contacted",
    dealStage: "draft",
    reserve: false,
  })
  assert.deepEqual(createdDealPipeline({ stage: "paid_confirmed", reserve: true }), {
    selectableStage: "paid_confirmed",
    enquiryStage: "new",
    dealStage: "paid_confirmed",
    reserve: false,
  })
  assert.deepEqual(createdDealPipeline({ stage: "awaiting_booking_form_send", reserve: true }), {
    selectableStage: "awaiting_booking_form_send",
    enquiryStage: "follow_up",
    dealStage: "awaiting_booking_form_send",
    reserve: true,
  })
})

test("cold outreach warms when they respond, inbound stays warm", () => {
  assert.equal(
    resolvedEnquiryTemperature({ source: "whatsapp", enquiryStage: "new", temperature: "cold" }),
    "cold",
  )
  assert.equal(
    resolvedEnquiryTemperature({ source: "email", enquiryStage: "contacted", temperature: "cold" }),
    "warm",
  )
  assert.equal(
    resolvedEnquiryTemperature({ source: "whatsapp", enquiryStage: "responded", temperature: "cold" }),
    "warm",
  )
  assert.equal(
    resolvedEnquiryTemperature({ source: "offline", enquiryStage: "new", temperature: "cold" }),
    "cold",
  )
  assert.equal(
    resolvedEnquiryTemperature({ source: "website", enquiryStage: "new", temperature: "cold" }),
    "warm",
  )
  assert.equal(
    resolvedEnquiryTemperature({ source: "marketing", enquiryStage: "new", temperature: "cold" }),
    "warm",
  )
  assert.equal(enquiryTemperatureFromDeal({ enquiry_temperature: "cold" }), "cold")
  assert.equal(enquiryCrmStageFromDeal({ stage: "draft", enquiry_stage: "contacted" }), "contacted")
})

test("advance skips sourcing when stock is already owned", () => {
  assert.equal(
    nextEnquiryCrmStage({
      stage: "draft",
      enquiry_stage: "new",
      lines: [{ sourcing_mode: "owned" }],
    }),
    "contacted",
  )
  assert.equal(
    nextEnquiryCrmStage({
      stage: "draft",
      enquiry_stage: "responded",
      lines: [{ sourcing_mode: "owned" }],
    }),
    "follow_up",
  )
  assert.equal(
    nextEnquiryCrmStage({ stage: "sourcing", enquiry_stage: "sourcing_complete", lines: [] }),
    "follow_up",
  )
  assert.equal(
    nextEnquiryCrmStage({
      stage: "draft",
      enquiry_stage: "responded",
      lines: [{ sourcing_mode: "brokered" }],
    }),
    "sourcing_required",
  )
  assert.equal(
    nextEnquiryCrmStage({
      stage: "proposal",
      enquiry_stage: "follow_up",
      lines: [],
    }),
    null,
  )
  assert.equal(
    isOpenEnquiry({ stage: "draft", enquiry_stage: "not_interested" }),
    false,
  )
  assert.equal(isExpiredEnquiry({ stage: "proposal", enquiry_stage: "expired" }), true)
  assert.equal(isExpiredEnquiry({ stage: "draft", enquiry_stage: "new" }), false)
  assert.equal(isExpiredEnquiry({ stage: "draft", enquiry_stage: "not_interested" }), false)
  assert.equal(isOpenEnquiry({ stage: "proposal", enquiry_stage: "expired" }), false)
  assert.equal(
    nextEnquiryCrmStage({ stage: "draft", enquiry_stage: "expired", lines: [] }),
    null,
  )
  assert.equal(
    enquiryNeedsAttention({
      stage: "draft",
      enquiry_stage: "expired",
      owner_profile_id: null,
      next_action_due_at: null,
    }),
    false,
  )
})

test("deals board columns start at ready to send", () => {
  assert.equal(DEAL_BOARD_COLUMNS[0]?.id, "ready_to_send")
  assert.ok(DEAL_BOARD_COLUMNS[0]?.stages.includes("awaiting_booking_form_send"))
  assert.ok(DEAL_BOARD_COLUMNS.some((column) => column.id === "form_expired"))
  assert.ok(DEAL_BOARD_COLUMNS.some((column) => column.stages.includes("form_expired")))
  assert.ok(!DEAL_BOARD_COLUMNS.some((column) => column.stages.includes("draft")))
  assert.ok(!DEAL_BOARD_COLUMNS.some((column) => column.stages.includes("proposal")))
})

test("enquiry helpers describe interest, sourcing, and next action", () => {
  assert.equal(
    enquiryInterestLabel({ race_name: "Abu Dhabi GP", line_summary: "6× Paddock Club" }),
    "Abu Dhabi GP — 6× Paddock Club",
  )
  assert.equal(
    enquiryInterestLabel({ race_name: "2026 Abu Dhabi Grand Prix", line_summary: null }),
    "2026 Abu Dhabi Grand Prix — no package yet",
  )
  assert.equal(
    enquiryNeedsSourcing({
      stage: "draft",
      enquiry_stage: "new",
      lines: [{ sourcing_mode: "brokered" }],
    }),
    true,
  )
  assert.equal(
    enquiryNeedsSourcing({
      stage: "sourcing",
      enquiry_stage: "sourcing_complete",
      lines: [{ sourcing_mode: "brokered" }],
    }),
    false,
  )
  assert.equal(
    enquiryNeedsSourcing({
      stage: "proposal",
      enquiry_stage: "price_sent",
      lines: [{ sourcing_mode: "owned" }],
    }),
    false,
  )
  assert.equal(
    defaultEnquiryAction({ stage: "draft", enquiry_stage: "new", next_action: null }),
    "Make contact",
  )
  assert.equal(suggestedEnquiryAction("contacted"), "Confirm what they need")
  assert.equal(suggestedEnquiryAction("follow_up"), "Follow up")
  assert.equal(enquiryNotesPreview("Also asked about Paddock Club and Sunday only"), "Also asked about Paddock Club and Sunday only")
  assert.equal(
    enquiryAttentionReason({ owner_profile_id: null, next_action_due_at: null }),
    "No owner",
  )
  assert.equal(
    enquiryNeedsAttention({ owner_profile_id: "user-1", next_action_due_at: null }),
    false,
  )
  assert.equal(
    enquiryAttentionReason({
      owner_profile_id: "user-1",
      next_action_due_at: "2000-01-01T00:00:00.000Z",
    }),
    "Next step overdue",
  )
  assert.deepEqual(
    enquiryLineAvailability(
      { package_id: "pkg-1", quantity: 6, sourcing_mode: "owned" },
      { id: "pkg-1", packageName: "Paddock Club", eventName: "Abu Dhabi GP", stockLeft: 12 },
    ),
    {
      label: "Abu Dhabi GP — Paddock Club",
      requested: 6,
      available: 12,
      enough: true,
      sourcing: false,
    },
  )
  assert.equal(
    enquiryLineAvailability(
      { package_id: "pkg-1", quantity: 6, sourcing_mode: "brokered" },
      { id: "pkg-1", packageName: "Paddock Club", eventName: "Abu Dhabi GP", stockLeft: 2 },
    ).enough,
    false,
  )
  assert.equal(adminEnquiryListPath("abc"), "/admin/enquiries?enquiry=abc")
  assert.equal(adminDealListPath("abc"), "/admin/deals?deal=abc")
  assert.deepEqual(adminPipelineHome("proposal"), { href: "/admin/enquiries", label: "Enquiries" })
  assert.deepEqual(adminPipelineHome("signed"), { href: "/admin/deals", label: "Deals" })
  assert.equal(adminCreatedRecordPath("abc", "new"), "/admin/enquiries?enquiry=abc")
  assert.equal(adminCreatedRecordPath("abc", "draft"), "/admin/enquiries?enquiry=abc")
  assert.equal(adminCreatedRecordPath("abc", "paid_confirmed"), "/admin/deals?deal=abc")
  assert.equal(adminCreatedRecordPath("abc", "awaiting_booking_form_send"), "/admin/deals?deal=abc")
})

test("sales nav and deals list keep enquiries off the later pipeline", () => {
  const layout = readFileSync("components/admin-layout.tsx", "utf8")
  assert.match(layout, /name: "Enquiries"/)
  assert.match(layout, /href: "\/admin\/enquiries"/)
  assert.match(layout, /name: "Templates"/)
  assert.match(layout, /href: "\/admin\/templates"/)
  const dealsClient = readFileSync("app/(admin)/admin/deals/deals-client.tsx", "utf8")
  assert.match(dealsClient, /id: "ready_to_send"/)
  assert.match(dealsClient, /id: "form_expired"/)
  assert.match(dealsClient, /Form Expired/)
  assert.doesNotMatch(dealsClient, /id: "new_enquiry"/)
  const enquiriesPage = readFileSync("app/(admin)/admin/enquiries/actions.ts", "utf8")
  assert.match(enquiriesPage, /isEnquiryPipelineStage/)
  const enquiriesClient = readFileSync("app/(admin)/admin/enquiries/enquiries-client.tsx", "utf8")
  assert.match(enquiriesClient, /Warm \/ Cold/)
  assert.match(enquiriesClient, /not_interested/)
  assert.match(enquiriesClient, /Save notes/)
  assert.match(enquiriesClient, /updateEnquiryOwner/)
  assert.match(enquiriesClient, /Assign owner/)
  assert.match(enquiriesClient, /Apply to selected/)
  assert.match(enquiriesClient, /stockLeft|Availability/)
  assert.match(enquiriesClient, /BookingFormPanel/)
  assert.match(enquiriesClient, /onMovedToDeals/)
  assert.match(enquiriesClient, /kpiFilter === "attention"/)
  assert.match(enquiriesClient, /liveScoped/)
  assert.match(enquiriesClient, /scoped.filter\(isOpenEnquiry\)/)
  assert.match(enquiriesClient, /!stageTab \|\| stageTab === "all"\) return liveScoped/)
  assert.match(enquiriesClient, /No owner, or the next step is overdue/)
  assert.match(enquiriesClient, /EnquirySelectableStageSelect/)
  assert.match(enquiriesClient, /skip the booking form/)
  assert.match(enquiriesClient, /updateNativeDealWorkflow/)
  assert.doesNotMatch(enquiriesClient, /Advance stage/)
  assert.doesNotMatch(enquiriesClient, /Convert to Deal/)
  assert.doesNotMatch(enquiriesClient, /Tick several rows/)
  const createModal = readFileSync("components/admin/deal-create-modal.tsx", "utf8")
  assert.match(createModal, /Other options, dates, or anything they were not sure about/)
  assert.match(createModal, /EnquirySelectableStageSelect/)
  assert.match(createModal, /Defaults to New/)
  assert.match(createModal, /adminCreatedRecordPath/)
  assert.match(createModal, /closeOnBackdropClick=\{false\}/)
  assert.match(dealsClient, /setWorkflowAction\(nextActionForDealStage\(stage\)\)/)
  const dealDetail = readFileSync("app/(admin)/admin/deals/[dealId]/deal-detail-client.tsx", "utf8")
  assert.match(dealDetail, /setWorkflowAction\(nextActionForDealStage\(stage\)\)/)
  const createAction = readFileSync("app/(admin)/actions.ts", "utf8")
  assert.match(createAction, /stage\?: string \| null/)
  assert.match(createAction, /admin_update_deal_workflow/)
  assert.match(createAction, /createdDealPipeline/)
  const migration = readFileSync(
    "supabase/migrations/20260904140000_enquiry_stage_and_temperature.sql",
    "utf8",
  )
  assert.match(migration, /enquiry_stage/)
  assert.match(migration, /enquiry_temperature/)
  assert.match(migration, /not_interested/)
  assert.match(migration, /admin_update_enquiry_pipeline/)
  assert.doesNotMatch(migration, /not_interested.*closed_lost/)
})
