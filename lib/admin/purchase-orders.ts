import { unstable_noStore as noStore } from "next/cache"
import type { SupabaseClient } from "@supabase/supabase-js"
import { eventSeasonLabel } from "@/lib/catalog/event-label"
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows"
import { createClient } from "@/lib/supabase/server"
import { linkPurchaseOrderSupplier } from "@/lib/inventory/suppliers"
import { resolveLinkedStockLedger } from "@/lib/inventory/linked-stock-ledger"

export { parseOptionalIsoDate } from "@/lib/admin/purchase-order-date"

export type PurchaseOrderRow = {
  id: string
  po_number: string
  supplier: string
  supplier_id: string | null
  /** CRM company linked through suppliers.crm_account_id. Null until an admin picks a company. */
  supplier_account_id: string | null
  /** Supplier contract / invoice / order number(s). Distinct from the internal PO number. */
  supplier_reference: string | null
  /**
   * Manual override for whether a contract/invoice is treated as received.
   * Null follows attached files; true/false is an explicit tick or untick.
   */
  contract_invoice_received: boolean | null
  issued_at: string | null
  /** Date guest names and headshot photos must be sent to the supplier. */
  guest_details_deadline: string | null
  /** Date the supplier delivered the tickets, when applicable. */
  tickets_received_at: string | null
  /** Date the supplier invoice is due to be paid. */
  payment_due_date: string | null
  /** Date we paid the supplier. Null means still unpaid. */
  paid_at: string | null
  note: string | null
  created_at: string
  updated_at: string
}

export type PurchaseOrderDocumentRow = {
  id: string
  purchase_order_id: string
  file_bucket: string
  file_path: string
  file_name: string
  file_content_type: string | null
  file_size: number | null
  uploaded_at: string
}

export type PurchaseOrderStockLine = {
  layerId: string
  packageId: string
  packageName: string
  raceId: string | null
  eventName: string
  quantityPurchased: number
  quantityRemaining: number
  unitCost: number
  /** True when a zero unit cost has been ticked as the real buy price. */
  unitCostConfirmed: boolean
  currency: string
}

export type PurchaseOrderProductOption = {
  id: string
  name: string
  eventName: string
}

export type PurchaseOrderUsage = {
  purchase_order_id: string
  layer_count: number
  quantity_purchased: number
  quantity_remaining: number
  package_ids: string[]
  lines: PurchaseOrderStockLine[]
}

function emptyUsage(purchaseOrderId: string): PurchaseOrderUsage {
  return {
    purchase_order_id: purchaseOrderId,
    layer_count: 0,
    quantity_purchased: 0,
    quantity_remaining: 0,
    package_ids: [],
    lines: [],
  }
}

export type PurchaseOrderWithMeta = PurchaseOrderRow & {
  documents: PurchaseOrderDocumentRow[]
  usage: PurchaseOrderUsage
}

export function generatePurchaseOrderNumber(): string {
  const d = new Date().toISOString().slice(0, 10).replace(/-/g, "")
  return `PO-${d}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`
}

export { purchaseOrderAdminHref } from "@/lib/admin/purchase-order-link"
export {
  purchaseOrderHasContractInvoice,
  storedContractInvoiceReceived,
} from "@/lib/admin/purchase-order-contract-invoice"

function issuedDateFromReceivedAt(receivedAt: string | null | undefined): string | null {
  if (!receivedAt) return null
  const s = String(receivedAt).trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10)
  const d = new Date(s)
  if (Number.isNaN(d.getTime())) return null
  return d.toISOString().slice(0, 10)
}

const PO_COLUMNS =
  "id, po_number, supplier, supplier_id, supplier_reference, contract_invoice_received, guest_details_deadline, tickets_received_at, payment_due_date, paid_at, issued_at, note, created_at, updated_at, suppliers(crm_account_id, name, crm_accounts(name))" as const
