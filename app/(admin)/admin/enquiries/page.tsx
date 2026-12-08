import { requireAdmin } from "@/lib/admin/require-admin"
import { getDealPackagePicker } from "@/lib/crm/deals"
import { getSalesStaffOptions } from "@/lib/crm/leads"
import { hasCmsPermission, canSendNativeBookingForm, canSignNativeBookingForm } from "@/lib/auth/permissions"
import { getSuppliers } from "@/lib/inventory/suppliers"
import {
  ACTIVE_ENQUIRY_STAGES,
  activeEnquiryStage,
  isEnquiryCrmStage,
  type EnquiryStageTabId,
} from "@/lib/crm/deal-pipeline"
import { AdminRouteShell } from "@/components/admin/admin-route-shell"
import { EnquiriesBoardClient } from "./enquiries-board-client"

export const dynamic = "force-dynamic"

const STAGE_TABS = new Set<EnquiryStageTabId>(["all", ...ACTIVE_ENQUIRY_STAGES])

function parseStageTab(value: string | undefined): EnquiryStageTabId | "" {
  if (!value) return ""
  if (value === "new_enquiry") return "new"
  if (value === "quoting") return "sourcing_required"
  if (value === "all") return ""
  if (!isEnquiryCrmStage(value)) return ""
  const stage = activeEnquiryStage(value)
  return STAGE_TABS.has(stage) ? stage : ""
}

function parseOwnerFilter(value: string | undefined): string {
  const raw = value?.trim() ?? ""
  if (!raw) return ""
  if (raw === "unassigned") return "unassigned"
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) return raw
  return ""
}

export default function EnquiriesPage({
  searchParams,
}: {
  searchParams: Promise<{ enquiry?: string; stage?: string; owner?: string; view?: string; event?: string; source?: string }>
}) {
  return (
    <AdminRouteShell>
      <EnquiriesPageBody searchParams={searchParams} />
    </AdminRouteShell>
  )
}

async function EnquiriesPageBody({
  searchParams,
}: {
  searchParams: Promise<{ enquiry?: string; stage?: string; owner?: string; view?: string; event?: string; source?: string }>
}) {
  const profile = await requireAdmin()
  const { enquiry: initialSelectedId, stage: stageParam, owner: ownerParam, view: viewParam, event: eventParam, source: sourceParam } = await searchParams
  const [packagePicker, staffOptions, suppliers] = await Promise.all([
    getDealPackagePicker(),
    getSalesStaffOptions(),
    getSuppliers(),
  ])
  const { packageOptions, createPackageOptions, eventOptions } = packagePicker

  return (
    <div className="mx-auto max-w-[1540px] p-3 sm:p-5 lg:p-7">
      <EnquiriesBoardClient
        packageOptions={createPackageOptions}
        createEventOptions={eventOptions}
        stockProducts={packageOptions}
        accountOptions={[]}
        staffOptions={staffOptions}
        currentCanManageDeals={hasCmsPermission(profile, "deals.manage")}
        currentCanSendBookingForm={canSendNativeBookingForm(profile)}
        currentCanSignBookingForm={canSignNativeBookingForm(profile)}
        currentProfileName={profile.full_name || "ZK Admin"}
        supplierOptions={suppliers.map((supplier) => ({ id: supplier.id, name: supplier.name }))}
        initialSelectedId={initialSelectedId?.trim() || null}
        initialStageTab={parseStageTab(stageParam)}
        initialOwnerFilter={parseOwnerFilter(ownerParam)}
        initialCallList={viewParam === "calls"}
        initialEventId={eventParam?.trim() || ""}
        initialSource={sourceParam === "marketing" ? "marketing" : ""}
      />
    </div>
  )
}
