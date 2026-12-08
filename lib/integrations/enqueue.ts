import { packageIdsForInventoryChannelSync } from "@/lib/integrations/inventory-sync-packages"
import { createAdminClient } from "@/lib/supabase/admin"
import type { SupabaseClient } from "@supabase/supabase-js"

/** Kept for leftover outbox rows; catalog is no longer pushed to an external store. */
export function productUpsertIdempotencyKey(packageId: string): string {
  return `product.upsert:${packageId}`
}

/** Force a new outbox row (retry button). Unused after Wix/Salesforce disconnect. */
export function productUpsertRetryIdempotencyKey(packageId: string): string {
  return `product.upsert:${packageId}:${Date.now()}`
}

/** Catalog is not synced to Wix or Salesforce. Callers may still invoke this after saves. */
export async function enqueueProductUpsert(
  _supabase: SupabaseClient,
  packageId: string,
  _options?: { retry?: boolean },
): Promise<{ ok: true } | { ok: false; message: string }> {
  const id = packageId.trim()
  if (!id) return { ok: false, message: "Package id is missing." }
  return { ok: true }
}

/** Reconcile linked-group portal inventory for a package (and siblings). */
export async function enqueuePackageInventoryChannelSync(
  supabase: SupabaseClient,
  packageId: string,
): Promise<void> {
  const packageIds = await packageIdsForInventoryChannelSync(supabase, packageId)
  const admin = createAdminClient()
  if (!admin) return
  try {
    const { reconcileLinkedGroupsForPackageIds } = await import(
      "@/lib/inventory/linked-group-inventory"
    )
    await reconcileLinkedGroupsForPackageIds(admin, packageIds)
  } catch (error) {
    console.warn(
      "[inventory] linked-group reconcile failed:",
      error instanceof Error ? error.message : error,
    )
  }
}
