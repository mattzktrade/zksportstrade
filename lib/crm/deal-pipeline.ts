import {
  canonicalDealStage,
  DEAL_STAGE_LABELS,
  dealStageHoldsPurchasedStock,
  type DealListRow,
  type DealStage,
} from "@/lib/crm/deal-types"
import { nextActionForDealStage } from "@/lib/crm/deal-workflow"

/** Pre-deal records: enquiry, sourcing, and price sent. Shown on Sales → Enquiries. */
export const ENQUIRY_PIPELINE_STAGES = ["draft", "sourcing", "proposal"] as const satisfies readonly DealStage[]

/** Booking form onwards. Shown on Sales → Deals. */
export const DEAL_BOARD_STAGES = [
  "awaiting_booking_form_send",
  "booking_form_sent",
  "awaiting_client_signature",
  "awaiting_zk_signature",
  "form_expired",
  "signed",
  "awaiting_invoice",
  "awaiting_payment",
  "paid_confirmed",
  "in_fulfilment",
  "fulfilled",
  "closed_lost",
  "cancelled",
] as const satisfies readonly DealStage[]

export type EnquiryPipelineStage = (typeof ENQUIRY_PIPELINE_STAGES)[number]

export const ENQUIRY_CRM_STAGES = [
  "new",
  "contacted",
  "responded",
  "sourcing_required",
  "sourcing_complete",
  "price_sent",
  "follow_up",
  "not_interested",
  "expired",
] as const

export type EnquiryCrmStage = (typeof ENQUIRY_CRM_STAGES)[number]

/**
 * The funnel staff work with, in order. `responded` and `price_sent` are kept
 * only so older rows still load; they read as `contacted` and `follow_up`.
 */
export const ACTIVE_ENQUIRY_STAGES = [
  "new",
  "contacted",
  "sourcing_required",
  "sourcing_complete",
  "follow_up",
  "not_interested",
  "expired",
] as const satisfies readonly EnquiryCrmStage[]

export type ActiveEnquiryStage = (typeof ACTIVE_ENQUIRY_STAGES)[number]

export const ENQUIRY_TEMPERATURES = ["warm", "cold"] as const
export type EnquiryTemperature = (typeof ENQUIRY_TEMPERATURES)[number]

export const ENQUIRY_CRM_STAGE_LABELS: Record<EnquiryCrmStage, string> = {
  new: "New",
  contacted: "In conversation",
  responded: "In conversation",
  sourcing_required: "Sourcing",
  sourcing_complete: "Sourced: send price",
  price_sent: "Deciding",
  follow_up: "Deciding",
  not_interested: "Not interested",
  expired: "Expired",
}

export function isEnquiryCrmStage(value: string | null | undefined): value is EnquiryCrmStage {
  return typeof value === "string" && (ENQUIRY_CRM_STAGES as readonly string[]).includes(value)
}

/** Folds the retired stages into the ones that replaced them. */
export function activeEnquiryStage(stage: EnquiryCrmStage): ActiveEnquiryStage {
  if (stage === "responded") return "contacted"
  if (stage === "price_sent") return "follow_up"
  return stage
}

const ENQUIRY_STAGE_RANK: Record<ActiveEnquiryStage, number> = {
  new: 0,
  contacted: 1,
  sourcing_required: 2,
  sourcing_complete: 3,
  follow_up: 4,
  not_interested: 5,
  expired: 5,
}

export function enquiryStageRank(stage: EnquiryCrmStage): number {
  return ENQUIRY_STAGE_RANK[activeEnquiryStage(stage)]
}

/**
 * Automatic moves only go down the funnel. Closing (Not interested, Expired) is
 * always allowed from an open stage; nothing reopens a closed enquiry by itself.
 */
export function isForwardEnquiryMove(current: EnquiryCrmStage, target: EnquiryCrmStage): boolean {
  const from = activeEnquiryStage(current)
  const to = activeEnquiryStage(target)
  if (from === to) return false
  if (from === "not_interested" || from === "expired") return false
  return ENQUIRY_STAGE_RANK[to] > ENQUIRY_STAGE_RANK[from]
}

/** Deal-board stages staff can pick from Enquiries to skip the booking form. */
export const ENQUIRY_SKIPAHEAD_STAGES = [
  "awaiting_booking_form_send",
  "awaiting_client_signature",
  "awaiting_zk_signature",
  "signed",
  "awaiting_invoice",
  "awaiting_payment",
  "paid_confirmed",
  "in_fulfilment",
  "fulfilled",
  "cancelled",
] as const satisfies readonly DealStage[]