const PO_COLUMNS_NO_PAYMENT =
  "id, po_number, supplier, supplier_id, supplier_reference, contract_invoice_received, guest_details_deadline, tickets_received_at, issued_at, note, created_at, updated_at, suppliers(crm_account_id, name, crm_accounts(name))" as const
const PO_COLUMNS_NO_OPS_DATES =
  "id, po_number, supplier, supplier_id, supplier_reference, contract_invoice_received, issued_at, note, created_at, updated_at, suppliers(crm_account_id, name, crm_accounts(name))" as const
const PO_COLUMNS_NO_RECEIVED =
  "id, po_number, supplier, supplier_id, supplier_reference, issued_at, note, created_at, updated_at, suppliers(crm_account_id, name, crm_accounts(name))" as const
const PO_COLUMNS_NO_REF =
  "id, po_number, supplier, supplier_id, issued_at, note, created_at, updated_at, suppliers(crm_account_id, name, crm_accounts(name))" as const
const PO_COLUMNS_NO_ACCOUNT =
  "id, po_number, supplier, supplier_id, supplier_reference, contract_invoice_received, guest_details_deadline, tickets_received_at, payment_due_date, paid_at, issued_at, note, created_at, updated_at, suppliers(crm_account_id, name)" as const
const PO_COLUMNS_BARE =
  "id, po_number, supplier, supplier_id, issued_at, note, created_at, updated_at" as const

function one<T>(value: T | T[] | null | undefined): T | null {
  if (value == null) return null
  return Array.isArray(value) ? (value[0] ?? null) : value
}

