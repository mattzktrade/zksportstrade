import { cache } from "react"
import { createClient } from "@/lib/supabase/server"
import { ADMIN_READ_TTL_MS, rememberTtl } from "@/lib/server/ttl-cache"
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows"
import { isOutstandingInvoiceStatus } from "@/lib/invoices/status"
import type { PortalProfile } from "@/lib/types/profile"
import {
  ADMIN_PACKAGE_COLUMNS,
  CATALOG_LIST_PACKAGE_COLUMNS,
  INVENTORY_COLUMNS,
  isMissingTicketingColumnError,
  isMissingZkBrochureUrlColumnError,
  withoutTicketingColumns,
  withoutZkBrochureUrl,
} from "@/lib/catalog/columns"
import { guestGuideFieldsFor, loadGuestGuideFields } from "@/lib/catalog/guest-guide-fields"
import { loadPackageFaqs } from "@/lib/catalog/package-faqs"
import type { DbInventory, DbPackage } from "@/lib/catalog/map-rows"
import {
  getCostLayerQuantityTotalsByPackage,
  getCostLayersByPackage,
  summarizePackageCost,
  type CostLayerRow,
  type PackageCostSummary,
} from "@/lib/admin/cost-layers"
import {
  getPackageSalesBreakdownByPackage,
} from "@/lib/admin/package-sales-breakdown-queries"
import {
  loadFulfilmentSoldByCostLayer,
} from "@/lib/inventory/fulfilment-layer-sold"
import { recordFromSoldMap } from "@/lib/inventory/sold-by-cost-layer"
import { getNativePackageAvailability } from "@/lib/inventory/ledger"
import {
  applyEffectiveSellable,
  emptyPackageSalesBreakdown,
  type PackageSalesBreakdown,
} from "@/lib/admin/package-sales-breakdown"
import type { LinkedInventoryPackage, LinkedInventoryShellPackage } from "@/lib/admin/linked-inventory"
import { eventSeasonLabel } from "@/lib/catalog/event-label"
import { isEventCategory, type EventCategory } from "@/lib/catalog/event-categories"
import { officialCircuitNameForRaceId, isMissingRaceCircuitColumnError } from "@/lib/catalog/race-circuit"
import { retailPriceFromTrade } from "@/lib/integrations/retail-price"

const AGENT_PROFILE_COLUMNS =
  "id, email, full_name, company_name, company_type, mobile, role, approval_status, paddock_direct_booking, created_at" as const
const AGENT_PROFILE_COLUMNS_WITHOUT_PADDOCK_DIRECT =
  "id, email, full_name, company_name, company_type, mobile, role, approval_status, created_at" as const
const PENDING_PROFILE_COLUMNS =
  "id, email, full_name, company_name, company_type, approval_status, created_at, approval_note" as const

export type AdminPackageRow = DbPackage & {
  inventory: DbInventory | null
  race_name: string
  cost_layers: CostLayerRow[]
  cost_summary: PackageCostSummary | null
  /** Sum of layer quantities — populated on list loads that skip full cost_layers. */
  layer_units_purchased?: number
  sales_breakdown: PackageSalesBreakdown
  /** Always null. Kept so catalog rows keep a stable shape after Salesforce disconnect. */
  salesforce_inventory: null
  effective_website_price?: number | null
  fulfilment_sold_by_layer?: Record<string, number>
  canonical_availability?: {
    bought: number
    available: number
    net?: number
    reserved: number
    manualHold: number
    committed: number
    shortage: number
    historicalShortage: number
    brokeredShortage: number
  }
  /** Unified admin display balance, including linked-day sibling demand. */
  effective_sellable?: number
  effective_net?: number
  staff_holds?: StaffStockHold[]
}

export type StaffStockHold = {
  id: string
  quantity: number
  note: string | null
  created_at: string
}

