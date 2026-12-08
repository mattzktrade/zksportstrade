import { requireAdmin } from "@/lib/admin/require-admin"
import { getAdminRaceOptions } from "@/lib/admin/queries"
import { getClientDirectoryRows, getSalesStaffOptions } from "@/lib/crm/leads"
import nextDynamic from "next/dynamic"
import { AdminRouteShell } from "@/components/admin/admin-route-shell"
import { PageLoadingSpinner } from "@/components/page-loading-spinner"

const LeadsClient = nextDynamic(
  () => import("./leads-client").then((m) => ({ default: m.LeadsClient })),
  { loading: () => <PageLoadingSpinner /> },
)

export const dynamic = "force-dynamic"

export default function LeadsPage() {
  return (
    <AdminRouteShell>
      <LeadsPageBody />
    </AdminRouteShell>
  )
}

async function LeadsPageBody() {
  const profile = await requireAdmin()
  const [clients, staffOptions, races] = await Promise.all([
    getClientDirectoryRows(),
    getSalesStaffOptions(),
    getAdminRaceOptions(),
  ])

  return (
    <div className="mx-auto max-w-[1540px] p-3 sm:p-5 lg:p-7">
      <LeadsClient
        clients={clients}
        staffOptions={staffOptions}
        races={races}
        currentProfileId={profile.id}
      />
    </div>
  )
}
