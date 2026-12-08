import type { SupabaseClient } from "@supabase/supabase-js"
import { resolveShellInventorySource } from "@/lib/catalog/ensure-shell-single-tickets"
import { createAdminClient } from "@/lib/supabase/admin"
import { getCostLayerQuantityTotalsByPackage } from "@/lib/admin/cost-layers"
import {
  applyEffectiveSellable,
  emptyPackageSalesBreakdown,
  type EffectiveSellablePackage,
} from "@/lib/admin/package-sales-breakdown"
import { getPackageSalesBreakdownByPackage } from "@/lib/admin/package-sales-breakdown-queries"

type GroupMember = {
  id: string
  name: string
  duration: string | null
  shell_parent_package_id: string | null
  package_inventory?: { qty_available: number | null; qty_held: number | null } | Array<{
    qty_available: number | null
    qty_held: number | null
  }> | null
}

function inventoryRow(raw: GroupMember["package_inventory"]) {
  return Array.isArray(raw) ? raw[0] : raw
}

function portalSellable(qtyAvailable: number | null | undefined, qtyHeld: number | null | undefined): number {
  const avail = Math.max(0, Math.floor(Number(qtyAvailable) || 0))
  const held = Math.max(0, Math.floor(Number(qtyHeld) || 0))
  return Math.max(0, avail - held)
}

type InventoryTarget = {
  package_id: string
  qty_available: number
  sellable: number
  name: string
  duration: string | null
}

function isMissingBulkSyncRpc(error: { message?: string; code?: string }): boolean {
  const message = error.message ?? ""
  return (
    error.code === "42883" ||
    message.includes("apply_linked_group_inventory_sync") ||
    message.includes("does not exist")
  )
}

async function applyLinkedGroupInventoryTargets(
  admin: SupabaseClient,
  groupId: string,
  targets: InventoryTarget[],
): Promise<void> {
  if (targets.length === 0) return

  const payload = targets.map((t) => ({
    package_id: t.package_id,
    qty_available: t.qty_available,
  }))
  const { error: bulkErr } = await admin.rpc("apply_linked_group_inventory_sync", {
    p_group_id: groupId,
    p_targets: payload,
  })
  if (bulkErr) {
    if (isMissingBulkSyncRpc(bulkErr)) {
      throw new Error(
        "apply_linked_group_inventory_sync is missing or outdated. Run the SQL in " +
          "supabase/migrations/20260702180000_drop_linked_reconcile_trigger.sql " +
          "(or: npx tsx scripts/apply-linked-trigger-fix.ts with SUPABASE_DB_URL set).",
      )
    }
    throw new Error(`Bulk inventory sync failed: ${bulkErr.message}`)
  }
}

async function mirrorShellPortalInventory(
  admin: SupabaseClient,
  threeDayPackageId: string,
  daySellables: Map<string, number>,
): Promise<void> {
  const { data: shells, error } = await admin
    .from("packages")
    .select("id")
    .eq("shell_parent_package_id", threeDayPackageId)
  if (error) throw new Error(error.message)

  for (const raw of shells ?? []) {
    const shellId = (raw as { id: string }).id?.trim()
    if (!shellId) continue
    const source = await resolveShellInventorySource(admin, shellId).catch(() => null)
    if (!source) continue
    const sellable =
      daySellables.get(source.qtyAvailablePackageId) ??
      daySellables.get(threeDayPackageId)
    if (sellable == null) continue
    const { data: shellInv } = await admin
      .from("package_inventory")
      .select("qty_held")
      .eq("package_id", shellId)
      .maybeSingle()
    const held = Math.max(0, Math.floor(Number(shellInv?.qty_held) || 0))
    await admin
      .from("package_inventory")
      .update({ qty_available: Math.max(held, sellable + held) })
      .eq("package_id", shellId)
  }
}

/**
 * Linked-group stock rewrite from portal / website / imported sales only.
 * Do not call it while rendering or saving a product — that rewrite
 * was what made the admin page stall. Explicit repair actions may still call it.
 */