function attachCanonicalAvailability(
  row: AdminPackageRow,
  availability: Awaited<ReturnType<typeof getNativePackageAvailability>>[number] | undefined,
): AdminPackageRow {
  if (!availability) return row
  return {
    ...row,
    canonical_availability: {
      bought: availability.layer_original_quantity ?? row.layer_units_purchased ?? 0,
      available: availability.legacy_sellable,
      net: availability.net_quantity ?? availability.legacy_sellable,
      reserved: availability.active_reservations,
      manualHold: availability.manual_hold_quantity ?? 0,
      committed: availability.committed_quantity ?? row.sales_breakdown.total,
      shortage: availability.open_shortage_qty,
      historicalShortage: availability.historical_shortage_quantity ?? 0,
      brokeredShortage: availability.brokered_shortage_quantity ?? 0,
    },
  }
}

export type LinkedInventorySibling = LinkedInventoryPackage

export async function getLinkedInventoryPackages(
  inventoryGroupId: string,
): Promise<LinkedInventorySibling[]> {
  const supabase = await createClient()
  const groupId = inventoryGroupId.trim()
  if (!groupId) return []

  const { data: packages } = await supabase
    .from("packages")
    .select("id, name, duration, salesforce_product_id, shell_parent_package_id")
    .eq("inventory_group_id", groupId)
    .order("name")

  const rows = (packages ?? []).filter((p) => !p.shell_parent_package_id)
  if (rows.length === 0) return []

  const ids = rows.map((p) => p.id)
  const salesByPkg = await getPackageSalesBreakdownByPackage(ids)
  const layersByPkg = await getCostLayersByPackage(ids)
  const fulfilmentSold = recordFromSoldMap(await loadFulfilmentSoldByCostLayer(supabase, ids))

  const [invBy] = await Promise.all([
    (async () => {
      const { data: inv } = await supabase
        .from("package_inventory")
        .select("package_id, qty_available, qty_held")
        .in("package_id", ids)
      return new Map((inv ?? []).map((i) => [i.package_id, i]))
    })(),
  ])

  return rows.map((p) => {
    const row = invBy.get(p.id)
    const typed = p as { salesforce_product_id: string | null }
    return {
      id: p.id,
      name: p.name,
      duration: p.duration,
      qty_available: row?.qty_available ?? null,
      qty_held: row?.qty_held ?? null,
      salesforce_product_id: typed.salesforce_product_id ?? null,
      sales_breakdown: salesByPkg.get(p.id) ?? emptyPackageSalesBreakdown(p.id),
      cost_layers: layersByPkg.get(p.id) ?? [],
      fulfilment_sold_by_layer: fulfilmentSold,
    }
  })
}

/** @deprecated Use getLinkedInventoryPackages — kept for callers that exclude self. */
export async function getLinkedInventorySiblings(
  inventoryGroupId: string,
  excludePackageId?: string,
): Promise<LinkedInventorySibling[]> {
  const all = await getLinkedInventoryPackages(inventoryGroupId)
  if (!excludePackageId) return all
  return all.filter((p) => p.id !== excludePackageId)
}

/** Single Ticket shells for a 3-day parent — for the linked inventory Places sold table. */
export async function getLinkedShellInventoryPackages(
  threeDayParentId: string,
): Promise<LinkedInventoryShellPackage[]> {
  const supabase = await createClient()
  const parentId = threeDayParentId.trim()
  if (!parentId) return []

  const { data: shells } = await supabase
    .from("packages")
    .select("id, name, duration, salesforce_product_id")
    .eq("shell_parent_package_id", parentId)
    .order("duration")

  const rows = shells ?? []
  if (rows.length === 0) return []

  const ids = rows.map((p) => p.id)
  const salesByPkg = await getPackageSalesBreakdownByPackage(ids)

  return rows.map((p) => {
    const typed = p as { salesforce_product_id: string | null }
    return {
      id: p.id,
      name: p.name,
      duration: p.duration,
      salesforce_product_id: typed.salesforce_product_id ?? null,
      sales_breakdown: salesByPkg.get(p.id) ?? emptyPackageSalesBreakdown(p.id),
    }
  })
}

export type AdminRaceOption = {
  id: string
  name: string
  short_name: string
  circuit: string
  date_range: string
  event_date: string
  location: string
  country: string
  country_code: string
  season: number
  category: EventCategory
  image: string | null
}

export async function getAdminRaceOptions(): Promise<AdminRaceOption[]> {
  return getAdminRaceOptionsCached()
}

