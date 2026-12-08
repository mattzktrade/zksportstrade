import { requireCmsPermission } from "@/lib/admin/require-admin"
import { hasCmsPermission } from "@/lib/auth/permissions"
import { listCmsStaffUsers } from "@/lib/admin/settings-users"
import { getXeroConnectionStatus } from "@/lib/integrations/xero/settings-store"
import { SettingsClient, type SettingsIntegrationCard } from "./settings-client"

export const dynamic = "force-dynamic"

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>
}) {
  const profile = await requireCmsPermission("settings.manage")
  const { tab } = await searchParams
  const canManageUsers = hasCmsPermission(profile, "users.manage")

  const [users, xero] = await Promise.all([
    canManageUsers ? listCmsStaffUsers() : Promise.resolve([]),
    getXeroConnectionStatus(),
  ])

  const integrations: SettingsIntegrationCard[] = [
    {
      href: "/admin/integrations/xero",
      title: "Xero",
      description: "Invoices are created in Xero when a deal is billed, then payment status comes back automatically.",
      status: xero.connected
        ? xero.tenantName
          ? `Connected · ${xero.tenantName}`
          : "Connected"
        : xero.configured
          ? "Ready to connect"
          : "Not configured",
      connected: xero.connected,
    },
    {
      href: "/admin/mcp",
      title: "MCP keys",
      description: "Bearer keys for Grok Bot and other MCP clients at /mcp. Create, name, and revoke keys here.",
      status: "Streamable HTTP · /mcp",
      connected: true,
    },
  ]

  return (
    <SettingsClient
      currentUserId={profile.id}
      canManageUsers={canManageUsers}
      users={users}
      integrations={integrations}
      initialTab={tab === "integrations" || !canManageUsers ? "integrations" : "users"}
      urlTab={tab === "integrations" || tab === "users" ? tab : null}
    />
  )
}