export type EnquirySkipaheadStage = (typeof ENQUIRY_SKIPAHEAD_STAGES)[number]
export type EnquirySelectableStage = EnquiryCrmStage | EnquirySkipaheadStage

export const ENQUIRY_SELECTABLE_STAGE_GROUPS: ReadonlyArray<{
  label: string
  stages: readonly EnquirySelectableStage[]
}> = [
  { label: "Enquiry", stages: ACTIVE_ENQUIRY_STAGES },
  { label: "Deal — skip booking form", stages: ENQUIRY_SKIPAHEAD_STAGES },
]

export function isEnquirySkipaheadStage(value: string | null | undefined): value is EnquirySkipaheadStage {
  return typeof value === "string" && (ENQUIRY_SKIPAHEAD_STAGES as readonly string[]).includes(value)
}

export function isEnquirySelectableStage(value: string | null | undefined): value is EnquirySelectableStage {
  return isEnquiryCrmStage(value) || isEnquirySkipaheadStage(value)
}

export function enquirySelectableStageLabel(stage: EnquirySelectableStage | string): string {
  if (isEnquiryCrmStage(stage)) return ENQUIRY_CRM_STAGE_LABELS[stage]
  if (isEnquirySkipaheadStage(stage)) return DEAL_STAGE_LABELS[stage]
  return stage
}

export function suggestedSelectableStageAction(stage: EnquirySelectableStage): string {
  if (isEnquiryCrmStage(stage)) return suggestedEnquiryAction(stage)
  return nextActionForDealStage(stage)
}

export function enquirySelectableStageAllowsHold(stage: EnquirySelectableStage): boolean {
  return !isEnquirySkipaheadStage(stage) || (!dealStageHoldsPurchasedStock(stage) && stage !== "cancelled")
}

export function createdDealPipeline(input: {
  stage?: string | null
  reserve?: boolean
}): {
  selectableStage: EnquirySelectableStage
  enquiryStage: EnquiryCrmStage
  dealStage: DealStage
  reserve: boolean
} {
  const requested = input.stage?.trim() || ""
  let selectable: EnquirySelectableStage = isEnquirySelectableStage(requested)
    ? isEnquiryCrmStage(requested)
      ? activeEnquiryStage(requested)
      : requested
    : input.reserve
      ? "follow_up"
      : "new"
  if (selectable === "new" && input.reserve) selectable = "follow_up"
  const reserve = Boolean(input.reserve) && enquirySelectableStageAllowsHold(selectable)
  if (isEnquirySkipaheadStage(selectable)) {
    return {
      selectableStage: selectable,
      enquiryStage: reserve ? "follow_up" : "new",
      dealStage: selectable,
      reserve,
    }
  }
  return {
    selectableStage: selectable,
    enquiryStage: selectable,
    dealStage: enquiryDealStage(selectable),
    reserve,
  }
}

export function isEnquiryTemperature(value: string | null | undefined): value is EnquiryTemperature {
  return value === "warm" || value === "cold"
}

export function inboundEnquirySource(source: string | null | undefined): boolean {
  return source === "website" || source === "portal" || source === "referral" || source === "marketing"
}

export function isEnquiryPipelineStage(stage: string): boolean {
  return (ENQUIRY_PIPELINE_STAGES as readonly string[]).includes(canonicalDealStage(stage))
}

export function isDealBoardStage(stage: string): boolean {
  return !isEnquiryPipelineStage(stage)
}

export function enquiryCrmStageFromDeal(deal: {
  stage: DealStage | string
  enquiry_stage?: string | null
}): EnquiryCrmStage {
  if (isEnquiryCrmStage(deal.enquiry_stage)) return activeEnquiryStage(deal.enquiry_stage)
  switch (canonicalDealStage(deal.stage)) {
    case "sourcing":
      return "sourcing_required"
    case "proposal":
      return "follow_up"
    default:
      return "new"
  }
}

export function enquiryTemperatureFromDeal(deal: {
  source?: string | null
  enquiry_temperature?: string | null
}): EnquiryTemperature {
  if (isEnquiryTemperature(deal.enquiry_temperature)) return deal.enquiry_temperature
  return "warm"
}