const getAdminRaceOptionsCached = cache(async (): Promise<AdminRaceOption[]> => {
  return rememberTtl("admin-race-options", 60_000, loadAdminRaceOptions)
})

async function loadAdminRaceOptions(): Promise<AdminRaceOption[]> {
  const supabase = await createClient()
  const withCircuit =
    "id,name,short_name,circuit,date_range,event_date,location,country,country_code,season,category,image"
  const withoutCircuit =
    "id,name,short_name,date_range,event_date,location,country,country_code,season,category,image"
  let { data, error } = await supabase
    .from("races")
    .select(withCircuit)
    .eq("is_archived", false)
    .order("season")
    .order("event_date")
  if (error && isMissingRaceCircuitColumnError(error.message)) {
    const retry = await supabase
      .from("races")
      .select(withoutCircuit)
      .eq("is_archived", false)
      .order("season")
      .order("event_date")
    data = retry.data ? retry.data.map((row) => ({ ...row, circuit: "" })) : retry.data
    error = retry.error
  }
  if (error || !data) return []
  const mapped = data.map((row) => ({
    ...row,
    circuit:
      (typeof (row as { circuit?: string }).circuit === "string" &&
        (row as { circuit?: string }).circuit?.trim()) ||
      officialCircuitNameForRaceId(String(row.id)) ||
      "",
    image: typeof row.image === "string" && row.image.trim() ? row.image.trim() : null,
    category: isEventCategory(String(row.category)) ? row.category : "formula_1",
  })) as AdminRaceOption[]
  if (mapped.every((row) => row.circuit)) return mapped

  const { data: packageCircuits } = await supabase.from("packages").select("race_id, circuit")
  const circuitByRace = new Map<string, string>()
  for (const row of packageCircuits ?? []) {
    const value = String((row as { circuit?: string | null }).circuit ?? "").trim()
    const raceId = String((row as { race_id?: string }).race_id ?? "")
    if (value && raceId && !circuitByRace.has(raceId)) circuitByRace.set(raceId, value)
  }
  return mapped.map((row) =>
    row.circuit ? row : { ...row, circuit: circuitByRace.get(String(row.id)) || "" },
  )
}

export async function getPendingProfiles(): Promise<PortalProfile[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("profiles")
    .select(PENDING_PROFILE_COLUMNS)
    .eq("approval_status", "pending")
    .order("created_at", { ascending: true })
  if (error || !data) return []
  return data as PortalProfile[]
}

export async function getApprovedAgents(): Promise<PortalProfile[]> {
  const supabase = await createClient()
  const first = await supabase
    .from("profiles")
    .select(AGENT_PROFILE_COLUMNS)
    .eq("role", "agent")
    .eq("approval_status", "approved")
    .order("company_name", { ascending: true })
  if (!first.error && first.data) {
    return first.data.map((row) => ({
      ...row,
      paddock_direct_booking: Boolean(
        (row as { paddock_direct_booking?: boolean }).paddock_direct_booking,
      ),
    })) as PortalProfile[]
  }

  const fallback = await supabase
    .from("profiles")
    .select(AGENT_PROFILE_COLUMNS_WITHOUT_PADDOCK_DIRECT)
    .eq("role", "agent")
    .eq("approval_status", "approved")
    .order("company_name", { ascending: true })
  if (fallback.error || !fallback.data) return []
  return fallback.data.map((row) => ({
    ...row,
    paddock_direct_booking: false,
  })) as PortalProfile[]
}

function one<T>(value: T | T[] | null | undefined): T | null {
  if (value == null) return null
  return Array.isArray(value) ? (value[0] ?? null) : value
}

export type AdminAgentOrderRow = {
  orderId: string
  reference: string
  createdAt: string
  totalAmount: number
  currency: string
  packageId: string
  packageName: string
  circuit: string
  invoiceReference: string | null
  invoiceId: string | null
  invoiceStatus: string | null
}

export type AdminAgentWithStats = PortalProfile & {
  orderCount: number
  outstandingInvoiceCount: number
  /** Non-cancelled order totals by ISO currency code. */
  revenueByCurrency: Record<string, number>
  /** Short display for the table (e.g. one currency or multiple currencies joined). */
  revenueSummary: string
  /** Most recent orders for the expandable panel (capped per agent). */
  recentOrders: AdminAgentOrderRow[]
  /** All order references for admin search (not limited to recent cap). */
  orderSearchBlob: string
}

