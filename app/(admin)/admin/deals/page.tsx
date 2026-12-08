import { redirect } from "next/navigation"
import { requireAdmin } from "@/lib/admin/require-admin"
import { getDealListRows, type DealListRow } from "@/lib/crm/deals"
import {
  getBookingFormsForDeals,
  listNativeBookingFormsAwaitingApprovalDealIds,
} from "@/lib/booking-forms/queries"
import { hasCmsPermission, canSendNativeBookingForm, canSignNativeBookingForm } from "@/lib/auth/permissions"
import { DEAL_BOARD_STAGES, adminEnquiryListPath, isDealBoardStage, isEnquiryPipelineStage } from "@/lib/crm/deal-pipeline"
import { isAwaitingZkApprovalDeal, uniqueDealIds } from "@/lib/admin/deal-link"
import nextDynamic from "next/dynamic"
import { AdminRouteShell } from "@/components/admin/admin-route-shell"
import { PageLoadingSpinner } from "@/components/page-loading-spinner"

const DealsClient = nextDynamic(
  () => import("./deals-client").then((m) => ({ default: m.DealsClient })),
  { loading: () => <PageLoadingSpinner /> },
)

export const dynamic = "force-dynamic"

const DEAL_BOARD_FILTERS = [
  "ready_to_send",
  "booking_form",
  "form_expired",
  "awaiting_approval",
  "awaiting_payment",
  "won",
  "lost",
] as const

function isDealBoardFilter(
  value: string | undefined,
): value is (typeof DEAL_BOARD_FILTERS)[number] {
  return typeof value === "string" && (DEAL_BOARD_FILTERS as readonly string[]).includes(value)
}

export default function DealsPage({
  searchParams,
}: {
  searchParams: Promise<{ deal?: string; pipeline?: string }>
}) {
  return (
    <AdminRouteShell>
      <DealsPageBody searchParams={searchParams} />
    </AdminRouteShell>
  )
}

async function DealsPageBody({
  searchParams,
}: {
  searchParams: Promise<{ deal?: string; pipeline?: string }>
}) {
  const profile = await requireAdmin()
  const { deal: initialSelectedId, pipeline: initialPipeline } = await searchParams

  if (initialPipeline === "new_enquiry") {
    redirect("/admin/enquiries?stage=new")
  }
  if (initialPipeline === "price_sent") {
    redirect("/admin/enquiries?stage=follow_up")
  }

  const selectedId = initialSelectedId?.trim() || null
  const [initialDeals, selectedRows, bookingForms, awaitingZkDealIdsRaw] =
    await Promise.all([
      getDealListRows({ stages: DEAL_BOARD_STAGES, summary: true }),
      selectedId ? getDealListRows({ ids: [selectedId] }) : Promise.resolve([] as DealListRow[]),
      getBookingFormsForDeals(),
      listNativeBookingFormsAwaitingApprovalDealIds(),
    ])

  const awaitingZkDealIds = uniqueDealIds(awaitingZkDealIdsRaw)
  let deals = initialDeals
  const opened = selectedRows[0]
  if (opened) deals = [opened, ...deals.filter((deal) => deal.id !== opened.id)]
  const extraIds = awaitingZkDealIds.filter((id) => !deals.some((deal) => deal.id === id))
  if (extraIds.length > 0) {
    const extra = await getDealListRows({ ids: extraIds, summary: true })
    if (extra.length > 0) deals = [...extra, ...deals]
  }

  const selected = selectedId ? deals.find((deal) => deal.id === selectedId) ?? null : null
  if (
    selected &&
    isEnquiryPipelineStage(selected.stage) &&
    !isAwaitingZkApprovalDeal(selected.id, awaitingZkDealIds)
  ) {
    redirect(adminEnquiryListPath(selected.id))
  }

  const boardDeals = deals.filter(
    (deal) => isDealBoardStage(deal.stage) || isAwaitingZkApprovalDeal(deal.id, awaitingZkDealIds),
  )

  return (
    <div className="mx-auto max-w-[1540px] p-3 sm:p-5 lg:p-7">
      <DealsClient
        deals={boardDeals}
        currentProfileId={profile.id}
        currentProfileName={profile.full_name || "ZK Admin"}
        currentCanSendBookingForm={canSendNativeBookingForm(profile)}
        currentCanSignBookingForm={canSignNativeBookingForm(profile)}
        currentCanManageFinance={hasCmsPermission(profile, "finance.manage")}
        currentCanManageDeals={hasCmsPermission(profile, "deals.manage")}
        bookingForms={bookingForms.forms}
        bookingFormEvents={bookingForms.events}
        awaitingZkDealIds={awaitingZkDealIds}
        initialSelectedId={initialSelectedId ?? null}
        initialPipelineFilter={isDealBoardFilter(initialPipeline) ? initialPipeline : ""}
      />
    </div>
  )
}