export function enquiryStageWarmsLead(stage: EnquiryCrmStage): boolean {
  return (
    stage === "contacted" ||
    stage === "responded" ||
    stage === "sourcing_required" ||
    stage === "sourcing_complete"
  )
}

export function resolvedEnquiryTemperature(input: {
  source?: string | null
  enquiryStage: EnquiryCrmStage
  temperature?: string | null
}): EnquiryTemperature {
  if (inboundEnquirySource(input.source)) return "warm"
  if (enquiryStageWarmsLead(input.enquiryStage)) return "warm"
  if (isEnquiryTemperature(input.temperature)) return input.temperature
  return "warm"
}

export function enquiryDealStage(
  enquiryStage: EnquiryCrmStage,
  currentDealStage?: DealStage | string | null,
): DealStage {
  switch (enquiryStage) {
    case "sourcing_required":
    case "sourcing_complete":
      return "sourcing"
    case "price_sent":
    case "follow_up":
      return "proposal"
    case "not_interested":
    case "expired": {
      const current = currentDealStage ? canonicalDealStage(currentDealStage) : "draft"
      return current === "draft" || current === "sourcing" || current === "proposal" ? current : "draft"
    }
    default:
      return "draft"
  }
}

export function isExpiredEnquiry(deal: {
  stage: DealStage | string
  enquiry_stage?: string | null
}): boolean {
  return enquiryCrmStageFromDeal(deal) === "expired"
}

export function isOpenEnquiry(deal: {
  stage: DealStage | string
  enquiry_stage?: string | null
}): boolean {
  const stage = enquiryCrmStageFromDeal(deal)
  return isEnquiryPipelineStage(deal.stage) && stage !== "not_interested" && stage !== "expired"
}

export function enquiryStageLabel(
  dealOrStage: string | Pick<DealListRow, "stage"> & { enquiry_stage?: string | null },
): string {
  if (typeof dealOrStage === "string") {
    if (isEnquiryCrmStage(dealOrStage)) return ENQUIRY_CRM_STAGE_LABELS[dealOrStage]
    return ENQUIRY_CRM_STAGE_LABELS[enquiryCrmStageFromDeal({ stage: dealOrStage })]
  }
  return ENQUIRY_CRM_STAGE_LABELS[enquiryCrmStageFromDeal(dealOrStage)]
}

export function enquiryStageTone(
  dealOrStage: string | Pick<DealListRow, "stage"> & { enquiry_stage?: string | null },
): "green" | "amber" | "red" | "blue" | "purple" | "gray" {
  const stage =
    typeof dealOrStage === "string"
      ? isEnquiryCrmStage(dealOrStage)
        ? dealOrStage
        : enquiryCrmStageFromDeal({ stage: dealOrStage })
      : enquiryCrmStageFromDeal(dealOrStage)
  switch (stage) {
    case "new":
      return "gray"
    case "contacted":
    case "responded":
      return "blue"
    case "sourcing_required":
      return "amber"
    case "sourcing_complete":
      return "purple"
    case "price_sent":
    case "follow_up":
      return "green"
    case "not_interested":
      return "red"
    case "expired":
      return "gray"
    default:
      return "gray"
  }
}

export function enquiryTemperatureLabel(temperature: EnquiryTemperature | string): string {
  return temperature === "cold" ? "Cold" : "Warm"
}

export function enquiryTemperatureTone(temperature: EnquiryTemperature | string): "red" | "blue" {
  return temperature === "cold" ? "blue" : "red"
}

export type EnquiryStageTabId = "all" | EnquiryCrmStage

export const ENQUIRY_STAGE_TABS: ReadonlyArray<{
  id: EnquiryStageTabId
  label: string
}> = [
  { id: "all", label: "All" },
  ...ACTIVE_ENQUIRY_STAGES.map((id) => ({ id, label: ENQUIRY_CRM_STAGE_LABELS[id] })),
]

export type DealBoardPipelineId =
  | "ready_to_send"
  | "booking_form"
  | "form_expired"
  | "awaiting_payment"
  | "won"
  | "lost"