function formatRevenueSummary(by: Record<string, number>): string {
  const entries = Object.entries(by).filter(([, v]) => v > 0)
  if (entries.length === 0) return "—"
  const fmt = (currency: string, amount: number) => {
    try {
      return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(amount)
    } catch {
      return `${currency} ${amount.toFixed(2)}`
    }
  }
  if (entries.length === 1) {
    const [c, a] = entries[0]
    return fmt(c, a)
  }
  return entries.map(([c, a]) => fmt(c, a)).join(" · ")
}

type RawOrderForAgent = {
  id: string
  reference: string
  agent_profile_id: string
  package_id: string
  status: string
  guests: number
  total_amount: number
  currency: string
  created_at: string
  packages?: { name: string; circuit: string } | { name: string; circuit: string }[] | null
  invoices?:
    | { id: string; reference: string; status: string }
    | { id: string; reference: string; status: string }[]
    | null
}

/** Approved agents with live order / invoice aggregates for the admin Agents screen. */
export async function getAdminAgentsWithOrderStats(): Promise<AdminAgentWithStats[]> {
  const agents = await getApprovedAgents()
  if (agents.length === 0) return []

  const supabase = await createClient()
  const ids = agents.map((a) => a.id)
  const { data, error } = await supabase
    .from("orders")
    .select(
      `
      id,
      reference,
      agent_profile_id,
      package_id,
      status,
      total_amount,
      currency,
      created_at,
      packages ( name, circuit ),
      invoices ( id, reference, status )
    `,
    )
    .in("agent_profile_id", ids)
    .order("created_at", { ascending: false })
    .limit(5000)

  if (error || !data) {
    return agents.map((a) => ({
      ...a,
      orderCount: 0,
      outstandingInvoiceCount: 0,
      revenueByCurrency: {},
      revenueSummary: "—",
      recentOrders: [],
      orderSearchBlob: "",
    }))
  }

  const rows = data as RawOrderForAgent[]
  const byAgent = new Map<string, RawOrderForAgent[]>()
  for (const r of rows) {
    const list = byAgent.get(r.agent_profile_id) ?? []
    list.push(r)
    byAgent.set(r.agent_profile_id, list)
  }

  const RECENT_CAP = 40

  return agents.map((agent) => {
    const list = byAgent.get(agent.id) ?? []
    let outstandingInvoiceCount = 0
    const revenueByCurrency: Record<string, number> = {}

    for (const r of list) {
      const inv = one(r.invoices)
      if (inv && isOutstandingInvoiceStatus(inv.status)) {
        outstandingInvoiceCount += 1
      }
      if (r.status !== "cancelled") {
        const cur = (r.currency ?? "USD").trim() || "USD"
        revenueByCurrency[cur] = (revenueByCurrency[cur] ?? 0) + Number(r.total_amount)
      }
    }

    const recentOrders: AdminAgentOrderRow[] = list.slice(0, RECENT_CAP).map((r) => {
      const pkg = one(r.packages)
      const inv = one(r.invoices)
      return {
        orderId: r.id,
        reference: r.reference,
        createdAt: r.created_at,
        totalAmount: Number(r.total_amount),
        currency: (r.currency ?? "USD").trim() || "USD",
        packageId: r.package_id,
        packageName: pkg?.name ?? "—",
        circuit: pkg?.circuit ?? "—",
        invoiceReference: inv?.reference ?? null,
        invoiceId: inv?.id ?? null,
        invoiceStatus: inv?.status ?? null,
      }
    })

    const orderSearchBlob = list
      .map((r) => {
        const pkg = one(r.packages)
        return [r.reference, pkg?.name ?? ""].filter(Boolean).join(" ")
      })
      .join(" ")

    return {
      ...agent,
      orderCount: list.length,
      outstandingInvoiceCount,
      revenueByCurrency,
      revenueSummary: formatRevenueSummary(revenueByCurrency),
      recentOrders,
      orderSearchBlob,
    }
  })
}

