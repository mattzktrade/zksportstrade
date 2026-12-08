import { requireAdmin } from "@/lib/admin/require-admin"
import {
  getApprovedAgents,
  getInventoryHoldPackageOptions,
  getInventoryHoldsWithDetails,
} from "@/lib/admin/queries"
import { AdminRouteShell } from "@/components/admin/admin-route-shell"
import { InventoryAdminClient } from "./inventory-admin-client"

export default function AdminInventoryPage() {
  return (
    <AdminRouteShell>
      <InventoryPageBody />
    </AdminRouteShell>
  )
}

async function InventoryPageBody() {
  await requireAdmin()
  const [holds, agents, packages] = await Promise.all([
    getInventoryHoldsWithDetails(),
    getApprovedAgents(),
    getInventoryHoldPackageOptions(),
  ])

  return (
    <div className="p-3 sm:p-6 lg:p-8 max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Holds</h1>
        <p className="hidden text-sm text-muted-foreground mt-1 sm:block">
          Reserve stock for a trade partner. Holds auto-release after the duration you set.
        </p>
      </div>
      <InventoryAdminClient holds={holds} agents={agents} packages={packages} />
    </div>
  )
}