export const DEAL_BOARD_COLUMNS: ReadonlyArray<{
  id: DealBoardPipelineId
  label: string
  stages: readonly DealStage[]
  colour: string
}> = [
  {
    id: "ready_to_send",
    label: "Ready to send",
    stages: ["awaiting_booking_form_send"],
    colour: "border-fuchsia-500",
  },
  {
    id: "booking_form",
    label: "Booking form",
    stages: ["booking_form_sent", "awaiting_client_signature", "awaiting_zk_signature"],
    colour: "border-amber-500",
  },
  {
    id: "form_expired",
    label: "Form Expired",
    stages: ["form_expired"],
    colour: "border-orange-500",
  },
  {
    id: "awaiting_payment",
    label: "Awaiting payment",
    stages: ["signed", "awaiting_invoice", "awaiting_payment"],
    colour: "border-red-500",
  },
  {
    id: "won",
    label: "Won",
    stages: ["paid_confirmed", "in_fulfilment", "fulfilled"],
    colour: "border-emerald-500",
  },
  { id: "lost", label: "Lost", stages: ["closed_lost", "cancelled"], colour: "border-slate-400" },
]

export function dealBoardColumnFor(stage: DealStage) {
  const canonical = canonicalDealStage(stage)
  return DEAL_BOARD_COLUMNS.find((column) => column.stages.includes(canonical)) ?? DEAL_BOARD_COLUMNS[0]
}

export function adminEnquiryListPath(enquiryId?: string | null): string {
  const id = enquiryId?.trim()
  return id ? `/admin/enquiries?enquiry=${encodeURIComponent(id)}` : "/admin/enquiries"
}

export function adminDealListPath(dealId?: string | null, pipeline?: string | null): string {
  const params = new URLSearchParams()
  const id = dealId?.trim()
  if (id) params.set("deal", id)
  const pipelineValue = pipeline?.trim()
  if (pipelineValue) params.set("pipeline", pipelineValue)
  const query = params.toString()
  return query ? `/admin/deals?${query}` : "/admin/deals"
}

export function adminPipelineHome(stage: string): { href: string; label: string } {
  if (isEnquiryPipelineStage(stage)) {
    return { href: "/admin/enquiries", label: "Enquiries" }
  }
  return { href: "/admin/deals", label: "Deals" }
}

export function adminRecordWorkspacePath(dealId: string, stage: string): string {
  return isEnquiryPipelineStage(stage) ? adminEnquiryListPath(dealId) : adminDealListPath(dealId)
}

/** After create: Enquiries for enquiry stages, Deals for booking-form-onwards stages. */
export function adminCreatedRecordPath(dealId: string, stage?: string | null): string {
  const resolved = stage?.trim() || ""
  if (resolved && (isEnquiryCrmStage(resolved) || isEnquiryPipelineStage(resolved))) {
    return adminEnquiryListPath(dealId)
  }
  if (resolved && isDealBoardStage(resolved)) return adminDealListPath(dealId)
  return adminEnquiryListPath(dealId)
}

export const ENQUIRY_CONVERT_STAGE: DealStage = "awaiting_booking_form_send"

export function nextEnquiryCrmStage(deal: {
  stage: DealStage | string
  enquiry_stage?: string | null
  lines: Array<{ sourcing_mode: string }>
}): EnquiryCrmStage | null {
  const stage = enquiryCrmStageFromDeal(deal)
  switch (stage) {
    case "new":
      return "contacted"
    case "contacted":
      return enquiryNeedsSourcing({ ...deal, enquiry_stage: "contacted" }) ? "sourcing_required" : "follow_up"
    case "sourcing_required":
      return "sourcing_complete"
    case "sourcing_complete":
      return "follow_up"
    default:
      return null
  }
}

export function enquiryNeedsSourcing(deal: {
  stage: DealStage | string
  enquiry_stage?: string | null
  lines: Array<{ sourcing_mode: string }>
}): boolean {
  const stage = enquiryCrmStageFromDeal(deal)
  if (stage === "sourcing_required") return true
  if (
    stage === "sourcing_complete" ||
    stage === "price_sent" ||
    stage === "follow_up" ||
    stage === "not_interested" ||
    stage === "expired"
  ) {
    return false
  }
  return deal.lines.some((line) => line.sourcing_mode === "brokered")
}

export function enquiryAttentionReason(deal: {
  next_action_due_at: string | null
  owner_profile_id: string | null
}): "No owner" | "Next step overdue" | null {
  if (!deal.owner_profile_id) return "No owner"
  if (!deal.next_action_due_at) return null
  const due = new Date(deal.next_action_due_at).getTime()
  if (Number.isFinite(due) && due < Date.now()) return "Next step overdue"
  return null
}