async function adminPackagesSelect<T>(
  supabase: Awaited<ReturnType<typeof createClient>>,
  columns: string,
  options: { id: string } | { order: true },
) {
  const run = (cols: string) => {
    const query = supabase.from("packages").select(cols)
    return "id" in options ? query.eq("id", options.id).maybeSingle() : query.order("sort_order")
  }
  const first = await run(columns)
  let result = first
  if (first.error && isMissingZkBrochureUrlColumnError(first.error.message)) {
    result = await run(withoutZkBrochureUrl(columns))
  }
  if (result.error && isMissingTicketingColumnError(result.error.message)) {
    result = await run(withoutTicketingColumns(withoutZkBrochureUrl(columns)))
  }
  return result as unknown as { data: T | null; error: { message: string } | null }
}

export async function getAdminPackageById(packageId: string): Promise<AdminPackageRow | null> {
  const supabase = await createClient()
  const id = packageId.trim()
  if (!id) return null

  const [{ data: pkg, error: pe }, { data: inv }] = await Promise.all([
    adminPackagesSelect<DbPackage>(supabase, ADMIN_PACKAGE_COLUMNS, { id }),
    supabase.from("package_inventory").select(INVENTORY_COLUMNS).eq("package_id", id).maybeSingle(),
  ])
  if (pe || !pkg) return null

  const row = pkg

  const [
    { data: race },
    layersByPkg,
    salesByPkg,
    fulfilmentSold,
    guestGuideById,
    faqsById,
    { data: canonical },
  ] = await Promise.all([
    supabase.from("races").select("id,name,season").eq("id", row.race_id).maybeSingle(),
    getCostLayersByPackage([id]),
    getPackageSalesBreakdownByPackage([id]),
    loadFulfilmentSoldByCostLayer(supabase, [id]),
    loadGuestGuideFields(supabase, [id], { includeContent: true }),
    loadPackageFaqs(supabase, [id]),
    supabase
      .from("inventory_availability")
      .select("*")
      .eq("package_id", id)
      .maybeSingle(),
  ])
  const layers = layersByPkg.get(id) ?? []
  const summary = summarizePackageCost(row.currency || "USD", layers)
  if (summary) summary.package_id = id
  const typedRace = race as { id: string; name: string; season: number } | null
  const raceName = typedRace
    ? eventSeasonLabel(typedRace.name, typedRace.season)
    : row.race_id
  const bought = layers.reduce(
    (sum, layer) => sum + Math.max(0, Math.floor(Number(layer.quantity) || 0)),
    0,
  )
  const guestGuide = guestGuideFieldsFor(guestGuideById, id)
  const packageRow: AdminPackageRow = {
    ...row,
    guest_guide_url: guestGuide.guest_guide_url,
    guest_guide: guestGuide.guest_guide,
    faqs: faqsById.get(id) ?? row.faqs ?? [],
    inventory: (inv as DbInventory | null) ?? null,
    race_name: raceName,
    cost_layers: layers,
    cost_summary: summary,
    layer_units_purchased: bought,
    sales_breakdown: salesByPkg.get(id) ?? emptyPackageSalesBreakdown(id),
    fulfilment_sold_by_layer: recordFromSoldMap(fulfilmentSold),
    canonical_availability: canonical
      ? {
          bought: Number(canonical.layer_original_quantity ?? 0),
          available: Number(canonical.available_quantity ?? 0),
          net: Number(canonical.net_quantity ?? canonical.available_quantity ?? 0),
          reserved: Number(canonical.reserved_quantity ?? 0),
          manualHold: Number(canonical.manual_hold_quantity ?? 0),
          committed: Number(canonical.committed_quantity ?? 0),
          shortage:
            Number(canonical.historical_shortage_quantity ?? 0) +
            Number(canonical.brokered_shortage_quantity ?? 0),
          historicalShortage: Number(canonical.historical_shortage_quantity ?? 0),
          brokeredShortage: Number(canonical.brokered_shortage_quantity ?? 0),
        }
      : undefined,
    salesforce_inventory: null,
  }
  const { data: staffHolds } = await supabase
    .from("inventory_holds")
    .select("id, quantity, note, created_at")
    .eq("package_id", id)
    .is("agent_profile_id", null)
    .is("released_at", null)
    .order("created_at", { ascending: false })
  packageRow.staff_holds = (staffHolds ?? []).map((hold) => ({
    id: String(hold.id),
    quantity: Number(hold.quantity),
    note: hold.note == null ? null : String(hold.note),
    created_at: String(hold.created_at),
  }))
  applyEffectiveSellable([packageRow])
  return packageRow
}

