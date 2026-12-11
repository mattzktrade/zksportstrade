export type AdminPackageTab = "details" | "guest-list" | "inventory" | "orders"

export function adminPackagePath(packageId: string, tab?: AdminPackageTab | "integrations" | "visibility"): string {
  const base = `/admin/catalog/${encodeURIComponent(packageId)}`
  if (tab === "guest-list") return `${base}?tab=guest-list`
  if (tab === "orders") return `${base}?tab=orders`
  if (tab === "inventory") return `${base}?tab=inventory`
  return base
}

export function parseAdminPackageTab(param: string | null): AdminPackageTab {
  if (param === "guest-list") return "guest-list"
  if (param === "orders") return "orders"
  if (param === "inventory") return "inventory"
  return "details"
}
