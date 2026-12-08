import { reconcileLinkedGroupFromPortalSales } from "@/lib/inventory/linked-group-inventory"
import { createAdminClient } from "@/lib/supabase/admin"

export type RepairedPackage = {
  id: string
  name: string
  duration: string | null
  sellable: number
}

export type RepairLinkedGroupResult =
  | {
      ok: true
      repaired: RepairedPackage[]
      threeDaySellable: number | null
      warnings: string[]
      message: string
    }
  | { ok: false; message: string }

/** Recalculate linked-group sellable from portal / website / imported sales. */
export async function repairLinkedGroupInventory(parentPackageId: string): Promise<RepairLinkedGroupResult> {
  const admin = createAdminClient()
  if (!admin) return { ok: false, message: "Supabase service role is not configured." }

  const parentId = parentPackageId.trim()
  if (!parentId) return { ok: false, message: "Parent package id is required." }

  const { data: parentRow, error: parentErr } = await admin
    .from("packages")
    .select("id, duration, inventory_group_id, shell_parent_package_id")
    .eq("id", parentId)
    .maybeSingle()
  if (parentErr) return { ok: false, message: parentErr.message }
  if (!parentRow) return { ok: false, message: "Package not found." }

  const parent = parentRow as {
    duration: string | null
    inventory_group_id: string | null
    shell_parent_package_id: string | null
  }
  if (parent.shell_parent_package_id) {
    return { ok: false, message: "Open the 3-day parent package, not a shell." }
  }
  if (parent.duration !== "3_day") {
    return { ok: false, message: "Open the 3-day parent package." }
  }
  if (!parent.inventory_group_id) {
    return { ok: false, message: "No linked inventory group on this package." }
  }

  try {
    const changed = await reconcileLinkedGroupFromPortalSales(admin, parent.inventory_group_id)
    return {
      ok: true,
      repaired: [],
      threeDaySellable: null,
      warnings: [],
      message: changed
        ? "Linked inventory reconciled from portal sales."
        : "Linked inventory already matches portal sales.",
    }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) }
  }
}