/**
 * Fast catalog list — slim package columns plus bought/sold movement totals.
 * Full cost-layer rows still load on the product page.
 */
export async function getAdminCatalogListRows(_options?: {
  includeSalesforceInventory?: boolean
}): Promise<AdminPackageRow[]> {
  return rememberTtl("admin-catalog-list", ADMIN_READ_TTL_MS, loadAdminCatalogListRows)
}

async function loadAdminCatalogListRows(): Promise<AdminPackageRow[]> {
  const supabase = await createClient()
  const [
    { data: races, error: re },
    { data: packages, error: pe },
    { data: inv, error: ie },
  ] =
    await Promise.all([
      supabase.from("races").select("id,name,season").order("event_date"),
      adminPackagesSelect<DbPackage[]>(supabase, CATALOG_LIST_PACKAGE_COLUMNS, { order: true }),
      supabase.from("package_inventory").select(INVENTORY_COLUMNS),
    ])
  if (re || pe || ie || !packages) return []
  const raceName = new Map(
    (races ?? []).map((r: { id: string; name: string; season: number }) => [
      r.id,
      eventSeasonLabel(r.name, r.season),
    ]),
  )
  const invBy = new Map((inv ?? []).map((i: DbInventory) => [i.package_id, i]))
  const packageIds = packages.map((p) => p.id)
  const [layerTotalsByPkg, salesByPkg] = await Promise.all([
    getCostLayerQuantityTotalsByPackage(packageIds),
    getPackageSalesBreakdownByPackage(packageIds),
  ])
  const rows = packages.map((p) => {
    const inventory = invBy.get(p.id) ?? null
    const layerTotals = layerTotalsByPkg.get(p.id)
    const sales = salesByPkg.get(p.id) ?? emptyPackageSalesBreakdown(p.id)
    const bought = layerTotals?.quantity_purchased ?? 0
    const packageRow = {
      ...p,
    total_capacity: 0,
    requires_booking_approval: false,
    image: p.image ?? null,
    tier: "",
    includes: [],
    featured: Boolean(p.featured),
    brochure_url: typeof p.brochure_url === "string" ? p.brochure_url : null,
    zk_brochure_url: typeof p.zk_brochure_url === "string" ? p.zk_brochure_url : null,
    guest_guide_url: typeof p.guest_guide_url === "string" ? p.guest_guide_url : null,
    description: null,
    gallery_images: [],
    salesforce_product_family: null,
    retail_price_multiplier: p.retail_price_multiplier ?? null,
    wix_retail_price: p.wix_retail_price ?? null,
    effective_website_price: retailPriceFromTrade(
      p.trade_price,
      p.retail_price_multiplier,
      p.wix_retail_price,
    ),
    sell_on_trade_portal: p.sell_on_trade_portal !== false,
    sell_on_wix: Boolean(p.sell_on_wix),
    sell_on_partners: false,
    integration_sync_status: "idle",
    integration_synced_at: null,
    integration_sync_error: null,
    inventory,
    race_name: raceName.get(p.race_id) ?? p.race_id,
    cost_layers: [],
    cost_summary: null,
    layer_units_purchased: bought,
    sales_breakdown: sales,
    salesforce_inventory: null,
    }
    return packageRow as AdminPackageRow
  })
  applyEffectiveSellable(rows)
  return rows
}

/**
 * Options for {@link getAdminPackageRows}. Full cost layers are skipped by default
 * so the catalog page loads fast — CSV export opts in via a follow-up fetch.
 */
export type GetAdminPackageRowsOptions = {
  /** Unused. Salesforce inventory reads are retired. */
  includeSalesforceInventory?: boolean
  /** When true, load full cost layer rows (heavier). Default false for catalog list. */
  includeCostLayers?: boolean
}

