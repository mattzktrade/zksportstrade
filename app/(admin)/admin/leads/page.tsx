import { requireAdmin } from "@/lib/admin/require-admin"
import { getAdminRaceOptions } from "@/lib/admin/queries"
import { getSalesStaffOptions } from "@/lib/crm/leads"
import { AdminRouteShell } from "@/components/admin/admin-route-shell"
import { LeadsClient } from "./leads-client"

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
  const [staffOptions, races] = await Promise.all([
    getSalesStaffOptions(),
    getAdminRaceOptions(),
  ])

  return (
    <div className="mx-auto max-w-[1540px] p-3 sm:p-5 lg:p-7">
      <LeadsClient
        clients={[]}
        staffOptions={staffOptions}
        races={races}
        currentProfileId={profile.id}
      />
    </div>
  )
}
