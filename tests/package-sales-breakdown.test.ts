import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import {
  applyEffectiveSellable,
  commitmentSellable,
  emptyPackageSalesBreakdown,
  formatPackageSalesBreakdown,
  linkedPoolAttributedPipeline,
  linkedPoolAttributedSold,
  linkedPoolSellableForPackage,
  unsignedPipelinePlaces,
  type EffectiveSellablePackage,
  type LinkedSellableMember,
  type PackageSalesBreakdown,
} from "../lib/admin/package-sales-breakdown"
import { computeLinkedStockSourceAttributedSold } from "../lib/inventory/linked-stock-source-sold"

function sold(packageId: string, qty: number): PackageSalesBreakdown {
  const b = emptyPackageSalesBreakdown(packageId)
  b.salesforceOffline = qty
  b.total = qty
  return b
}

function members(rows: Array<{ id: string; duration: string; qty: number }>): LinkedSellableMember[] {
  return rows.map((row) => ({
    id: row.id,
    duration: row.duration,
    breakdown: sold(row.id, row.qty),
  }))
}

test("trackside yacht only the sunday row goes negative", () => {
  const group = members([
    { id: "three", duration: "3_day", qty: 19 },
    { id: "fri", duration: "friday_only", qty: 1 },
    { id: "sat", duration: "saturday_only", qty: 0 },
    { id: "sun", duration: "sunday_only", qty: 2 },
    { id: "two", duration: "2_day", qty: 1 },
  ])
  const input = { stock: 20, members: group }
  assert.equal(linkedPoolSellableForPackage({ ...input, targetId: "three", targetDuration: "3_day" }), 0)
  assert.equal(linkedPoolSellableForPackage({ ...input, targetId: "two", targetDuration: "2_day" }), 0)
  assert.equal(linkedPoolSellableForPackage({ ...input, targetId: "fri", targetDuration: "friday_only" }), 0)
  assert.equal(linkedPoolSellableForPackage({ ...input, targetId: "sat", targetDuration: "saturday_only" }), 0)
  assert.equal(linkedPoolSellableForPackage({ ...input, targetId: "sun", targetDuration: "sunday_only" }), -2)
  assert.equal(linkedPoolAttributedSold({ ...input, targetId: "three", targetDuration: "3_day" }), 20)
})

test("club suite only the extra friday row goes negative", () => {
  const group = members([
    { id: "three", duration: "3_day", qty: 14 },
    { id: "fri", duration: "friday_only", qty: 9 },
    { id: "sat", duration: "saturday_only", qty: 8 },
    { id: "sun", duration: "sunday_only", qty: 8 },
  ])
  const input = { stock: 22, members: group }
  assert.equal(linkedPoolSellableForPackage({ ...input, targetId: "three", targetDuration: "3_day" }), 0)
  assert.equal(linkedPoolSellableForPackage({ ...input, targetId: "fri", targetDuration: "friday_only" }), -1)
  assert.equal(linkedPoolSellableForPackage({ ...input, targetId: "sat", targetDuration: "saturday_only" }), 0)
  assert.equal(linkedPoolSellableForPackage({ ...input, targetId: "sun", targetDuration: "sunday_only" }), 0)
})

test("selling 5 Saturday & Sunday packages reduces 3-day, Saturday, Sunday, and 2-day by 5", () => {
  const group = members([
    { id: "three", duration: "3_day", qty: 0 },
    { id: "fri", duration: "friday_only", qty: 0 },
    { id: "sat", duration: "saturday_only", qty: 0 },
    { id: "sun", duration: "sunday_only", qty: 0 },
    { id: "two", duration: "2_day", qty: 5 },
  ])
  const input = { stock: 26, members: group }
  assert.equal(linkedPoolSellableForPackage({ ...input, targetId: "two", targetDuration: "2_day" }), 21)
  assert.equal(linkedPoolSellableForPackage({ ...input, targetId: "three", targetDuration: "3_day" }), 21)
  assert.equal(linkedPoolSellableForPackage({ ...input, targetId: "sat", targetDuration: "saturday_only" }), 21)
  assert.equal(linkedPoolSellableForPackage({ ...input, targetId: "sun", targetDuration: "sunday_only" }), 21)
  assert.equal(linkedPoolSellableForPackage({ ...input, targetId: "fri", targetDuration: "friday_only" }), 26)
})

test("linked day sales use the busiest day instead of adding every day together", () => {
  const group = members([
    { id: "three", duration: "3_day", qty: 13 },
    { id: "fri", duration: "friday_only", qty: 2 },
    { id: "sat", duration: "saturday_only", qty: 4 },
    { id: "sun", duration: "sunday_only", qty: 2 },
  ])
  const remaining = linkedPoolSellableForPackage({
    stock: 22,
    targetId: "three",
    targetDuration: "3_day",
    members: group,
  })

  assert.equal(remaining, 5)
  assert.equal(22 - remaining, 17)
})

