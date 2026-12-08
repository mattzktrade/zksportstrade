import { redirect } from "next/navigation"
import { requireAdmin } from "@/lib/admin/require-admin"
import { hasCmsPermission, canSendNativeBookingForm, canSignNativeBookingForm } from "@/lib/auth/permissions"
import { AdminRouteShell } from "@/components/admin/admin-route-shell"
import { DealsBoardClient } from "./deals-board-client"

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

  return (
    <div className="mx-auto max-w-[1540px] p-3 sm:p-5 lg:p-7">
      <DealsBoardClient
        currentProfileId={profile.id}
        currentProfileName={profile.full_name || "ZK Admin"}
        currentCanSendBookingForm={canSendNativeBookingForm(profile)}
        currentCanSignBookingForm={canSignNativeBookingForm(profile)}
        currentCanManageFinance={hasCmsPermission(profile, "finance.manage")}
        currentCanManageDeals={hasCmsPermission(profile, "deals.manage")}
        initialSelectedId={initialSelectedId ?? null}
        initialPipelineFilter={isDealBoardFilter(initialPipeline) ? initialPipeline : ""}
      />
    </div>
  )
}
