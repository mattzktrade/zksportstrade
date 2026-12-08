import { requireCmsPermission } from "@/lib/admin/require-admin"
import { hasCmsPermission } from "@/lib/auth/permissions"
import { getPortalProfile } from "@/lib/supabase/profile"
import {
  getOperationsSupportingData,
  getOperationsWorkflowRows,
} from "@/lib/admin/workflow-views"
import {
  loadOperationsAccountContacts,
  loadOperationsDeliveryProofs,
} from "@/lib/admin/operations-bookings"
import { loadOperationsEmailTemplates } from "@/app/(admin)/admin/operations/template-actions"
import { loadOperationsCalendarEntries } from "@/app/(admin)/admin/operations/calendar-actions"
import { OperationsClient } from "./operations-client"
import { AdminRouteShell } from "@/components/admin/admin-route-shell"

export const dynamic = "force-dynamic"

export default function OperationsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; booking?: string; deal?: string }>
}) {
  return (
    <AdminRouteShell>
      <OperationsPageBody searchParams={searchParams} />
    </AdminRouteShell>
  )
}

async function OperationsPageBody({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; booking?: string; deal?: string }>
}) {
  await requireCmsPermission("operations.view")
  const { tab, booking, deal } = await searchParams
  const [profile, rows, templates, calendarEntries] = await Promise.all([
    getPortalProfile(),
    getOperationsWorkflowRows(),
    loadOperationsEmailTemplates(),
    loadOperationsCalendarEntries(),
  ])
  const orderIds = rows.filter((row) => !String(row.id).startsWith("deal:")).map((row) => String(row.id))
  const dealIds = rows.map((row) => row.dealId).filter((id): id is string => Boolean(id))
  const unlinkedDealIds = rows
    .filter((row) => String(row.id).startsWith("deal:") && row.dealId)
    .map((row) => String(row.dealId))
  const [supporting, contacts, proofs] = await Promise.all([
    getOperationsSupportingData({ orderIds, dealIds, unlinkedDealIds }),
    loadOperationsAccountContacts(rows.map((row) => row.accountId).filter((id): id is string => Boolean(id))),
    loadOperationsDeliveryProofs(
      rows.map((row) => row.id),
      dealIds,
    ),
  ])
  return (
    <OperationsClient
      initialRows={rows}
      supporting={{ ...supporting, contacts, proofs, templates, calendarEntries }}
      canManage={hasCmsPermission(profile, "operations.manage")}
      initialTab={tab}
      initialBookingId={booking}
      initialDealId={deal}
    />
  )
}