test("3-day stock purchased sold is pool consumption, not the sum of Places Sold", () => {
  // Marsa Box: 24 Friday + 4 Saturday + 6 Sat&Sun + 47 Sunday = 81 SKU sales.
  // 3-day remaining is bottlenecked by Sunday (47 + 6), so Sold = 53, Left = 147.
  const group = members([
    { id: "three", duration: "3_day", qty: 0 },
    { id: "fri", duration: "friday_only", qty: 24 },
    { id: "sat", duration: "saturday_only", qty: 4 },
    { id: "sun", duration: "sunday_only", qty: 47 },
    { id: "two", duration: "2_day", qty: 6 },
  ])
  const input = { stock: 200, members: group }
  const skuSum = 24 + 4 + 47 + 6
  assert.equal(skuSum, 81)

  assert.equal(linkedPoolAttributedSold({ ...input, targetId: "three", targetDuration: "3_day" }), 53)
  assert.equal(linkedPoolSellableForPackage({ ...input, targetId: "three", targetDuration: "3_day" }), 147)

  assert.equal(linkedPoolAttributedSold({ ...input, targetId: "sun", targetDuration: "sunday_only" }), 53)
  assert.equal(linkedPoolSellableForPackage({ ...input, targetId: "sun", targetDuration: "sunday_only" }), 147)

  assert.equal(linkedPoolAttributedSold({ ...input, targetId: "two", targetDuration: "2_day" }), 53)
  assert.equal(linkedPoolSellableForPackage({ ...input, targetId: "two", targetDuration: "2_day" }), 147)

  assert.equal(linkedPoolAttributedSold({ ...input, targetId: "sat", targetDuration: "saturday_only" }), 10)
  assert.equal(linkedPoolSellableForPackage({ ...input, targetId: "sat", targetDuration: "saturday_only" }), 190)

  assert.equal(linkedPoolAttributedSold({ ...input, targetId: "fri", targetDuration: "friday_only" }), 24)
  assert.equal(linkedPoolSellableForPackage({ ...input, targetId: "fri", targetDuration: "friday_only" }), 176)

  const twoDayPipeline = members([
    { id: "three", duration: "3_day", qty: 0 },
    { id: "fri", duration: "friday_only", qty: 24 },
    { id: "sat", duration: "saturday_only", qty: 4 },
    { id: "sun", duration: "sunday_only", qty: 47 },
    { id: "two", duration: "2_day", qty: 6 },
  ])
  twoDayPipeline[4].breakdown.unsignedOpenPipeline = 10
  assert.equal(
    linkedPoolAttributedPipeline({
      stock: 200,
      targetId: "three",
      targetDuration: "3_day",
      members: twoDayPipeline,
    }),
    0,
  )

  const siblings = group.map((row) => ({
    id: row.id,
    duration: row.duration,
    sold: row.breakdown.salesforceOffline,
  }))
  assert.equal(
    computeLinkedStockSourceAttributedSold({
      packageId: "three",
      duration: "3_day",
      siblings,
    }),
    53,
  )
  assert.equal(
    computeLinkedStockSourceAttributedSold({
      packageId: "fri",
      duration: "friday_only",
      siblings,
    }),
    24,
  )
  assert.equal(
    computeLinkedStockSourceAttributedSold({
      packageId: "sun",
      duration: "sunday_only",
      siblings,
    }),
    53,
  )
})