export async function healLinkedGroupInBackground(groupId: string): Promise<boolean> {
  const gid = groupId.trim()
  if (!gid) return false

  const admin = createAdminClient()
  if (!admin) return false

  try {
    return await reconcileLinkedGroupFromPortalSales(admin, gid)
  } catch (e) {
    console.warn(
      "[admin] portal linked-group reconcile failed:",
      e instanceof Error ? e.message : e,
    )
    return false
  }
}

/**
 * Set linked-group sellables from purchased stock minus committed sales
 * (portal, website, and imported deals), including 2-day weekend take.
 * Returns true when any package_inventory row changed.
 */
export async function reconcileLinkedGroupFromPortalSales(
  admin: SupabaseClient,
  inventoryGroupId: string,
): Promise<boolean> {
  const groupId = inventoryGroupId.trim()
  if (!groupId) return false

  const { data: rows, error } = await admin
    .from("packages")
    .select(
      "id, name, duration, shell_parent_package_id, package_inventory ( qty_available, qty_held )",
    )
    .eq("inventory_group_id", groupId)
  if (error) throw new Error(error.message)

  const members = (rows ?? []).filter(
    (r) => !(r as GroupMember).shell_parent_package_id,
  ) as GroupMember[]
  if (members.length === 0) return false

  const ids = members.map((member) => member.id)
  const [salesByPkg, layerTotals] = await Promise.all([
    getPackageSalesBreakdownByPackage(ids, admin),
    getCostLayerQuantityTotalsByPackage(ids, admin),
  ])

  const sellableRows: EffectiveSellablePackage[] = members.map((member) => ({
    id: member.id,
    duration: member.duration,
    inventory_group_id: groupId,
    shell_parent_package_id: null,
    inventory: inventoryRow(member.package_inventory),
    layer_units_purchased: layerTotals.get(member.id)?.quantity_purchased ?? 0,
    sales_breakdown: salesByPkg.get(member.id) ?? emptyPackageSalesBreakdown(member.id),
  }))
  applyEffectiveSellable(sellableRows)
  const sellableById = new Map(
    sellableRows.map((row) => [
      row.id,
      Math.max(0, Math.floor(Number(row.effective_sellable) || 0)),
    ]),
  )

  const targets: InventoryTarget[] = []
  const daySellables = new Map<string, number>()
  let changed = false

  for (const member of members) {
    const sellable = sellableById.get(member.id) ?? 0
    const held = Math.max(
      0,
      Math.floor(Number(inventoryRow(member.package_inventory)?.qty_held) || 0),
    )
    const current = portalSellable(
      inventoryRow(member.package_inventory)?.qty_available,
      inventoryRow(member.package_inventory)?.qty_held,
    )
    if (current !== sellable) changed = true
    daySellables.set(member.id, sellable)
    targets.push({
      package_id: member.id,
      qty_available: sellable + held,
      sellable,
      name: member.name,
      duration: member.duration,
    })
  }

  if (!changed) return false

  await applyLinkedGroupInventoryTargets(admin, groupId, targets)
  const threeDay = members.find((member) => member.duration === "3_day")
  if (threeDay?.id) {
    await mirrorShellPortalInventory(admin, threeDay.id, daySellables)
  }
  return true
}

export async function reconcileLinkedGroupsForPackageIds(
  admin: SupabaseClient,
  packageIds: readonly string[],
): Promise<void> {
  const ids = [...new Set(packageIds.map((id) => id.trim()).filter(Boolean))]
  if (ids.length === 0) return
  const { data: groupRows, error } = await admin
    .from("packages")
    .select("inventory_group_id")
    .in("id", ids)
  if (error) throw new Error(error.message)
  const groupIds = [
    ...new Set(
      (groupRows ?? [])
        .map((row) =>
          typeof row.inventory_group_id === "string" ? row.inventory_group_id.trim() : "",
        )
        .filter(Boolean),
    ),
  ]
  for (const gid of groupIds) {
    await reconcileLinkedGroupFromPortalSales(admin, gid)
  }
}
