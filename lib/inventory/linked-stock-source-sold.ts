import {
  emptyPackageSalesBreakdown,
  linkedPoolAttributedSold,
  type LinkedSellableMember,
} from "@/lib/admin/package-sales-breakdown"

/** Linked-pool Places Sold attribution (3-day / day / 2-day) from sibling sold counts. */
export function computeLinkedStockSourceAttributedSold(input: {
  packageId: string
  duration: string
  siblings: readonly { id: string; duration: string | null; sold: number }[]
}): number {
  const members: LinkedSellableMember[] = input.siblings.map((row) => {
    const breakdown = emptyPackageSalesBreakdown(row.id)
    const sold = Math.max(0, Math.floor(row.sold))
    breakdown.salesforceOffline = sold
    breakdown.total = sold
    return { id: row.id, duration: row.duration, breakdown }
  })
  const virtualStock = input.siblings.reduce(
    (sum, row) => sum + Math.max(0, Math.floor(row.sold)),
    0,
  )
  return linkedPoolAttributedSold({
    stock: virtualStock,
    targetId: input.packageId,
    targetDuration: input.duration,
    members,
  })
}