test("stock purchased ledger uses pool sold, not the sum of linked SKUs", () => {
  const costLayers = readFileSync("components/admin/package-cost-layers.tsx", "utf8")
  assert.match(costLayers, /linkedPoolAttributedSold/)
  assert.match(costLayers, /linkedPoolAttributedPipeline/)
  assert.doesNotMatch(
    costLayers,
    /if \(dur === "3_day"\) \{\s*let total = 0/,
  )
})

test("proposal-stage pipeline is not stored as reserving demand", () => {
  const queries = readFileSync("lib/admin/package-sales-breakdown-queries.ts", "utf8")
  assert.match(queries, /dealStageReservesSellable/)
  assert.match(queries, /dealStageCountsAsSold/)
  assert.match(queries, /dealStageIsUnsignedPipeline/)
  assert.doesNotMatch(queries, /"proposal"/)
})

test("catalog sales counts page past the 1000-row cap", () => {
  const queries = readFileSync("lib/admin/package-sales-breakdown-queries.ts", "utf8")
  assert.match(queries, /package_sales_breakdown_batch/)
  assert.match(queries, /loadBreakdownFromRows/)
  assert.match(queries, /fetchAllRows/)
  assert.match(queries, /\.order\("id"\)/)
  assert.match(queries, /\.range\(from, to\)/)
  const costLayers = readFileSync("lib/admin/cost-layers.ts", "utf8")
  assert.match(costLayers, /fetchAllRows/)
})

test("places sold pipeline column shows unsigned open deals", () => {
  const costLayers = readFileSync("components/admin/package-cost-layers.tsx", "utf8")
  assert.match(costLayers, /unsignedPipelinePlaces/)
  assert.doesNotMatch(
    costLayers,
    /soldCount\(Math\.max\(0, Math\.floor\(row\.salesBreakdown\.salesforceOpenPipeline\)\)\)/,
  )
  const eventDetail = readFileSync("lib/admin/event-detail.ts", "utf8")
  assert.match(eventDetail, /unsignedPipelinePlaces/)
})

test("event remaining uses product-page net quantity, not stale qty_available", () => {
  const eventDetail = readFileSync("lib/admin/event-detail.ts", "utf8")
  assert.match(eventDetail, /applyEffectiveSellable/)
  assert.match(eventDetail, /effective_net/)
  assert.doesNotMatch(eventDetail, /available:\s*Number\(inventory\?\.qty_available/)
  assert.doesNotMatch(eventDetail, /Math\.max\(0, \(sellableByPkg/)
})

test("signed contracts hold sellable as sold; unsigned demand does not", () => {
  const stock = 95
  const unsigned = emptyPackageSalesBreakdown("pkg")
  unsigned.unsignedOpenPipeline = 4
  assert.equal(commitmentSellable({ stock, breakdown: unsigned }), 95)
  assert.equal(unsignedPipelinePlaces(unsigned), 4)
  assert.equal(formatPackageSalesBreakdown(unsigned), "4 in pipeline")

  const signedHold = emptyPackageSalesBreakdown("pkg")
  signedHold.salesforceOffline = 4
  signedHold.total = 4
  assert.equal(commitmentSellable({ stock, breakdown: signedHold }), 91)
  assert.equal(unsignedPipelinePlaces(signedHold), 0)

  const sfPipeline = emptyPackageSalesBreakdown("pkg")
  sfPipeline.salesforceOpenPipeline = 4
  assert.equal(commitmentSellable({ stock, breakdown: sfPipeline }), 91)
})

test("active holds reduce sellable without changing net stock", () => {
  const rows: EffectiveSellablePackage[] = [
    {
      id: "paddock",
      inventory: { qty_available: 2, qty_held: 2 },
      layer_units_purchased: 20,
      sales_breakdown: sold("paddock", 18),
    },
  ]
  applyEffectiveSellable(rows)
  assert.equal(rows[0].effective_sellable, 0)
  assert.equal(rows[0].effective_net, 2)
})

test("stale package_inventory is ignored when purchased stock and sibling sales are known", () => {
  const three = emptyPackageSalesBreakdown("three")
  three.salesforceOffline = 10
  three.total = 10
  const weekend = emptyPackageSalesBreakdown("two")
  weekend.salesforceOffline = 100
  weekend.total = 100
  const rows: EffectiveSellablePackage[] = [
    {
      id: "three",
      duration: "3_day",
      inventory_group_id: "singapore-velocity",
      inventory: { qty_available: 130, qty_held: 0 },
      layer_units_purchased: 130,
      sales_breakdown: three,
    },
    {
      id: "two",
      duration: "2_day",
      inventory_group_id: "singapore-velocity",
      inventory: { qty_available: 130, qty_held: 0 },
      layer_units_purchased: 0,
      sales_breakdown: weekend,
    },
  ]
  applyEffectiveSellable(rows)
  assert.equal(rows[0].effective_sellable, 20)
  assert.equal(rows[1].effective_sellable, 20)
})

test("admin catalog list shows net quantity, including negatives", () => {
  const catalogTable = readFileSync("app/(admin)/admin/catalog/catalog-admin-table.tsx", "utf8")
  assert.match(catalogTable, /adminPackageNetQuantity/)
  assert.doesNotMatch(catalogTable, /Math\.max\(0, qa - qh\)/)
})

test("signed sales without purchased stock make admin net quantity negative", () => {
  const rows: EffectiveSellablePackage[] = [
    {
      id: "club-suite",
      inventory: { qty_available: 0, qty_held: 0 },
      layer_units_purchased: 0,
      sales_breakdown: sold("club-suite", 4),
    },
  ]
  applyEffectiveSellable(rows)
  assert.equal(rows[0].effective_sellable, 0)
  assert.equal(rows[0].effective_net, -4)
})

test("leftover physical qty does not hide a purchased-stock shortage on admin net", () => {
  const rows: EffectiveSellablePackage[] = [
    {
      id: "club-suite",
      inventory: { qty_available: 10, qty_held: 0 },
      layer_units_purchased: 0,
      sales_breakdown: sold("club-suite", 4),
    },
  ]
  applyEffectiveSellable(rows)
  assert.equal(rows[0].effective_net, -4)
  assert.equal(rows[0].effective_sellable, 6)
})

test("sales list remaining qty is purchased stock minus sales once cost layers load", () => {
  const rows: EffectiveSellablePackage[] = [
    {
      id: "alpine",
      inventory: { qty_available: 27, qty_held: 0 },
      layer_units_purchased: 27,
      sales_breakdown: sold("alpine", 12),
    },
  ]
  applyEffectiveSellable(rows)
  assert.equal(rows[0].effective_net, 15)
  assert.equal(rows[0].effective_sellable, 15)
})

test("linked weekend sales reduce 3-day remaining even without single-day SKUs", () => {
  const queries = readFileSync("lib/catalog/queries.ts", "utf8")
  assert.match(queries, /attachStorefrontAvailability/)
  const reconcile = readFileSync("lib/inventory/linked-group-inventory.ts", "utf8")
  assert.match(reconcile, /applyEffectiveSellable/)
  assert.doesNotMatch(
    reconcile,
    /if \(!threeDay\?\.id \|\| dayMembers\.length === 0\) return false/,
  )
})

test("portal home computes sellable for featured packages only", () => {
  const queries = readFileSync("lib/catalog/queries.ts", "utf8")
  const home = readFileSync("app/(portal)/page.tsx", "utf8")
  const packages = readFileSync("app/(portal)/packages/page.tsx", "utf8")
  const hero = readFileSync("components/dashboard/dashboard-hero.tsx", "utf8")
  assert.match(queries, /sellable === "featured"/)
  assert.match(queries, /sellable === "none"/)
  assert.match(queries, /fetchHomeCatalog/)
  assert.match(queries, /PORTAL_HOME_PACKAGE_COLUMNS/)
  assert.match(queries, /includeInventory: false/)
  assert.doesNotMatch(queries, /featured\.eq\.true/)
  assert.match(home, /sellable: "featured"/)
  assert.match(home, /DashboardHero/)
  assert.match(packages, /sellable: "none"/)
  assert.match(hero, /fetchPriority="high"/)
  assert.match(hero, /priority/)
})

test("native deal orders count as offline sales, not portal", () => {
  const queries = readFileSync("lib/admin/package-sales-breakdown-queries.ts", "utf8")
  assert.match(queries, /classifySalesChannel/)
  const table = readFileSync("components/admin/package-orders-table.tsx", "utf8")
  assert.match(table, /orderSaleChannelLabel/)
  assert.match(table, /SalePartyCell/)
  assert.doesNotMatch(table, /<span>Portal<\/span>/)
  const orderQueries = readFileSync("lib/orders/queries.ts", "utf8")
  assert.match(orderQueries, /\n  channel,/)
  assert.match(orderQueries, /crm_account_id/)
})

test("package sales list shows the deal DL reference instead of the ZK order number", () => {
  const table = readFileSync("components/admin/package-orders-table.tsx", "utf8")
  assert.match(table, /function saleReferenceLabel/)
  assert.match(
    table,
    /return deal\?\.reference\?\.trim\(\) \|\| fallback\?\.trim\(\) \|\| "—"/,
  )
  assert.match(table, /saleReferenceLabel\(deal, order\.reference\)/)
  assert.match(table, /saleReferenceLabel\(linkedDeal, o\.reference\)/)
  assert.doesNotMatch(table, /isPortalDealSource\(deal\.source\) && deal\.orderReference/)
})

test("package sales list shows split supplier quantities as a compact list", () => {
  const table = readFileSync("components/admin/package-orders-table.tsx", "utf8")
  assert.match(table, /planSupplierAssignments/)
  assert.match(table, /assignmentForLines/)
  assert.match(table, /assignment.slices.length > 1/)
  assert.match(table, /Move to one supplier/)
  assert.match(table, /\{slice.quantity\}×/)
  assert.doesNotMatch(table, /This booking is split:/)
  assert.doesNotMatch(table, /Assign to one/)
  assert.doesNotMatch(table, /stockLines.length > 1 && selectedKeys.length !== 1/)
})

test("paid uncovered deals warn they need more stock and should not be fulfilled", () => {
  const table = readFileSync("components/admin/package-orders-table.tsx", "utf8")
  assert.match(table, /Add more stock to fulfil this order/)
  assert.doesNotMatch(table, /Oversold — do not fulfil until more stock is bought/)
  assert.doesNotMatch(table, /No stock left/)
})

test("package sales list projects COGS from the live supplier assignment", () => {
  const table = readFileSync("components/admin/package-orders-table.tsx", "utf8")
  assert.match(table, /planSupplierAssignmentCogs/)
  assert.match(table, /financeFromPlannedCogs/)
  assert.match(table, /dealCogsLineIds\(deal, inventoryPackageIds, currentPackageId\)/)
})
