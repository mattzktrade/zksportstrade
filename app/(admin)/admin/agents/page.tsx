import { requireAdmin } from "@/lib/admin/require-admin"
import { getAdminAgentsWithOrderStats } from "@/lib/admin/queries"
import { AgentsAdminClient } from "./agents-admin-client"

export default async function AdminAgentsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>
}) {
  await requireAdmin()
  const { q } = await searchParams
  const rows = await getAdminAgentsWithOrderStats()

  return (
    <div className="p-3 sm:p-6 lg:p-8 max-w-6xl space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-bold text-foreground">Agents</h1>
        <p className="text-sm text-muted-foreground max-w-3xl leading-relaxed">
          Standard agents request Paddock Club bookings. Authorised agents (official F1 Paddock Club partners) skip that
          request and checkout immediately, like other packages.
        </p>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No approved agents yet.</p>
      ) : (
        <AgentsAdminClient rows={rows} initialQuery={q ?? ""} />
      )}
    </div>
  )
}