function mapPurchaseOrderRow(row: {
  id: string
  po_number: string
  supplier: string
  supplier_id: string | null
  supplier_reference?: string | null
  contract_invoice_received?: boolean | null
  guest_details_deadline?: string | null
  tickets_received_at?: string | null
  payment_due_date?: string | null
  paid_at?: string | null
  issued_at: string | null
  note: string | null
  created_at: string
  updated_at: string
  suppliers?:
    | {
        crm_account_id: string | null
        name?: string | null
        crm_accounts?: { name: string | null } | { name: string | null }[] | null
      }
    | {
        crm_account_id: string | null
        name?: string | null
        crm_accounts?: { name: string | null } | { name: string | null }[] | null
      }[]
    | null
}): PurchaseOrderRow {
  const linked = one(row.suppliers)
  const accountName = String(one(linked?.crm_accounts)?.name ?? "").trim()
  const supplierName = String(linked?.name ?? "").trim()
  const supplierReference = String(row.supplier_reference ?? "").trim()
  return {
    id: row.id,
    po_number: row.po_number,
    supplier: accountName || supplierName || row.supplier,
    supplier_id: row.supplier_id,
    supplier_account_id: linked?.crm_account_id ?? null,
    supplier_reference: supplierReference || null,
    contract_invoice_received:
      typeof row.contract_invoice_received === "boolean" ? row.contract_invoice_received : null,
    issued_at: normaliseIssuedAt(row.issued_at),
    guest_details_deadline: normaliseIssuedAt(row.guest_details_deadline),
    tickets_received_at: normaliseIssuedAt(row.tickets_received_at),
    payment_due_date: normaliseIssuedAt(row.payment_due_date),
    paid_at: normaliseIssuedAt(row.paid_at),
    note: row.note,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

export async function setPurchaseOrderSupplierReference(
  supabase: SupabaseClient,
  id: string,
  supplierReference: string | null | undefined,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const value = supplierReference?.trim() ? supplierReference.trim().slice(0, 200) : null
  const { error } = await supabase.from("purchase_orders").update({ supplier_reference: value }).eq("id", id)
  if (!error) return { ok: true }
  const message = error.message.toLowerCase()
  if (message.includes("supplier_reference")) {
    return {
      ok: false,
      message: "Apply the latest database migration to store supplier contract/invoice numbers.",
    }
  }
  return { ok: false, message: error.message }
}

export async function setPurchaseOrderContractInvoiceReceivedFlag(
  supabase: SupabaseClient,
  id: string,
  value: boolean | null,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const { error } = await supabase
    .from("purchase_orders")
    .update({ contract_invoice_received: value })
    .eq("id", id)
  if (!error) return { ok: true }
  const message = error.message.toLowerCase()
  if (message.includes("contract_invoice_received")) {
    return {
      ok: false,
      message: "Apply the latest database migration to store contract/invoice received status.",
    }
  }
  return { ok: false, message: error.message }
}

/** Write guest-details deadline and/or tickets-received date. Undefined fields are left unchanged. */
export async function setPurchaseOrderOpsDates(
  supabase: SupabaseClient,
  id: string,
  input: {
    guestDetailsDeadline?: string | null
    ticketsReceivedAt?: string | null
  },
): Promise<{ ok: true } | { ok: false; message: string }> {
  const patch: { guest_details_deadline?: string | null; tickets_received_at?: string | null } = {}
  if (input.guestDetailsDeadline !== undefined) {
    patch.guest_details_deadline = input.guestDetailsDeadline
  }
  if (input.ticketsReceivedAt !== undefined) {
    patch.tickets_received_at = input.ticketsReceivedAt
  }
  if (Object.keys(patch).length === 0) return { ok: true }

  const { error } = await supabase.from("purchase_orders").update(patch).eq("id", id)
  if (!error) return { ok: true }
  const message = error.message.toLowerCase()
  if (message.includes("guest_details_deadline") || message.includes("tickets_received_at")) {
    return {
      ok: false,
      message: "Apply the latest database migration to store guest-details deadlines and tickets received dates.",
    }
  }
  return { ok: false, message: error.message }
}

/** Write payment due date and/or paid-on date. Undefined fields are left unchanged. */
export async function setPurchaseOrderPayment(
  supabase: SupabaseClient,
  id: string,
  input: {
    paymentDueDate?: string | null
    paidAt?: string | null
  },
): Promise<{ ok: true } | { ok: false; message: string }> {
  const patch: { payment_due_date?: string | null; paid_at?: string | null } = {}
  if (input.paymentDueDate !== undefined) {
    patch.payment_due_date = input.paymentDueDate
  }
  if (input.paidAt !== undefined) {
    patch.paid_at = input.paidAt
  }
  if (Object.keys(patch).length === 0) return { ok: true }

  const { error } = await supabase.from("purchase_orders").update(patch).eq("id", id)
  if (!error) return { ok: true }
  const message = error.message.toLowerCase()
  if (message.includes("payment_due_date") || message.includes("paid_at")) {
    return {
      ok: false,
      message: "Apply the latest database migration to store purchase order payment dates.",
    }
  }
  return { ok: false, message: error.message }
}

export async function setPurchaseOrderNote(
  supabase: SupabaseClient,
  id: string,
  note: string | null,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const { error } = await supabase.from("purchase_orders").update({ note }).eq("id", id)
  if (!error) return { ok: true }
  return { ok: false, message: error.message }
}

const PO_DOC_COLUMNS =
  "id, purchase_order_id, file_bucket, file_path, file_name, file_content_type, file_size, uploaded_at" as const

function normaliseIssuedAt(value: unknown): string | null {
  if (value == null) return null
  const s = String(value).trim()
  return s ? s.slice(0, 10) : null
}

export async function getPurchaseOrders(ids?: readonly string[]): Promise<PurchaseOrderRow[]> {
  noStore()
  const wanted = ids ? [...new Set(ids.map((id) => id.trim()).filter(Boolean))] : null
  if (wanted && wanted.length === 0) return []

  const supabase = await createClient()
  const load = async (columns: string) => {
    const selected = supabase.from("purchase_orders").select(columns)
    const filtered = wanted ? selected.in("id", wanted) : selected
    const result = await filtered
      .order("issued_at", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
    return {
      error: result.error,
      data: (result.data ?? null) as Parameters<typeof mapPurchaseOrderRow>[0][] | null,
    }
  }

  const { data, error } = await load(PO_COLUMNS)
  if (!error && data) return data.map((row) => mapPurchaseOrderRow(row))

  const withoutPayment = await load(PO_COLUMNS_NO_PAYMENT)
  if (!withoutPayment.error && withoutPayment.data) {
    return withoutPayment.data.map((row) => mapPurchaseOrderRow(row))
  }

  const withoutOpsDates = await load(PO_COLUMNS_NO_OPS_DATES)
  if (!withoutOpsDates.error && withoutOpsDates.data) {
    return withoutOpsDates.data.map((row) => mapPurchaseOrderRow(row))
  }

  const withoutReceived = await load(PO_COLUMNS_NO_RECEIVED)
  if (!withoutReceived.error && withoutReceived.data) {
    return withoutReceived.data.map((row) => mapPurchaseOrderRow(row))
  }

  const withoutRef = await load(PO_COLUMNS_NO_REF)
  if (!withoutRef.error && withoutRef.data) {
    return withoutRef.data.map((row) => mapPurchaseOrderRow({ ...row, supplier_reference: null }))
  }

  const withoutAccount = await load(PO_COLUMNS_NO_ACCOUNT)
  if (!withoutAccount.error && withoutAccount.data) {
    return withoutAccount.data.map((row) => mapPurchaseOrderRow(row))
  }

  const fallback = await load(PO_COLUMNS_BARE)
  if (fallback.error || !fallback.data) return []
  return fallback.data.map((row) => mapPurchaseOrderRow({ ...row, suppliers: null, supplier_reference: null }))
}

/** Purchase orders linked to cost layers on these packages. Skips the full PO table. */
export async function getPurchaseOrdersForPackages(packageIds: readonly string[]): Promise<PurchaseOrderRow[]> {
  const ids = [...new Set(packageIds.map((id) => id.trim()).filter(Boolean))]
  if (ids.length === 0) return []
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("package_cost_layers")
    .select("purchase_order_id")
    .in("package_id", ids)
    .not("purchase_order_id", "is", null)
  if (error || !data) return []
  const purchaseOrderIds = [
    ...new Set(
      data
        .map((row) => (typeof row.purchase_order_id === "string" ? row.purchase_order_id.trim() : ""))
        .filter(Boolean),
    ),
  ]
  return getPurchaseOrders(purchaseOrderIds)
}

export async function getPurchaseOrderById(id: string): Promise<PurchaseOrderRow | null> {
  noStore()
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("purchase_orders")
    .select(PO_COLUMNS)
    .eq("id", id)
    .maybeSingle()
  if (!error && data) return mapPurchaseOrderRow(data)

  const withoutPayment = await supabase
    .from("purchase_orders")
    .select(PO_COLUMNS_NO_PAYMENT)
    .eq("id", id)
    .maybeSingle()
  if (!withoutPayment.error && withoutPayment.data) {
    return mapPurchaseOrderRow(withoutPayment.data)
  }

  const withoutOpsDates = await supabase
    .from("purchase_orders")
    .select(PO_COLUMNS_NO_OPS_DATES)
    .eq("id", id)
    .maybeSingle()
  if (!withoutOpsDates.error && withoutOpsDates.data) {
    return mapPurchaseOrderRow(withoutOpsDates.data)
  }

  const withoutReceived = await supabase
    .from("purchase_orders")
    .select(PO_COLUMNS_NO_RECEIVED)
    .eq("id", id)
    .maybeSingle()
  if (!withoutReceived.error && withoutReceived.data) {
    return mapPurchaseOrderRow(withoutReceived.data)
  }

  const withoutRef = await supabase
    .from("purchase_orders")
    .select(PO_COLUMNS_NO_REF)
    .eq("id", id)
    .maybeSingle()
  if (!withoutRef.error && withoutRef.data) {
    return mapPurchaseOrderRow({ ...withoutRef.data, supplier_reference: null })
  }
  return null
}

export async function getPurchaseOrderDocuments(
  purchaseOrderIds: readonly string[],
): Promise<Map<string, PurchaseOrderDocumentRow[]>> {
  const out = new Map<string, PurchaseOrderDocumentRow[]>()
  if (purchaseOrderIds.length === 0) return out
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("purchase_order_documents")
    .select(PO_DOC_COLUMNS)
    .in("purchase_order_id", purchaseOrderIds)
    .order("uploaded_at", { ascending: false })
  if (error || !data) return out
  for (const raw of data) {
    const row = raw as PurchaseOrderDocumentRow
    const list = out.get(row.purchase_order_id) ?? []
    list.push(row)
    out.set(row.purchase_order_id, list)
  }
  return out
}

export async function getPurchaseOrderUsage(
  purchaseOrderIds: readonly string[],
): Promise<Map<string, PurchaseOrderUsage>> {
  const out = new Map<string, PurchaseOrderUsage>()
  if (purchaseOrderIds.length === 0) return out
  const supabase = await createClient()
  type UsageLayerRow = {
    id: string
    package_id: string
    purchase_order_id: string
    quantity: number | string
    quantity_remaining: number | string
    unit_cost: number | string | null
    unit_cost_confirmed?: boolean | null
    currency: string | null
    created_at: string
  }
  const withConfirmation =
    "id, package_id, purchase_order_id, quantity, quantity_remaining, unit_cost, unit_cost_confirmed, currency, created_at"
  const withoutConfirmation =
    "id, package_id, purchase_order_id, quantity, quantity_remaining, unit_cost, currency, created_at"
  const first = await supabase
    .from("package_cost_layers")
    .select(withConfirmation)
    .in("purchase_order_id", purchaseOrderIds)
    .order("created_at", { ascending: true })
  let data = (first.data ?? null) as UsageLayerRow[] | null
  let error = first.error
  if (error && error.message.toLowerCase().includes("unit_cost_confirmed")) {
    const retry = await supabase
      .from("package_cost_layers")
      .select(withoutConfirmation)
      .in("purchase_order_id", purchaseOrderIds)
      .order("created_at", { ascending: true })
    data = (retry.data ?? null) as UsageLayerRow[] | null
    error = retry.error
  }
  if (error || !data) return out

  const layersByPo = new Map<string, UsageLayerRow[]>()
  for (const raw of data) {
    const row = raw as {
      id: string
      package_id: string
      purchase_order_id: string
      quantity: number | string
      quantity_remaining: number | string
      unit_cost: number | string | null
      currency: string | null
    }
    const poId = row.purchase_order_id
    const entry = out.get(poId) ?? emptyUsage(poId)
    const purchased = Math.max(0, Math.floor(Number(row.quantity) || 0))
    const remaining = Math.max(0, Math.floor(Number(row.quantity_remaining) || 0))
    entry.layer_count += 1
    entry.quantity_purchased += purchased
    entry.quantity_remaining += remaining
    if (!entry.package_ids.includes(row.package_id)) {
      entry.package_ids.push(row.package_id)
    }
    out.set(poId, entry)
    const list = layersByPo.get(poId) ?? []
    list.push(raw)
    layersByPo.set(poId, list)
  }

  const packageIds = [...new Set(data.map((row) => String((row as { package_id: string }).package_id)))]
  if (packageIds.length === 0) return out

  const { data: packages } = await supabase.from("packages").select("id, name, race_id").in("id", packageIds)
  const packageById = new Map(
    (packages ?? []).map((pkg) => [
      String((pkg as { id: string }).id),
      pkg as { id: string; name: string; race_id: string | null },
    ]),
  )
  const raceIds = [
    ...new Set(
      [...packageById.values()]
        .map((pkg) => pkg.race_id)
        .filter((id): id is string => Boolean(id)),
    ),
  ]
  const raceNameById = new Map<string, string>()
  if (raceIds.length > 0) {
    const { data: races } = await supabase.from("races").select("id, name, season").in("id", raceIds)
    for (const race of races ?? []) {
      const row = race as { id: string; name: string; season: number | null }
      raceNameById.set(row.id, eventSeasonLabel(row.name, row.season))
    }
  }

  for (const [poId, layers] of layersByPo) {
    const entry = out.get(poId)
    if (!entry) continue
    entry.lines = layers
      .map((raw) => {
        const row = raw as {
          id: string
          package_id: string
          quantity: number | string
          quantity_remaining: number | string
          unit_cost: number | string | null
          unit_cost_confirmed?: boolean | null
          currency: string | null
        }
        const pkg = packageById.get(row.package_id)
        const eventName = pkg?.race_id ? (raceNameById.get(pkg.race_id) ?? "Unknown event") : "Unknown event"
        return {
          layerId: String(row.id),
          packageId: row.package_id,
          packageName: pkg?.name?.trim() || "Unknown product",
          raceId: pkg?.race_id ?? null,
          eventName,
          quantityPurchased: Math.max(0, Math.floor(Number(row.quantity) || 0)),
          quantityRemaining: Math.max(0, Math.floor(Number(row.quantity_remaining) || 0)),
          unitCost: Number(row.unit_cost) || 0,
          unitCostConfirmed: row.unit_cost_confirmed === true,
          currency: String(row.currency ?? "USD") || "USD",
        }
      })
      .sort((a, b) => {
        const eventCmp = a.eventName.localeCompare(b.eventName, undefined, { sensitivity: "base" })
        if (eventCmp !== 0) return eventCmp
        const nameCmp = a.packageName.localeCompare(b.packageName, undefined, { sensitivity: "base" })
        if (nameCmp !== 0) return nameCmp
        return a.layerId.localeCompare(b.layerId)
      })
  }

  return out
}

export async function getPurchaseOrderProductOptions(): Promise<PurchaseOrderProductOption[]> {
  noStore()
  const supabase = await createClient()
  const { data: packages, error } = await supabase
    .from("packages")
    .select("id, name, race_id, duration, inventory_group_id, shell_parent_package_id")
    .order("name")
  if (error || !packages) return []

  const usable = (packages as Array<{
    id: string
    name: string | null
    race_id: string | null
    duration: string | null
    inventory_group_id: string | null
    shell_parent_package_id: string | null
  }>).filter((pkg) => !pkg.shell_parent_package_id)

  const threeDayByGroup = new Set(
    usable
      .filter((pkg) => pkg.inventory_group_id && pkg.duration === "3_day")
      .map((pkg) => pkg.inventory_group_id as string),
  )
  const stockPackages = usable.filter((pkg) => {
    if (!pkg.inventory_group_id || pkg.duration === "3_day") return true
    return !threeDayByGroup.has(pkg.inventory_group_id)
  })

  const raceIds = [...new Set(stockPackages.map((pkg) => pkg.race_id).filter((id): id is string => Boolean(id)))]
  const raceNameById = new Map<string, string>()
  if (raceIds.length > 0) {
    const { data: races } = await supabase.from("races").select("id, name, season").in("id", raceIds)
    for (const race of races ?? []) {
      const row = race as { id: string; name: string; season: number | null }
      raceNameById.set(row.id, eventSeasonLabel(row.name, row.season))
    }
  }

  return stockPackages
    .map((pkg) => ({
      id: pkg.id,
      name: pkg.name?.trim() || "Untitled product",
      eventName: pkg.race_id ? (raceNameById.get(pkg.race_id) ?? "Unknown event") : "Unknown event",
    }))
    .sort((a, b) => {
      const eventCmp = a.eventName.localeCompare(b.eventName, undefined, { sensitivity: "base" })
      if (eventCmp !== 0) return eventCmp
      return a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
    })
}

export async function getPurchaseOrdersWithMeta(): Promise<PurchaseOrderWithMeta[]> {
  const orders = await getPurchaseOrders()
  if (orders.length === 0) return []
  const ids = orders.map((o) => o.id)
  const [docs, usage] = await Promise.all([
    getPurchaseOrderDocuments(ids),
    getPurchaseOrderUsage(ids),
  ])
  return orders.map((o) => ({
    ...o,
    documents: docs.get(o.id) ?? [],
    usage: usage.get(o.id) ?? emptyUsage(o.id),
  }))
}

/** Create and link a purchase order for every cost layer on this package that is missing one. */
export async function ensurePurchaseOrdersForPackageLayers(packageId: string): Promise<number> {
  const id = packageId.trim()
  if (!id) return 0
  const supabase = await createClient()
  const ledger = await resolveLinkedStockLedger(supabase, id)
  if (ledger.usedParentLedger) return 0
  const { data: layers, error } = await supabase
    .from("package_cost_layers")
    .select("id, source, note, received_at, purchase_order_id")
    .eq("package_id", id)
    .is("purchase_order_id", null)
  if (error || !layers || layers.length === 0) return 0

  let created = 0
  for (const layer of layers) {
    const supplier = (String(layer.source ?? "").trim() || "Unknown supplier").slice(0, 200)
    const poNumber = generatePurchaseOrderNumber()
    const note = String(layer.note ?? "").trim().slice(0, 5000) || "Auto-created from stock purchase"
    const { data: poId, error: createErr } = await supabase.rpc("admin_create_purchase_order", {
      p_po_number: poNumber,
      p_supplier: supplier,
      p_issued_at: issuedDateFromReceivedAt(layer.received_at as string | null),
      p_note: note,
    })
    if (createErr || !poId) {
      console.warn(
        "[purchase-order] auto-create for layer failed:",
        createErr?.message ?? "missing id",
      )
      continue
    }
    const resolvedId = String(poId)
    const { error: linkErr } = await supabase.rpc("admin_set_cost_layer_purchase_order", {
      p_layer_id: layer.id,
      p_purchase_order_id: resolvedId,
      p_clear: false,
    })
    if (linkErr) {
      console.warn("[purchase-order] link layer failed:", linkErr.message)
      continue
    }
    const linked = await linkPurchaseOrderSupplier(supabase, resolvedId, supplier)
    if (!linked.ok) {
      console.warn("[purchase-order] supplier link failed:", linked.message)
    }
    created += 1
  }
  return created
}

/** Purchase orders with at least one zero buy price that staff have not confirmed. */
export async function countPurchaseOrdersAwaitingBuyPrice(): Promise<number> {
  const supabase = await createClient()
  // Inner-join filter counts each matching PO once, without downloading the layers.
  const headCount = await supabase
    .from("purchase_orders")
    .select("id, package_cost_layers!package_cost_layers_purchase_order_id_fkey!inner(id)", {
      count: "exact",
      head: true,
    })
    .eq("package_cost_layers.unit_cost", 0)
    .eq("package_cost_layers.unit_cost_confirmed", false)
  if (!headCount.error && typeof headCount.count === "number") return headCount.count
  const confirmed = await fetchAllRows<{ purchase_order_id: string }>((from, to) =>
    supabase
      .from("package_cost_layers")
      .select("purchase_order_id")
      .eq("unit_cost", 0)
      .eq("unit_cost_confirmed", false)
      .not("purchase_order_id", "is", null)
      .order("id")
      .range(from, to),
  )
  if (!confirmed.error) {
    return new Set((confirmed.data ?? []).map((row) => row.purchase_order_id).filter(Boolean)).size
  }
  if (!confirmed.error.message.toLowerCase().includes("unit_cost_confirmed")) return 0
  const fallback = await fetchAllRows<{ purchase_order_id: string }>((from, to) =>
    supabase
      .from("package_cost_layers")
      .select("purchase_order_id")
      .eq("unit_cost", 0)
      .not("purchase_order_id", "is", null)
      .order("id")
      .range(from, to),
  )
  if (fallback.error) return 0
  return new Set((fallback.data ?? []).map((row) => row.purchase_order_id).filter(Boolean)).size
}