export async function getAdminPackageRows(
  options?: GetAdminPackageRowsOptions,
): Promise<AdminPackageRow[]> {
  const supabase = await createClient()
  const [{ data: races, error: re }, { data: packages, error: pe }, { data: inv, error: ie }] = await Promise.all([
    supabase.from("races").select("id,name,season").order("event_date"),
      adminPackagesSelect<DbPackage[]>(supabase, ADMIN_PACKAGE_COLUMNS, { order: true }),
    supabase.from("package_inventory").select(INVENTORY_COLUMNS),
  ])
  if (re || pe || ie || !packages) return []
  const raceName = new Map(
    (races ?? []).map((r: { id: string; name: string; season: number }) => [
      r.id,
      eventSeasonLabel(r.name, r.season),
    ]),
  )
  const invBy = new Map((inv ?? []).map((i: DbInventory) => [i.package_id, i]))
  const packageIds = packages.map((p) => p.id)
  const includeCostLayers = options?.includeCostLayers === true
  const [layersByPkg, layerTotalsByPkg, salesByPkg, availabilityRows, guestGuideById] = await Promise.all([
    includeCostLayers ? getCostLayersByPackage(packageIds) : Promise.resolve(new Map<string, CostLayerRow[]>()),
    includeCostLayers ? Promise.resolve(new Map<string, { quantity_purchased: number; quantity_remaining: number }>()) : getCostLayerQuantityTotalsByPackage(packageIds),
    getPackageSalesBreakdownByPackage(packageIds),
    getNativePackageAvailability(packageIds),
    loadGuestGuideFields(supabase, packageIds, { includeContent: false }),
  ])
  const availabilityByPackage = new Map(
    availabilityRows.map((availability) => [availability.package_id, availability]),
  )
  const rows = packages.map((p) => {
    const layers = layersByPkg.get(p.id) ?? []
    const totals = layerTotalsByPkg.get(p.id)
    const summary = includeCostLayers ? summarizePackageCost(p.currency || "USD", layers) : null
    if (summary) summary.package_id = p.id
    const guestGuide = guestGuideFieldsFor(guestGuideById, p.id)
    const packageRow: AdminPackageRow = {
      ...p,
      guest_guide_url: guestGuide.guest_guide_url,
      guest_guide: guestGuide.guest_guide,
      inventory: invBy.get(p.id) ?? null,
      race_name: raceName.get(p.race_id) ?? p.race_id,
      cost_layers: layers,
      cost_summary: summary,
      layer_units_purchased: includeCostLayers
        ? layers.reduce(
            (sum, layer) => sum + Math.max(0, Math.floor(Number(layer.quantity) || 0)),
            0,
          )
        : (totals?.quantity_purchased ?? 0),
      sales_breakdown: salesByPkg.get(p.id) ?? emptyPackageSalesBreakdown(p.id),
      effective_website_price: retailPriceFromTrade(
        p.trade_price,
        p.retail_price_multiplier,
        p.wix_retail_price,
      ),
      salesforce_inventory: null,
    }
    return attachCanonicalAvailability(packageRow, availabilityByPackage.get(p.id))
  })
  applyEffectiveSellable(rows)
  return rows
}

export type InventoryHoldRow = {
  id: string
  package_id: string
  agent_profile_id: string | null
  quantity: number
  note: string | null
  created_at: string
  released_at: string | null
  expires_at: string | null
}