export function enquiryNeedsAttention(deal: {
  next_action_due_at: string | null
  owner_profile_id: string | null
  stage?: string
  enquiry_stage?: string | null
}): boolean {
  if (deal.stage) {
    const stage = enquiryCrmStageFromDeal({ stage: deal.stage, enquiry_stage: deal.enquiry_stage })
    if (stage === "not_interested" || stage === "expired") return false
  }
  return enquiryAttentionReason(deal) != null
}

export function enquiryInterestLabel(deal: Pick<DealListRow, "race_name" | "line_summary">): string {
  const event = deal.race_name?.trim() || ""
  const lines = deal.line_summary?.trim() || ""
  if (event && lines) return `${event} — ${lines}`
  if (event) return `${event} — no package yet`
  return lines || "—"
}

export function enquiryLastActivityAt(deal: Pick<DealListRow, "updated_at" | "recent_activities">): string {
  return deal.recent_activities[0]?.created_at || deal.updated_at
}

export function relativeActivityTime(value: string | null | undefined): string {
  if (!value) return "—"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "—"
  const deltaMs = Date.now() - date.getTime()
  const minute = 60_000
  const hour = 60 * minute
  const day = 24 * hour
  if (deltaMs < minute) return "just now"
  if (deltaMs < hour) return `${Math.max(1, Math.round(deltaMs / minute))}m ago`
  if (deltaMs < day) return `${Math.max(1, Math.round(deltaMs / hour))}h ago`
  if (deltaMs < 7 * day) return `${Math.max(1, Math.round(deltaMs / day))}d ago`
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
}

export function suggestedEnquiryAction(stage: EnquiryCrmStage): string {
  switch (stage) {
    case "new":
      return "Make contact"
    case "contacted":
    case "responded":
      return "Confirm what they need"
    case "sourcing_required":
      return "Confirm sourcing"
    case "sourcing_complete":
      return "Send the price"
    case "price_sent":
    case "follow_up":
      return "Follow up"
    case "not_interested":
    case "expired":
      return "No further action"
  }
}

export function defaultEnquiryAction(
  deal: Pick<DealListRow, "next_action" | "stage"> & { enquiry_stage?: string | null },
): string {
  if (deal.next_action?.trim()) return deal.next_action
  return suggestedEnquiryAction(enquiryCrmStageFromDeal(deal))
}

export function enquiryNotesPreview(notes: string | null | undefined, max = 90): string {
  const text = notes?.replace(/\s+/g, " ").trim() ?? ""
  if (!text) return ""
  if (text.length <= max) return text
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`
}

export type EnquiryStockProduct = {
  id: string
  packageName: string
  eventName: string
  stockLeft: number
}

export function enquiryLineAvailability(
  line: { package_id: string; quantity: number; sourcing_mode: string },
  product: EnquiryStockProduct | null | undefined,
): {
  label: string
  requested: number
  available: number | null
  enough: boolean
  sourcing: boolean
} {
  const requested = Math.max(0, Math.floor(Number(line.quantity) || 0))
  const available =
    product && Number.isFinite(product.stockLeft) ? Math.max(0, Math.floor(product.stockLeft)) : null
  return {
    label: product
      ? `${product.eventName} — ${product.packageName}`
      : "Product",
    requested,
    available,
    enough: available != null && available >= requested,
    sourcing: line.sourcing_mode === "brokered",
  }
}

export function enquiryStockSummary(
  deal: Pick<DealListRow, "stage" | "lines" | "reserved_qty"> & { enquiry_stage?: string | null },
): string {
  const brokered = deal.lines.filter((line) => line.sourcing_mode === "brokered").length
  if (deal.reserved_qty > 0) {
    return `${deal.reserved_qty} unit${deal.reserved_qty === 1 ? "" : "s"} on hold`
  }
  const stage = enquiryCrmStageFromDeal(deal)
  if (stage === "expired") return "Event has passed"
  if (stage === "sourcing_complete") return "Sourcing complete"
  if (stage === "sourcing_required" || brokered > 0) {
    return brokered > 0
      ? `Needs sourcing — ${brokered} brokered line${brokered === 1 ? "" : "s"}`
      : "Sourcing in progress"
  }
  return "Using ZK stock"
}

export const ENQUIRY_PAGE_SIZE = 50