export async function getInventoryHoldPackageOptions(): Promise<InventoryPackageOption[]> {
  const supabase = await createClient()
  const [
    { data: races, error: re },
    packagesRes,
    { data: inv, error: ie },
  ] = await Promise.all([
    supabase.from("races").select("id,name,season").order("event_date"),
    fetchAllRows<{
      id: string
      race_id: string
      name: string
      circuit: string | null
      date_range: string | null
      location: string | null
      shell_parent_package_id: string | null
    }>((from, to) =>
      supabase
        .from("packages")
        .select("id, race_id, name, circuit, date_range, location, shell_parent_package_id")
        .order("id")
        .range(from, to),
    ),
    supabase.from("package_inventory").select(INVENTORY_COLUMNS),
  ])
  if (re || ie || packagesRes.error) return []
  const raceName = new Map(
    (races ?? []).map((r: { id: string; name: string; season: number }) => [
      r.id,
      eventSeasonLabel(r.name, r.season),
    ]),
  )
  const invBy = new Map((inv ?? []).map((i: DbInventory) => [i.package_id, i]))
  return packagesRes.data
    .filter((pkg) => !pkg.shell_parent_package_id && invBy.has(pkg.id))
    .map((pkg) => {
      const inventory = invBy.get(pkg.id)!
      const available = Math.max(0, Number(inventory.qty_available ?? 0) - Number(inventory.qty_held ?? 0))
      return {
        id: pkg.id,
        name: pkg.name,
        race_name: raceName.get(pkg.race_id) ?? pkg.race_id,
        circuit: pkg.circuit ?? "",
        date_range: pkg.date_range ?? "",
        location: pkg.location ?? "",
        qty_available: Math.floor(available),
        qty_held: Math.max(0, Math.floor(Number(inventory.qty_held ?? 0))),
      }
    })
    .sort((a, b) => a.race_name.localeCompare(b.race_name) || a.name.localeCompare(b.name))
}

/** Packages that have an inventory row (required for holds). */
export type InventoryPackageOption = {
  id: string
  name: string
  race_name: string
  circuit: string
  date_range: string
  location: string
  qty_available: number
  qty_held: number
}

export type InventoryHoldWithDetails = InventoryHoldRow & {
  package_name: string
  /** Race / dates / circuit so holds line up with the right event. */
  package_event_summary: string
  agent_email: string
  agent_company: string
}

function packageEventSummary(
  raceName: string,
  p: { date_range: string; circuit: string; location: string },
): string {
  const bits = [raceName]
  const dr = p.date_range?.trim()
  const circ = p.circuit?.trim()
  const loc = p.location?.trim()
  if (dr) bits.push(dr)
  if (circ) bits.push(circ)
  else if (loc) bits.push(loc)
  return bits.join(" · ")
}

export async function getInventoryHoldsWithDetails(): Promise<InventoryHoldWithDetails[]> {
  const supabase = await createClient()
  const { data: holds, error } = await supabase
    .from("inventory_holds")
    .select("id, package_id, agent_profile_id, quantity, note, created_at, released_at, expires_at")
    .order("created_at", { ascending: false })
  if (error || !holds?.length) return []

  const packageIds = [...new Set(holds.map((h) => h.package_id))]
  const agentIds = [...new Set(holds.map((h) => h.agent_profile_id).filter((id): id is string => Boolean(id)))]

  const [{ data: pkgs }, { data: profs }] = await Promise.all([
    supabase.from("packages").select("id,name,circuit,date_range,race_id,location").in("id", packageIds),
    agentIds.length > 0
      ? supabase.from("profiles").select("id,email,company_name").in("id", agentIds)
      : Promise.resolve({ data: [] as { id: string; email: string; company_name: string }[] }),
  ])

  const raceIds = [...new Set((pkgs ?? []).map((p: { race_id: string }) => p.race_id))]
  const { data: races } = await supabase.from("races").select("id,name").in("id", raceIds)
  const raceName = new Map((races ?? []).map((r: { id: string; name: string }) => [r.id, r.name]))

  const pkgById = new Map(
    (pkgs ?? []).map((p: { id: string; name: string; circuit: string; date_range: string; race_id: string; location: string }) => [
      p.id,
      p,
    ]),
  )
  const profBy = new Map(
    (profs ?? []).map((p: { id: string; email: string; company_name: string }) => [
      p.id,
      { email: p.email, company_name: p.company_name },
    ]),
  )

  return holds.map((h) => {
    const agent = h.agent_profile_id ? profBy.get(h.agent_profile_id) : undefined
    const pkg = pkgById.get(h.package_id)
    const rn = pkg ? raceName.get(pkg.race_id) ?? pkg.race_id : ""
    return {
      ...(h as InventoryHoldRow),
      package_name: pkg?.name ?? h.package_id,
      package_event_summary: pkg ? packageEventSummary(rn, pkg) : "",
      agent_email: agent?.email ?? "",
      agent_company: agent?.company_name ?? "",
    }
  })
}
