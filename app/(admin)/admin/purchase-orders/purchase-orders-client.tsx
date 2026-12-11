"use client"

import { useEffect, useMemo, useRef, useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { AlertTriangle, ArrowUpDown, CircleAlert, CircleDollarSign, Clock3, PackageCheck, Receipt, Upload } from "lucide-react"
import { toast } from "sonner"
import {
  createPurchaseOrder,
  deletePurchaseOrder,
  deletePurchaseOrderDocument,
  getPurchaseOrderDocumentDownloadUrl,
  setPurchaseOrderBuyPriceConfirmed,
  setPurchaseOrderContractInvoiceReceived,
  setPurchaseOrderPaid,
  updatePurchaseOrder,
  uploadPurchaseOrderDocument,
} from "@/app/(admin)/actions"
import { PurchaseBulkUploadModal } from "@/app/(admin)/admin/purchase-orders/bulk-upload-modal"
import { adminPackagePath } from "@/lib/admin/package-link"
import { purchaseOrderHasContractInvoice } from "@/lib/admin/purchase-order-contract-invoice"
import {
  purchaseOrderBuyPriceState,
  type PurchaseOrderBuyPriceFilter,
  type PurchaseOrderBuyPriceState,
} from "@/lib/admin/purchase-order-buy-price"
import {
  calendarTodayIso,
  purchaseOrderIsPaid,
  purchaseOrderPaymentKind,
  purchaseOrderPaymentLabel,
  purchaseOrderPaymentTone,
  type PurchaseOrderPaymentFilter,
} from "@/lib/admin/purchase-order-payment"
import type { PurchaseOrderProductOption, PurchaseOrderStockLine, PurchaseOrderWithMeta } from "@/lib/admin/purchase-orders"
import { PurchaseOrderStockEditor, PurchaseOrderDraftLines, emptyDraftPurchaseLine } from "@/app/(admin)/admin/purchase-orders/purchase-order-stock-editor"
import { adminSupplierPath } from "@/lib/crm/profile-links"
import { CompanySupplierSelect } from "@/components/admin/company-supplier-select"
import { AdminDesktopTable, AdminMobileList, AdminStatCard, AdminStats, StatusPill } from "@/components/admin/admin-page-kit"
import type { CrmCompanyOption } from "@/lib/crm/deals"
import { usePersistedAdminFilters } from "@/lib/admin/use-persisted-admin-filters"
import { pageSearchProps } from "@/lib/browser/laptop-qol"

const STOCK_PREVIEW_LIMIT = 3
const PO_TABLE_COLSPAN = 13

type SortKey = "poNumber" | "issuedAt" | "paymentDue"
type AttachedFilter = "" | "yes" | "no"
type PaymentFilter = "" | PurchaseOrderPaymentFilter
type BuyPriceFilter = "" | PurchaseOrderBuyPriceFilter

type PoFilters = {
  search: string
  supplier: string
  event: string
  product: string
  attached: AttachedFilter
  payment: PaymentFilter
  buyPrice: BuyPriceFilter
}

const EMPTY_FILTERS: PoFilters = {
  search: "",
  supplier: "",
  event: "",
  product: "",
  attached: "",
  payment: "",
  buyPrice: "",
}

const DEFAULT_PO_LIST = {
  ...EMPTY_FILTERS,
  sortKey: "issuedAt" as SortKey,
  sortDescending: true,
}

function formatDate(iso: string | null): string {
  if (!iso) return "—"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "—"
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
}

function formatBytes(bytes: number | null): string {
  if (bytes == null) return "—"
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function uniqueSorted(values: Array<string | null | undefined>): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value?.trim())))].sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: "base" }),
  )
}

function comparePoNumber(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
}

function resolveInitialExpandedId(
  orders: PurchaseOrderWithMeta[],
  initialPo: string | null,
): string | null {
  const key = initialPo?.trim()
  if (!key) return null
  const match = orders.find((o) => o.id === key || o.po_number === key)
  return match?.id ?? null
}

export function PurchaseOrdersClient({
  orders,
  companies,
  products,
  initialPo = null,
  initialPayment = null,
  initialBuyPrice = null,
}: {
  orders: PurchaseOrderWithMeta[]
  companies: CrmCompanyOption[]
  products: PurchaseOrderProductOption[]
  initialPo?: string | null
  initialPayment?: PurchaseOrderPaymentFilter | null
  initialBuyPrice?: PurchaseOrderBuyPriceFilter | null
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [showCreate, setShowCreate] = useState(false)
  const [showBulkUpload, setShowBulkUpload] = useState(false)
  const [expandedId, setExpandedId] = useState<string | null>(() =>
    resolveInitialExpandedId(orders, initialPo),
  )
  const [editingId, setEditingId] = useState<string | null>(null)
  const [listState, setListState] = usePersistedAdminFilters(
    "zk-admin-po-filters-v1",
    DEFAULT_PO_LIST,
    initialPayment || initialBuyPrice
      ? {
          override: {
            ...(initialPayment
              ? { payment: initialPayment, sortKey: "paymentDue" as SortKey, sortDescending: false }
              : {}),
            ...(initialBuyPrice ? { buyPrice: initialBuyPrice } : {}),
          },
        }
      : undefined,
  )
  const { sortKey, sortDescending, ...filters } = listState
  const [optimisticReceived, setOptimisticReceived] = useState<Record<string, boolean>>({})
  const [optimisticPaidAt, setOptimisticPaidAt] = useState<Record<string, string | null>>({})
  const [optimisticBuyPrice, setOptimisticBuyPrice] = useState<Record<string, boolean>>({})

  // Create form state
  const [newPoNumber, setNewPoNumber] = useState("")
  const [newSupplierAccountId, setNewSupplierAccountId] = useState("")
  const [newSupplierReference, setNewSupplierReference] = useState("")
  const [newIssuedAt, setNewIssuedAt] = useState("")
  const [newGuestDetailsDeadline, setNewGuestDetailsDeadline] = useState("")
  const [newTicketsReceivedAt, setNewTicketsReceivedAt] = useState("")
  const [newPaymentDueDate, setNewPaymentDueDate] = useState("")
  const [newPaidAt, setNewPaidAt] = useState("")
  const [newNote, setNewNote] = useState("")
  const [newFiles, setNewFiles] = useState<File[]>([])
  const [newLines, setNewLines] = useState(() => [emptyDraftPurchaseLine()])
  const createFileInputRef = useRef<HTMLInputElement>(null)

  // Edit form state (mirrored per-row)
  const [editPoNumber, setEditPoNumber] = useState("")
  const [editSupplierAccountId, setEditSupplierAccountId] = useState("")
  const [editSupplierReference, setEditSupplierReference] = useState("")
  const [editIssuedAt, setEditIssuedAt] = useState("")
  const [editGuestDetailsDeadline, setEditGuestDetailsDeadline] = useState("")
  const [editTicketsReceivedAt, setEditTicketsReceivedAt] = useState("")
  const [editPaymentDueDate, setEditPaymentDueDate] = useState("")
  const [editPaidAt, setEditPaidAt] = useState("")
  const [editNote, setEditNote] = useState("")
  const scrolledToPo = useRef(false)
  const focusedPoId = resolveInitialExpandedId(orders, initialPo)

  useEffect(() => {
    scrolledToPo.current = false
    const next = resolveInitialExpandedId(orders, initialPo)
    if (next) setExpandedId(next)
  }, [initialPo, orders])

  useEffect(() => {
    setOptimisticReceived((current) => {
      if (Object.keys(current).length === 0) return current
      const next = { ...current }
      let changed = false
      for (const po of orders) {
        if (next[po.id] === purchaseOrderHasContractInvoice(po)) {
          delete next[po.id]
          changed = true
        }
      }
      return changed ? next : current
    })
  }, [orders])

  useEffect(() => {
    setOptimisticPaidAt((current) => {
      if (Object.keys(current).length === 0) return current
      const next = { ...current }
      let changed = false
      for (const po of orders) {
        if (Object.prototype.hasOwnProperty.call(next, po.id) && next[po.id] === po.paid_at) {
          delete next[po.id]
          changed = true
        }
      }
      return changed ? next : current
    })
  }, [orders])

  function contractInvoiceReceived(po: PurchaseOrderWithMeta): boolean {
    if (Object.prototype.hasOwnProperty.call(optimisticReceived, po.id)) {
      return optimisticReceived[po.id]!
    }
    return purchaseOrderHasContractInvoice(po)
  }

  function withPayment(po: PurchaseOrderWithMeta): PurchaseOrderWithMeta {
    if (!Object.prototype.hasOwnProperty.call(optimisticPaidAt, po.id)) return po
    return { ...po, paid_at: optimisticPaidAt[po.id] ?? null }
  }

  function buyPriceLines(po: PurchaseOrderWithMeta) {
    if (!Object.prototype.hasOwnProperty.call(optimisticBuyPrice, po.id)) return po.usage.lines
    const confirmed = optimisticBuyPrice[po.id] === true
    return po.usage.lines.map((line) =>
      line.unitCost === 0 ? { ...line, unitCostConfirmed: confirmed } : line,
    )
  }

  function buyPriceState(po: PurchaseOrderWithMeta): PurchaseOrderBuyPriceState {
    return purchaseOrderBuyPriceState(buyPriceLines(po))
  }

  const supplierOptions = useMemo(() => uniqueSorted(orders.map((o) => o.supplier)), [orders])
  const eventOptions = useMemo(
    () => uniqueSorted(orders.flatMap((o) => o.usage.lines.map((line) => line.eventName))),
    [orders],
  )
  const productOptions = useMemo(
    () => uniqueSorted(orders.flatMap((o) => o.usage.lines.map((line) => line.packageName))),
    [orders],
  )
  const filtersActive =
    Boolean(filters.search.trim()) ||
    Boolean(filters.supplier) ||
    Boolean(filters.event) ||
    Boolean(filters.product) ||
    Boolean(filters.attached) ||
    Boolean(filters.payment) ||
    Boolean(filters.buyPrice)
  const awaitingDocs = orders.filter((order) => !contractInvoiceReceived(order)).length
  const overduePayments = orders.filter((order) => purchaseOrderPaymentKind(withPayment(order)) === "overdue").length
  const unpaidPayments = orders.filter((order) => !purchaseOrderIsPaid(withPayment(order))).length
  const awaitingBuyPrice = orders.filter((order) => buyPriceState(order) === "awaiting").length
  const totalUnits = orders.reduce((sum, order) => sum + order.usage.quantity_purchased, 0)
  const remainingUnits = orders.reduce((sum, order) => sum + order.usage.quantity_remaining, 0)

  const filteredOrders = useMemo(() => {
    const q = filters.search.trim().toLowerCase()
    const matched = orders.filter((o) => {
      if (filters.supplier && o.supplier !== filters.supplier) return false
      const received = contractInvoiceReceived(o)
      if (filters.attached === "yes" && !received) return false
      if (filters.attached === "no" && received) return false
      const paymentKind = purchaseOrderPaymentKind(withPayment(o))
      if (filters.payment === "paid" && paymentKind !== "paid") return false
      if (filters.payment === "unpaid" && paymentKind === "paid") return false
      if (filters.payment === "overdue" && paymentKind !== "overdue") return false
      if (filters.buyPrice === "awaiting" && buyPriceState(o) !== "awaiting") return false
      const previewLines = matchingStockLines(o.usage.lines, filters)
      if ((filters.event || filters.product) && previewLines.length === 0) return false
      if (!q) return true
      const hay = [
        o.po_number,
        o.supplier_reference ?? "",
        o.supplier,
        o.note ?? "",
        ...previewLines.map((line) => line.packageName),
        ...previewLines.map((line) => line.eventName),
      ]
        .join(" ")
        .toLowerCase()
      return hay.includes(q)
    })
    const dir = sortDescending ? -1 : 1
    return [...matched].sort((a, b) => {
      if (sortKey === "poNumber") return dir * comparePoNumber(a.po_number, b.po_number)
      if (sortKey === "paymentDue") {
        const rank = (po: PurchaseOrderWithMeta) => {
          const paid = purchaseOrderIsPaid(withPayment(po))
          const due = po.payment_due_date ?? ""
          if (!paid && due) return `0-${due}`
          if (!paid) return "1-"
          return `2-${withPayment(po).paid_at ?? ""}`
        }
        const cmp = rank(a).localeCompare(rank(b))
        if (cmp !== 0) return dir * cmp
        return dir * comparePoNumber(a.po_number, b.po_number)
      }
      const aDate = a.issued_at ?? ""
      const bDate = b.issued_at ?? ""
      if (!aDate && !bDate) return dir * comparePoNumber(a.po_number, b.po_number)
      if (!aDate) return 1
      if (!bDate) return -1
      return dir * aDate.localeCompare(bDate)
    })
  }, [filters, optimisticBuyPrice, optimisticPaidAt, optimisticReceived, orders, sortDescending, sortKey])

  const visibleOrders = useMemo(() => {
    if (!focusedPoId) return filteredOrders
    if (filteredOrders.some((order) => order.id === focusedPoId)) return filteredOrders
    const focused = orders.find((order) => order.id === focusedPoId)
    return focused ? [focused, ...filteredOrders] : filteredOrders
  }, [filteredOrders, focusedPoId, orders])

  useEffect(() => {
    if (!focusedPoId || scrolledToPo.current) return
    const timer = window.setTimeout(() => {
      const desktop = document.getElementById(`po-${focusedPoId}`)
      const mobile = document.getElementById(`po-mobile-${focusedPoId}`)
      const el = [desktop, mobile].find((node) => {
        if (!node) return false
        const box = node.getBoundingClientRect()
        return box.width > 0 || box.height > 0
      })
      if (!el) return
      scrolledToPo.current = true
      el.scrollIntoView({ block: "center" })
    }, 50)
    return () => window.clearTimeout(timer)
  }, [focusedPoId, visibleOrders])

  function toggleSort(next: SortKey) {
    setListState((current) => {
      if (current.sortKey === next) {
        return { ...current, sortDescending: !current.sortDescending }
      }
      return { ...current, sortKey: next, sortDescending: next === "issuedAt" }
    })
  }

  function resetCreate() {
    setNewPoNumber("")
    setNewSupplierAccountId("")
    setNewSupplierReference("")
    setNewIssuedAt("")
    setNewGuestDetailsDeadline("")
    setNewTicketsReceivedAt("")
    setNewPaymentDueDate("")
    setNewPaidAt("")
    setNewNote("")
    setNewFiles([])
    setNewLines([emptyDraftPurchaseLine()])
    if (createFileInputRef.current) createFileInputRef.current.value = ""
  }

  function submitCreate() {
    if (!newSupplierAccountId) {
      toast.error("Select a company as the supplier.")
      return
    }
    const lines = newLines
      .filter((line) => line.packageId && line.quantity.trim() !== "" && line.unitCost.trim() !== "")
      .map((line) => ({
        packageId: line.packageId,
        quantity: Math.floor(Number(line.quantity)),
        unitCost: Number(line.unitCost),
      }))
    if (lines.length === 0) {
      toast.error("Add at least one product with quantity and buy price.")
      return
    }
    if (lines.some((line) => !Number.isFinite(line.quantity) || line.quantity <= 0)) {
      toast.error("Each product needs a positive whole-number quantity.")
      return
    }
    if (lines.some((line) => !Number.isFinite(line.unitCost) || line.unitCost < 0)) {
      toast.error("Each product needs a non-negative buy price.")
      return
    }
    start(async () => {
      const res = await createPurchaseOrder({
        poNumber: newPoNumber.trim() || null,
        supplierAccountId: newSupplierAccountId,
        supplierReference: newSupplierReference.trim() || null,
        issuedAt: newIssuedAt.trim() || null,
        guestDetailsDeadline: newGuestDetailsDeadline.trim() || null,
        ticketsReceivedAt: newTicketsReceivedAt.trim() || null,
        paymentDueDate: newPaymentDueDate.trim() || null,
        paidAt: newPaidAt.trim() || null,
        note: newNote.trim() || null,
        lines,
      })
      if (!res.ok) {
        toast.error(res.message)
        return
      }
      const files = [...newFiles]
      let uploadFailed = 0
      for (const file of files) {
        const fd = new FormData()
        fd.set("purchaseOrderId", res.id)
        fd.set("file", file)
        const uploaded = await uploadPurchaseOrderDocument(fd)
        if (!uploaded.ok) uploadFailed += 1
      }
      if (uploadFailed > 0) {
        toast.success("Purchase order created, but some attachments failed to upload.")
      } else {
        toast.success(files.length > 0 ? "Purchase order created with attachments." : "Purchase order created.")
      }
      resetCreate()
      setShowCreate(false)
      router.refresh()
    })
  }

  function startEdit(po: PurchaseOrderWithMeta) {
    setEditingId(po.id)
    setEditPoNumber(po.po_number)
    setEditSupplierAccountId(po.supplier_account_id ?? "")
    setEditSupplierReference(po.supplier_reference ?? "")
    setEditIssuedAt(po.issued_at ?? "")
    setEditGuestDetailsDeadline(po.guest_details_deadline ?? "")
    setEditTicketsReceivedAt(po.tickets_received_at ?? "")
    setEditPaymentDueDate(po.payment_due_date ?? "")
    setEditPaidAt(withPayment(po).paid_at ?? "")
    setEditNote(po.note ?? "")
    setExpandedId(po.id)
  }

  function submitEdit(po: PurchaseOrderWithMeta) {
    if (!editSupplierAccountId) {
      toast.error("Select a company as the supplier.")
      return
    }
    const clearIssuedAt = !editIssuedAt.trim()
    start(async () => {
      const res = await updatePurchaseOrder({
        id: po.id,
        poNumber: editPoNumber.trim(),
        supplierAccountId: editSupplierAccountId,
        supplierReference: editSupplierReference.trim() || null,
        issuedAt: editIssuedAt.trim() || null,
        clearIssuedAt,
        guestDetailsDeadline: editGuestDetailsDeadline.trim() || null,
        ticketsReceivedAt: editTicketsReceivedAt.trim() || null,
        paymentDueDate: editPaymentDueDate.trim() || null,
        paidAt: editPaidAt.trim() || null,
        note: editNote,
      })
      if (!res.ok) {
        toast.error(res.message)
        return
      }
      toast.success("Purchase order updated.")
      setEditingId(null)
      router.refresh()
    })
  }

  function confirmDelete(po: PurchaseOrderWithMeta) {
    const sold = po.usage.quantity_purchased - po.usage.quantity_remaining
    if (sold > 0) {
      toast.error(
        `Cannot delete this purchase order because ${sold} unit${sold === 1 ? "" : "s"} from it ${sold === 1 ? "has" : "have"} already been sold.`,
      )
      return
    }
    const units = po.usage.quantity_purchased
    const stockNote =
      units > 0
        ? ` This will also remove its stock (${units} unit${units === 1 ? "" : "s"}).`
        : ""
    if (!window.confirm(`Delete PO "${po.po_number}"?${stockNote} Attachments will be removed as well.`)) return
    start(async () => {
      const res = await deletePurchaseOrder(po.id)
      if (!res.ok) {
        toast.error(res.message)
        return
      }
      toast.success(units > 0 ? "Purchase order and stock removed." : "Purchase order deleted.")
      router.refresh()
    })
  }

  async function openDocument(documentId: string) {
    const res = await getPurchaseOrderDocumentDownloadUrl(documentId)
    if (!res.ok) {
      toast.error(res.message)
      return
    }
    window.open(res.url, "_blank", "noopener,noreferrer")
  }

  function removeDocument(documentId: string) {
    if (!window.confirm("Remove this attachment?")) return
    start(async () => {
      const res = await deletePurchaseOrderDocument(documentId)
      if (!res.ok) {
        toast.error(res.message)
        return
      }
      toast.success("Attachment removed.")
      router.refresh()
    })
  }

  function toggleContractInvoiceReceived(po: PurchaseOrderWithMeta, received: boolean) {
    setOptimisticReceived((current) => ({ ...current, [po.id]: received }))
    start(async () => {
      const res = await setPurchaseOrderContractInvoiceReceived({ id: po.id, received })
      if (!res.ok) {
        setOptimisticReceived((current) => {
          const next = { ...current }
          delete next[po.id]
          return next
        })
        toast.error(res.message)
        return
      }
      router.refresh()
    })
  }

  function togglePaid(po: PurchaseOrderWithMeta, paid: boolean) {
    const paidOn = paid ? calendarTodayIso() : null
    setOptimisticPaidAt((current) => ({ ...current, [po.id]: paidOn }))
    if (editingId === po.id) setEditPaidAt(paidOn ?? "")
    start(async () => {
      const res = await setPurchaseOrderPaid({
        id: po.id,
        paid,
        paidAt: paidOn,
      })
      if (!res.ok) {
        setOptimisticPaidAt((current) => {
          const next = { ...current }
          delete next[po.id]
          return next
        })
        toast.error(res.message)
        return
      }
      router.refresh()
    })
  }

  function toggleBuyPriceConfirmed(po: PurchaseOrderWithMeta, confirmed: boolean) {
    setOptimisticBuyPrice((current) => ({ ...current, [po.id]: confirmed }))
    start(async () => {
      const res = await setPurchaseOrderBuyPriceConfirmed({ id: po.id, confirmed })
      if (!res.ok) {
        setOptimisticBuyPrice((current) => {
          const next = { ...current }
          delete next[po.id]
          return next
        })
        toast.error(res.message)
        return
      }
      toast.success(confirmed ? "Buy price confirmed." : "Buy price confirmation cleared.")
      router.refresh()
    })
  }

  return (
    <div className="space-y-3">
      <AdminStats className="sm:grid-cols-2 xl:grid-cols-3">
        <AdminStatCard icon={PackageCheck} value={orders.length} label="Open purchase orders" tone="blue" />
        <AdminStatCard
          icon={Clock3}
          value={awaitingDocs}
          label="Awaiting supplier confirmation"
          tone="amber"
          hint={filters.attached === "no" ? "Showing POs without a contract" : "Click to filter"}
          active={filters.attached === "no"}
          onClick={() =>
            setListState((current) => ({
              ...current,
              attached: current.attached === "no" ? "" : "no",
            }))
          }
        />
        <AdminStatCard
          icon={CircleAlert}
          value={overduePayments}
          label="Overdue to pay"
          tone="red"
          hint={
            filters.payment === "overdue"
              ? "Showing overdue purchase orders"
              : unpaidPayments > 0
                ? `${unpaidPayments} unpaid in total. Click to filter overdue.`
                : "Click to filter"
          }
          active={filters.payment === "overdue"}
          onClick={() =>
            setListState((current) =>
              current.payment === "overdue"
                ? { ...current, payment: "" }
                : { ...current, payment: "overdue", sortKey: "paymentDue", sortDescending: false },
            )
          }
        />
        <AdminStatCard
          icon={Receipt}
          value={awaitingBuyPrice}
          label="Purchase orders awaiting buy price"
          tone="amber"
          hint={
            filters.buyPrice === "awaiting"
              ? "Showing purchase orders that still need a confirmed buy price"
              : "Zero counts once you tick confirmed buy price"
          }
          active={filters.buyPrice === "awaiting"}
          onClick={() =>
            setListState((current) => ({
              ...current,
              buyPrice: current.buyPrice === "awaiting" ? "" : "awaiting",
            }))
          }
        />
        <AdminStatCard icon={CircleDollarSign} value={totalUnits} label="Purchased units tracked" tone="green" />
        <AdminStatCard icon={AlertTriangle} value={remainingUnits} label="Units remaining to sell" tone="red" />
      </AdminStats>
    <div className="overflow-hidden rounded-lg border border-[#eceef1] bg-white">
      <div className="flex flex-wrap items-center gap-2 border-b border-[#eceef1] p-3">
        <input
          type="search"
          {...pageSearchProps}
          placeholder="Search internal PO, contract/invoice, supplier, product…"
          value={filters.search}
          onChange={(e) => setListState((current) => ({ ...current, search: e.target.value }))}
          className="h-8 w-full min-w-0 flex-1 sm:min-w-[240px] max-w-md px-3 rounded-md border border-[#e4e6ea] bg-white text-[10px] outline-none focus:border-primary/40"
        />
        <select
          value={filters.supplier}
          onChange={(e) => setListState((current) => ({ ...current, supplier: e.target.value }))}
          className="h-8 max-w-[170px] rounded-md border border-[#e4e6ea] bg-white px-2 text-[9px] text-[#62666e]"
        >
          <option value="">All suppliers</option>
          {supplierOptions.map((supplier) => (
            <option key={supplier} value={supplier}>
              {supplier}
            </option>
          ))}
        </select>
        <select
          value={filters.event}
          onChange={(e) => setListState((current) => ({ ...current, event: e.target.value }))}
          className="h-8 max-w-[190px] rounded-md border border-[#e4e6ea] bg-white px-2 text-[9px] text-[#62666e]"
        >
          <option value="">All events</option>
          {eventOptions.map((event) => (
            <option key={event} value={event}>
              {event}
            </option>
          ))}
        </select>
        <select
          value={filters.product}
          onChange={(e) => setListState((current) => ({ ...current, product: e.target.value }))}
          className="h-8 max-w-[190px] rounded-md border border-[#e4e6ea] bg-white px-2 text-[9px] text-[#62666e]"
        >
          <option value="">All products</option>
          {productOptions.map((product) => (
            <option key={product} value={product}>
              {product}
            </option>
          ))}
        </select>
        <select
          value={filters.attached}
          onChange={(e) =>
            setListState((current) => ({ ...current, attached: e.target.value as AttachedFilter }))
          }
          className="h-8 max-w-[190px] rounded-md border border-[#e4e6ea] bg-white px-2 text-[9px] text-[#62666e]"
        >
          <option value="">All contracts</option>
          <option value="yes">Contract attached</option>
          <option value="no">No contract attached</option>
        </select>
        <select
          value={filters.payment}
          onChange={(e) =>
            setListState((current) => ({ ...current, payment: e.target.value as PaymentFilter }))
          }
          className="h-8 max-w-[170px] rounded-md border border-[#e4e6ea] bg-white px-2 text-[9px] text-[#62666e]"
        >
          <option value="">All payments</option>
          <option value="unpaid">Unpaid</option>
          <option value="overdue">Overdue</option>
          <option value="paid">Paid</option>
        </select>
        <select
          value={filters.buyPrice}
          onChange={(e) =>
            setListState((current) => ({ ...current, buyPrice: e.target.value as BuyPriceFilter }))
          }
          className="h-8 max-w-[190px] rounded-md border border-[#e4e6ea] bg-white px-2 text-[9px] text-[#62666e]"
        >
          <option value="">All buy prices</option>
          <option value="awaiting">Awaiting buy price</option>
        </select>
        <select
          value={sortKey}
          onChange={(e) => {
            const next = e.target.value as SortKey
            setListState((current) => ({ ...current, sortKey: next, sortDescending: next === "issuedAt" }))
          }}
          className="h-8 rounded-md border border-[#e4e6ea] bg-white px-2 text-[9px] text-[#62666e]"
        >
          <option value="issuedAt">Sort: Issue date</option>
          <option value="paymentDue">Sort: Payment due</option>
          <option value="poNumber">Sort: Internal PO #</option>
        </select>
        <button
          type="button"
          onClick={() => setListState((current) => ({ ...current, sortDescending: !current.sortDescending }))}
          title={sortDescending ? "Descending" : "Ascending"}
          className="flex h-8 w-8 items-center justify-center rounded-md border border-[#e4e6ea] text-[#62666e]"
        >
          <ArrowUpDown className="h-3.5 w-3.5" />
        </button>
        {filtersActive ? (
          <button
            type="button"
            onClick={() => setListState((current) => ({ ...current, ...EMPTY_FILTERS }))}
            className="h-8 rounded-md border border-[#e4e6ea] px-3 text-[9px] text-[#62666e]"
          >
            Clear filters
          </button>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowBulkUpload(true)}
            className="flex h-8 items-center gap-1.5 rounded-md border border-[#e4e6ea] px-3 text-[9px] font-semibold text-[#62666e]"
          >
            <Upload className="h-3.5 w-3.5" /> Bulk upload
          </button>
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="h-8 px-3 rounded-md bg-primary text-white text-[9px] font-semibold"
          >
            {showCreate ? "Cancel" : "New purchase order"}
          </button>
        </div>
      </div>

      {filters.buyPrice === "awaiting" ? (
        <p className="border-b border-[#eceef1] bg-amber-50 px-3 py-2 text-[11px] text-amber-950">
          These purchase orders still need a buy price. Tick confirmed buy price when the amount, including zero, is the real cost. Confirmed prices are included in profit and loss.
        </p>
      ) : null}

      {showCreate ? (
        <div className="space-y-4 border-b border-[#eceef1] bg-[#fafbfc] p-4">
          <div>
            <p className="text-sm font-semibold text-foreground">New purchase order</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              Internal PO # is ours. Put the supplier contract or invoice number in its own field, then add the products you are buying.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <label className="block text-xs text-muted-foreground">
              Internal PO #
              <input
                value={newPoNumber}
                onChange={(e) => setNewPoNumber(e.target.value)}
                placeholder="Leave blank to auto-assign"
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs text-muted-foreground">
              Supplier
              <div className="mt-1">
                <CompanySupplierSelect
                  companies={companies}
                  value={newSupplierAccountId}
                  onChange={setNewSupplierAccountId}
                  disabled={pending}
                />
              </div>
            </label>
            <label className="block text-xs text-muted-foreground">
              Contract / invoice
              <input
                value={newSupplierReference}
                onChange={(e) => setNewSupplierReference(e.target.value)}
                placeholder="Supplier invoice or contract no."
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs text-muted-foreground">
              Issued date
              <input
                type="date"
                value={newIssuedAt}
                onChange={(e) => setNewIssuedAt(e.target.value)}
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs text-muted-foreground">
              Client deadline
              <input
                type="date"
                value={newGuestDetailsDeadline}
                onChange={(e) => setNewGuestDetailsDeadline(e.target.value)}
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
              />
              <span className="mt-1 block text-[10px] leading-relaxed">
                When guest names and headshot photos are due to the supplier.
              </span>
            </label>
            <label className="block text-xs text-muted-foreground">
              Tickets received
              <input
                type="date"
                value={newTicketsReceivedAt}
                onChange={(e) => setNewTicketsReceivedAt(e.target.value)}
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
              />
              <span className="mt-1 block text-[10px] leading-relaxed">
                When the supplier delivered the tickets, if applicable.
              </span>
            </label>
            <label className="block text-xs text-muted-foreground">
              Payment due
              <input
                type="date"
                value={newPaymentDueDate}
                onChange={(e) => setNewPaymentDueDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
              />
              <span className="mt-1 block text-[10px] leading-relaxed">
                When this supplier invoice needs to be paid.
              </span>
            </label>
            <label className="block text-xs text-muted-foreground">
              Paid on
              <input
                type="date"
                value={newPaidAt}
                onChange={(e) => setNewPaidAt(e.target.value)}
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
              />
              <span className="mt-1 block text-[10px] leading-relaxed">
                Leave blank until we have paid. Tick Paid on the list afterwards if easier.
              </span>
            </label>
            <label className="block text-xs text-muted-foreground sm:col-span-2 xl:col-span-4">
              Note
              <textarea
                value={newNote}
                onChange={(e) => setNewNote(e.target.value)}
                className="mt-1 min-h-[60px] w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                placeholder="Payment terms, contact, anything you need to remember."
              />
            </label>
          </div>
          <PurchaseOrderDraftLines products={products} lines={newLines} onChange={setNewLines} />
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">Attachments</p>
            {newFiles.length > 0 ? (
              <ul className="space-y-1">
                {newFiles.map((file, index) => (
                  <li
                    key={`${file.name}-${file.size}-${index}`}
                    className="flex items-center justify-between gap-2 rounded border border-border bg-background px-2 py-1 text-xs"
                  >
                    <span className="truncate">{file.name}</span>
                    <button
                      type="button"
                      onClick={() => setNewFiles((files) => files.filter((_, i) => i !== index))}
                      className="text-[10px] font-medium text-destructive hover:underline"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs italic text-muted-foreground">Attach the signed contract or supplier invoice if you have it.</p>
            )}
            <input
              ref={createFileInputRef}
              type="file"
              accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/jpeg,image/png,image/webp"
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (!file) return
                setNewFiles((files) => [...files, file])
                event.target.value = ""
              }}
              className="text-xs"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              disabled={pending}
              onClick={() => submitCreate()}
              className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
            >
              Create purchase order
            </button>
          </div>
        </div>
      ) : null}

      <AdminDesktopTable>
        <table className="w-full min-w-[1380px] text-[9px]">
          <thead className="bg-[#fafbfc] text-left text-[8px] uppercase tracking-wide text-[#92969e]">
            <tr>
              <th className="px-3 py-2 font-medium">
                <button
                  type="button"
                  onClick={() => toggleSort("poNumber")}
                  className="inline-flex items-center gap-1 uppercase tracking-wide hover:text-[#62666e]"
                >
                  Internal PO #
                  {sortKey === "poNumber" ? <span>{sortDescending ? "↓" : "↑"}</span> : null}
                </button>
              </th>
              <th className="px-3 py-2 font-medium">Supplier</th>
              <th className="px-3 py-2 font-medium min-w-[9.5rem]">Contract / invoice</th>
              <th className="px-3 py-2 font-medium min-w-[8.5rem]">
                <button
                  type="button"
                  onClick={() => toggleSort("paymentDue")}
                  className="inline-flex items-center gap-1 uppercase tracking-wide hover:text-[#62666e]"
                  title="Tick to mark paid. Set a payment due date when you edit the purchase order."
                >
                  Payment
                  {sortKey === "paymentDue" ? <span>{sortDescending ? "↓" : "↑"}</span> : null}
                </button>
              </th>
              <th
                className="px-3 py-2 font-medium whitespace-nowrap"
                title="Tick when the buy price, including zero, is confirmed"
              >
                Buy price
              </th>
              <th className="px-3 py-2 font-medium">
                <button
                  type="button"
                  onClick={() => toggleSort("issuedAt")}
                  className="inline-flex items-center gap-1 uppercase tracking-wide hover:text-[#62666e]"
                >
                  Issued
                  {sortKey === "issuedAt" ? <span>{sortDescending ? "↓" : "↑"}</span> : null}
                </button>
              </th>
              <th
                className="px-3 py-2 font-medium whitespace-nowrap"
                title="When guest names and headshot photos are due to the supplier"
              >
                Client deadline
              </th>
              <th
                className="px-3 py-2 font-medium whitespace-nowrap"
                title="When the supplier delivered the tickets"
              >
                Tickets received
              </th>
              <th className="px-3 py-2 font-medium min-w-[10rem]">Product</th>
              <th className="px-3 py-2 font-medium min-w-[9rem]">Event</th>
              <th className="px-3 py-2 font-medium text-right">Qty bought</th>
              <th className="px-3 py-2 font-medium text-right">Remaining</th>
              <th className="px-3 py-2 font-medium min-w-[8rem]" />
            </tr>
          </thead>
          <tbody>
            {visibleOrders.length === 0 ? (
              <tr>
                <td colSpan={PO_TABLE_COLSPAN} className="px-3 py-6 text-center text-sm text-muted-foreground">
                  {orders.length === 0
                    ? "No purchase orders yet. Create one with the products you are buying."
                    : "No matching purchase orders."}
                </td>
              </tr>
            ) : (
              visibleOrders.map((po) => {
                const paymentPo = withPayment(po)
                return (
                <PurchaseOrderRow
                  key={po.id}
                  po={paymentPo}
                  previewLines={matchingStockLines(po.usage.lines, filters)}
                  expanded={expandedId === po.id}
                  onToggle={() => setExpandedId((cur) => (cur === po.id ? null : po.id))}
                  editing={editingId === po.id}
                  editState={{
                    poNumber: editPoNumber,
                    supplierAccountId: editSupplierAccountId,
                    supplierReference: editSupplierReference,
                    issuedAt: editIssuedAt,
                    guestDetailsDeadline: editGuestDetailsDeadline,
                    ticketsReceivedAt: editTicketsReceivedAt,
                    paymentDueDate: editPaymentDueDate,
                    paidAt: editPaidAt,
                    note: editNote,
                    setPoNumber: setEditPoNumber,
                    setSupplierAccountId: setEditSupplierAccountId,
                    setSupplierReference: setEditSupplierReference,
                    setIssuedAt: setEditIssuedAt,
                    setGuestDetailsDeadline: setEditGuestDetailsDeadline,
                    setTicketsReceivedAt: setEditTicketsReceivedAt,
                    setPaymentDueDate: setEditPaymentDueDate,
                    setPaidAt: setEditPaidAt,
                    setNote: setEditNote,
                  }}
                  companies={companies}
                  products={products}
                  pending={pending}
                  onEdit={() => startEdit(po)}
                  onEditCancel={() => setEditingId(null)}
                  onEditSubmit={() => submitEdit(po)}
                  onDelete={() => confirmDelete(po)}
                  onOpenDocument={openDocument}
                  onRemoveDocument={removeDocument}
                  onToggleContractInvoice={(received) => toggleContractInvoiceReceived(po, received)}
                  onTogglePaid={(paid) => togglePaid(po, paid)}
                  buyPriceState={buyPriceState(po)}
                  onToggleBuyPrice={(confirmed) => toggleBuyPriceConfirmed(po, confirmed)}
                  contractInvoiceReceived={contractInvoiceReceived(po)}
                  onRefresh={() => router.refresh()}
                />
                )
              })
            )}
          </tbody>
        </table>
      </AdminDesktopTable>
      <AdminMobileList>
        {visibleOrders.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground">
            {orders.length === 0
              ? "No purchase orders yet. Create one with the products you are buying."
              : "No matching purchase orders."}
          </p>
        ) : (
          visibleOrders.map((po) => {
            const previewLines = matchingStockLines(po.usage.lines, filters)
            const groupedPreview = groupedStockLines(previewLines)
            const paymentPo = withPayment(po)
            const paymentKind = purchaseOrderPaymentKind(paymentPo)
            return (
            <div
              key={`mobile-${po.id}`}
              id={`po-mobile-${po.id}`}
              className="space-y-2 px-4 py-3"
            >
              <button type="button" onClick={() => setExpandedId((cur) => (cur === po.id ? null : po.id))} className="flex w-full items-start justify-between gap-3 text-left">
                <div className="min-w-0">
                  <p className="font-semibold text-primary">{po.po_number}</p>
                  <p className="mt-0.5 text-[10px] text-slate-600">{po.supplier}</p>
                  <p className="mt-0.5 text-[8px] text-slate-400">
                    {po.supplier_reference ? `${po.supplier_reference} · ` : ""}
                    {formatDate(po.issued_at)}
                    {po.guest_details_deadline ? ` · Client deadline ${formatDate(po.guest_details_deadline)}` : ""}
                    {po.tickets_received_at ? ` · Tickets ${formatDate(po.tickets_received_at)}` : ""}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <p className="text-[10px] font-semibold">{stockQuantityTotals(previewLines).remaining} remaining</p>
                  <StatusPill tone={purchaseOrderPaymentTone(paymentKind)}>
                    {purchaseOrderPaymentLabel(paymentPo, formatDate)}
                  </StatusPill>
                </div>
              </button>
              <p className="text-[10px] text-slate-600">
                {groupedPreview.slice(0, 2).map((line) => line.packageName).join(", ") || "Not linked"}
                {groupedPreview.length > 2 ? ` +${groupedPreview.length - 2} more` : ""}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <PurchaseOrderPaidCheckbox
                  poNumber={po.po_number}
                  checked={purchaseOrderIsPaid(paymentPo)}
                  pending={pending}
                  onChange={(paid) => togglePaid(po, paid)}
                />
                <span className="text-[10px] font-medium text-slate-700">Paid</span>
                <ContractInvoiceReceivedCheckbox
                  poNumber={po.po_number}
                  checked={contractInvoiceReceived(po)}
                  pending={pending}
                  documentCount={po.documents.length}
                  onChange={(received) => toggleContractInvoiceReceived(po, received)}
                />
                <span className="text-[10px] font-medium text-slate-700">Contract</span>
                {buyPriceState(po) === "recorded" ? (
                  <span className="text-[10px] font-medium text-slate-500">Buy price recorded</span>
                ) : (
                  <label className="inline-flex items-center gap-1.5 text-[10px] font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={buyPriceState(po) === "confirmed"}
                      disabled={pending}
                      aria-label={`Confirmed buy price for ${po.po_number}`}
                      title="Tick when the buy price, including zero, is the real cost."
                      onChange={(event) => toggleBuyPriceConfirmed(po, event.target.checked)}
                      className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-primary disabled:cursor-wait"
                    />
                    Confirmed buy price
                  </label>
                )}
                <button type="button" onClick={() => startEdit(po)} disabled={pending} className="text-[11px] font-medium text-primary disabled:opacity-50">Edit</button>
                <button type="button" onClick={() => confirmDelete(po)} disabled={pending} className="text-[11px] font-medium text-destructive disabled:opacity-50">Delete</button>
              </div>
              {expandedId === po.id || editingId === po.id ? (
                <div className="space-y-3 rounded-md border border-[#eceef1] bg-[#fafbfc] p-3 text-[10px] text-slate-600">
                  <p>
                    <span className="font-medium text-slate-800">Contract / invoice:</span>{" "}
                    {po.supplier_reference || "—"}
                  </p>
                  <p>
                    <span className="font-medium text-slate-800">Payment due:</span>{" "}
                    {formatDate(po.payment_due_date)}
                  </p>
                  <p>
                    <span className="font-medium text-slate-800">Paid on:</span>{" "}
                    {formatDate(paymentPo.paid_at)}
                  </p>
                  <p>
                    <span className="font-medium text-slate-800">Client deadline:</span>{" "}
                    {formatDate(po.guest_details_deadline)}
                  </p>
                  <p>
                    <span className="font-medium text-slate-800">Tickets received:</span>{" "}
                    {formatDate(po.tickets_received_at)}
                  </p>
                  <label className="flex items-center gap-2">
                    <ContractInvoiceReceivedCheckbox
                      poNumber={po.po_number}
                      checked={contractInvoiceReceived(po)}
                      pending={pending}
                      documentCount={po.documents.length}
                      onChange={(received) => toggleContractInvoiceReceived(po, received)}
                    />
                    <span className="font-medium text-slate-800">Contract/invoice attached</span>
                  </label>
                  <p>
                    <span className="font-medium text-slate-800">Note:</span>{" "}
                    {po.note ? <span className="whitespace-pre-wrap">{po.note}</span> : "No note"}
                  </p>
                  <PurchaseOrderStockEditor
                    purchaseOrderId={po.id}
                    lines={po.usage.lines}
                    products={products}
                    onChanged={() => router.refresh()}
                  />
                </div>
              ) : null}
            </div>
            )
          })
        )}
      </AdminMobileList>
      {showBulkUpload ? (
        <PurchaseBulkUploadModal
          onClose={() => setShowBulkUpload(false)}
          onImported={() => {
            setShowBulkUpload(false)
            router.refresh()
          }}
        />
      ) : null}
    </div>
    </div>
  )
}

type EditState = {
  poNumber: string
  supplierAccountId: string
  supplierReference: string
  issuedAt: string
  guestDetailsDeadline: string
  ticketsReceivedAt: string
  paymentDueDate: string
  paidAt: string
  note: string
  setPoNumber: (v: string) => void
  setSupplierAccountId: (v: string) => void
  setSupplierReference: (v: string) => void
  setIssuedAt: (v: string) => void
  setGuestDetailsDeadline: (v: string) => void
  setTicketsReceivedAt: (v: string) => void
  setPaymentDueDate: (v: string) => void
  setPaidAt: (v: string) => void
  setNote: (v: string) => void
}

function PurchaseOrderPaidCheckbox({
  poNumber,
  checked,
  pending,
  onChange,
}: {
  poNumber: string
  checked: boolean
  pending: boolean
  onChange: (paid: boolean) => void
}) {
  return (
    <input
      type="checkbox"
      checked={checked}
      disabled={pending}
      title={checked ? "Paid. Click to mark unpaid." : "Click to mark as paid today."}
      aria-label={`Paid for ${poNumber}`}
      onClick={(event) => event.stopPropagation()}
      onChange={(event) => onChange(event.target.checked)}
      className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-primary disabled:cursor-wait"
    />
  )
}

function PurchaseOrderBuyPriceCell({
  poNumber,
  state,
  pending,
  onChange,
}: {
  poNumber: string
  state: PurchaseOrderBuyPriceState
  pending: boolean
  onChange: (confirmed: boolean) => void
}) {
  if (state === "recorded") {
    return <span className="text-muted-foreground">Recorded</span>
  }
  return (
    <label className="flex items-start gap-2">
      <input
        type="checkbox"
        checked={state === "confirmed"}
        disabled={pending}
        aria-label={`Confirmed buy price for ${poNumber}`}
        title="Tick when this buy price, including zero, is the real cost. Profit and loss will include it."
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 h-3.5 w-3.5 shrink-0 cursor-pointer accent-primary disabled:cursor-wait"
      />
      <span className="min-w-0">
        <span className="block font-medium text-[#3d4148]">
          {state === "confirmed" ? "Confirmed" : "Awaiting"}
        </span>
        <span className="mt-0.5 block text-[8px] text-muted-foreground">Includes zero</span>
      </span>
    </label>
  )
}

function PurchaseOrderPaymentCell({
  po,
  pending,
  onTogglePaid,
}: {
  po: PurchaseOrderWithMeta
  pending: boolean
  onTogglePaid: (paid: boolean) => void
}) {
  const kind = purchaseOrderPaymentKind(po)
  const paid = kind === "paid"
  return (
    <div className="flex items-start gap-2">
      <PurchaseOrderPaidCheckbox
        poNumber={po.po_number}
        checked={paid}
        pending={pending}
        onChange={onTogglePaid}
      />
      <div className="min-w-0">
        <StatusPill tone={purchaseOrderPaymentTone(kind)}>
          {purchaseOrderPaymentLabel(po, formatDate)}
        </StatusPill>
        {kind === "overdue" && po.payment_due_date ? (
          <p className="mt-0.5 text-[8px] font-medium text-red-600">Due {formatDate(po.payment_due_date)}</p>
        ) : paid && po.paid_at ? (
          <p className="mt-0.5 text-[8px] text-muted-foreground">{formatDate(po.paid_at)}</p>
        ) : null}
      </div>
    </div>
  )
}

function ContractInvoiceReceivedCheckbox({
  poNumber,
  checked,
  pending,
  documentCount,
  onChange,
}: {
  poNumber: string
  checked: boolean
  pending: boolean
  documentCount: number
  onChange: (received: boolean) => void
}) {
  const auto = documentCount > 0
  const overridden = checked !== auto
  const title = overridden
    ? checked
      ? "Manually marked as received. Click to untick."
      : "Manually unmarked. Click to tick."
    : auto
      ? "Ticked because a file is attached. Click to untick if this is not the contract/invoice."
      : "No file attached. Click to mark as received anyway."
  return (
    <input
      type="checkbox"
      checked={checked}
      disabled={pending}
      title={title}
      aria-label={`Contract or invoice attached for ${poNumber}`}
      onClick={(event) => event.stopPropagation()}
      onChange={(event) => onChange(event.target.checked)}
      className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-primary disabled:cursor-wait"
    />
  )
}

function matchingStockLines(
  lines: PurchaseOrderStockLine[],
  filters: Pick<PoFilters, "event" | "product">,
): PurchaseOrderStockLine[] {
  if (!filters.event && !filters.product) return lines
  return lines.filter((line) => {
    if (filters.event && line.eventName !== filters.event) return false
    if (filters.product && line.packageName !== filters.product) return false
    return true
  })
}

function stockQuantityTotals(lines: PurchaseOrderStockLine[]): { purchased: number; remaining: number } {
  let purchased = 0
  let remaining = 0
  for (const line of lines) {
    purchased += line.quantityPurchased
    remaining += line.quantityRemaining
  }
  return { purchased, remaining }
}

function groupedStockLines(lines: PurchaseOrderStockLine[]): PurchaseOrderStockLine[] {
  const byPackage = new Map<string, PurchaseOrderStockLine>()
  for (const line of lines) {
    const existing = byPackage.get(line.packageId)
    if (!existing) {
      byPackage.set(line.packageId, { ...line })
      continue
    }
    existing.quantityPurchased += line.quantityPurchased
    existing.quantityRemaining += line.quantityRemaining
  }
  return [...byPackage.values()]
}

function PurchaseOrderStockCells({
  lines,
  preview = false,
}: {
  lines: PurchaseOrderStockLine[]
  preview?: boolean
}) {
  const display = preview ? groupedStockLines(lines) : lines
  if (display.length === 0) {
    return (
      <>
        <td className="px-3 py-2 italic text-muted-foreground">Not linked</td>
        <td className="px-3 py-2 text-muted-foreground">—</td>
      </>
    )
  }

  const visible =
    preview && display.length > STOCK_PREVIEW_LIMIT ? display.slice(0, STOCK_PREVIEW_LIMIT) : display
  const extra = display.length - visible.length
  const showQty = display.length > 1
  const singleEvent = new Set(display.map((line) => line.eventName)).size === 1

  return (
    <>
      <td className="px-3 py-2">
        <ul className="space-y-0.5">
          {visible.map((line) => (
            <li key={line.packageId} className="leading-snug">
              <Link
                href={adminPackagePath(line.packageId)}
                onClick={(event) => event.stopPropagation()}
                className="text-primary hover:underline"
              >
                {line.packageName}
              </Link>
              {showQty ? <span className="text-muted-foreground"> · {line.quantityPurchased}</span> : null}
            </li>
          ))}
          {extra > 0 ? (
            <li className="text-[8px] uppercase tracking-wide text-muted-foreground">+{extra} more</li>
          ) : null}
        </ul>
      </td>
      <td className="px-3 py-2 text-muted-foreground">
        {singleEvent ? (
          display[0]?.eventName ?? "—"
        ) : (
          <ul className="space-y-0.5">
            {visible.map((line) => (
              <li key={`${line.layerId}-event`} className="leading-snug">
                {line.eventName}
              </li>
            ))}
            {extra > 0 ? (
              <li className="text-[8px] uppercase tracking-wide">+{extra} more</li>
            ) : null}
          </ul>
        )}
      </td>
    </>
  )
}

function PurchaseOrderRow({
  po,
  previewLines,
  expanded,
  onToggle,
  editing,
  editState,
  companies,
  products,
  pending,
  onEdit,
  onEditCancel,
  onEditSubmit,
  onDelete,
  onOpenDocument,
  onRemoveDocument,
  onToggleContractInvoice,
  onTogglePaid,
  buyPriceState,
  onToggleBuyPrice,
  contractInvoiceReceived,
  onRefresh,
}: {
  po: PurchaseOrderWithMeta
  previewLines: PurchaseOrderStockLine[]
  expanded: boolean
  onToggle: () => void
  editing: boolean
  editState: EditState
  companies: CrmCompanyOption[]
  products: PurchaseOrderProductOption[]
  pending: boolean
  onEdit: () => void
  onEditCancel: () => void
  onEditSubmit: () => void
  onDelete: () => void
  onOpenDocument: (documentId: string) => void
  onRemoveDocument: (documentId: string) => void
  onToggleContractInvoice: (received: boolean) => void
  onTogglePaid: (paid: boolean) => void
  buyPriceState: PurchaseOrderBuyPriceState
  onToggleBuyPrice: (confirmed: boolean) => void
  contractInvoiceReceived: boolean
  onRefresh: () => void
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [uploading, setUploading] = useState(false)
  const previewTotals = stockQuantityTotals(previewLines)
  const overdue = purchaseOrderPaymentKind(po) === "overdue"

  async function handleFileChosen(file: File) {
    setUploading(true)
    try {
      const fd = new FormData()
      fd.set("purchaseOrderId", po.id)
      fd.set("file", file)
      const res = await uploadPurchaseOrderDocument(fd)
      if (!res.ok) {
        toast.error(res.message)
        return
      }
      toast.success("Attachment uploaded.")
      onRefresh()
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ""
    }
  }

  return (
    <>
      <tr
        id={`po-${po.id}`}
        className={overdue ? "border-t border-border align-top bg-red-50/50" : "border-t border-border align-top"}
      >
        <td className="px-3 py-2 font-medium">
          <button
            type="button"
            onClick={onToggle}
            className="text-left hover:text-primary"
            title="Show products, attachments, and details"
          >
            {po.po_number}
          </button>
        </td>
        <td className="px-3 py-2 text-muted-foreground">
          {po.supplier_id ? (
            <Link href={adminSupplierPath(po.supplier_id)} className="hover:text-primary hover:underline">
              {po.supplier}
            </Link>
          ) : po.supplier}
        </td>
        <td className="px-3 py-2 text-muted-foreground">
          <div className="flex items-center gap-2">
            <ContractInvoiceReceivedCheckbox
              poNumber={po.po_number}
              checked={contractInvoiceReceived}
              pending={pending}
              documentCount={po.documents.length}
              onChange={onToggleContractInvoice}
            />
            <span className="min-w-0 truncate">{po.supplier_reference || "—"}</span>
          </div>
        </td>
        <td className="px-3 py-2">
          <PurchaseOrderPaymentCell po={po} pending={pending} onTogglePaid={onTogglePaid} />
        </td>
        <td className="px-3 py-2">
          <PurchaseOrderBuyPriceCell
            poNumber={po.po_number}
            state={buyPriceState}
            pending={pending}
            onChange={onToggleBuyPrice}
          />
        </td>
        <td className="px-3 py-2 text-muted-foreground">{formatDate(po.issued_at)}</td>
        <td className="px-3 py-2 text-muted-foreground">{formatDate(po.guest_details_deadline)}</td>
        <td className="px-3 py-2 text-muted-foreground">{formatDate(po.tickets_received_at)}</td>
        <PurchaseOrderStockCells lines={previewLines} preview />
        <td className="px-3 py-2 text-right tabular-nums">{previewTotals.purchased}</td>
        <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
          {previewTotals.remaining}
        </td>
        <td className="px-3 py-2 text-right whitespace-nowrap">
          <button
            type="button"
            onClick={onEdit}
            disabled={pending || editing}
            className="text-[11px] font-medium text-primary hover:underline disabled:opacity-50"
          >
            Edit
          </button>
          <button
            type="button"
            onClick={onDelete}
            disabled={pending}
            className="ml-3 text-[11px] font-medium text-destructive hover:underline disabled:opacity-50"
          >
            Delete
          </button>
        </td>
      </tr>
      {(expanded || editing) && (
        <tr className="border-t border-border bg-[#fafbfc]">
          <td colSpan={PO_TABLE_COLSPAN} className="px-4 py-4">
            <div className="space-y-4">
              <PurchaseOrderStockEditor
                purchaseOrderId={po.id}
                lines={po.usage.lines}
                products={products}
                onChanged={onRefresh}
              />
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Details
                  </p>
                  {editing ? (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label className="block text-xs text-muted-foreground">
                        Internal PO #
                        <input
                          value={editState.poNumber}
                          onChange={(e) => editState.setPoNumber(e.target.value)}
                          className="mt-1 w-full rounded border border-border bg-background px-2 py-1 text-sm"
                        />
                      </label>
                      <label className="block text-xs text-muted-foreground">
                        Supplier
                        <div className="mt-1">
                          <CompanySupplierSelect
                            companies={companies}
                            value={editState.supplierAccountId}
                            onChange={editState.setSupplierAccountId}
                            disabled={pending}
                            typedName={po.supplier_account_id ? null : po.supplier}
                            className="rounded px-2 py-1 text-sm"
                          />
                        </div>
                      </label>
                      <label className="block text-xs text-muted-foreground">
                        Contract / invoice
                        <input
                          value={editState.supplierReference}
                          onChange={(e) => editState.setSupplierReference(e.target.value)}
                          placeholder="Supplier invoice or contract no."
                          className="mt-1 w-full rounded border border-border bg-background px-2 py-1 text-sm"
                        />
                      </label>
                      <label className="block text-xs text-muted-foreground">
                        Issued date
                        <input
                          type="date"
                          value={editState.issuedAt}
                          onChange={(e) => editState.setIssuedAt(e.target.value)}
                          className="mt-1 w-full rounded border border-border bg-background px-2 py-1 text-sm"
                        />
                      </label>
                      <label className="block text-xs text-muted-foreground">
                        Client deadline
                        <input
                          type="date"
                          value={editState.guestDetailsDeadline}
                          onChange={(e) => editState.setGuestDetailsDeadline(e.target.value)}
                          className="mt-1 w-full rounded border border-border bg-background px-2 py-1 text-sm"
                        />
                      </label>
                      <label className="block text-xs text-muted-foreground">
                        Tickets received
                        <input
                          type="date"
                          value={editState.ticketsReceivedAt}
                          onChange={(e) => editState.setTicketsReceivedAt(e.target.value)}
                          className="mt-1 w-full rounded border border-border bg-background px-2 py-1 text-sm"
                        />
                      </label>
                      <label className="block text-xs text-muted-foreground">
                        Payment due
                        <input
                          type="date"
                          value={editState.paymentDueDate}
                          onChange={(e) => editState.setPaymentDueDate(e.target.value)}
                          className="mt-1 w-full rounded border border-border bg-background px-2 py-1 text-sm"
                        />
                      </label>
                      <label className="block text-xs text-muted-foreground">
                        Paid on
                        <input
                          type="date"
                          value={editState.paidAt}
                          onChange={(e) => editState.setPaidAt(e.target.value)}
                          className="mt-1 w-full rounded border border-border bg-background px-2 py-1 text-sm"
                        />
                      </label>
                      <label className="block text-xs text-muted-foreground sm:col-span-2">
                        Note
                        <textarea
                          value={editState.note}
                          onChange={(e) => editState.setNote(e.target.value)}
                          className="mt-1 min-h-[60px] w-full rounded border border-border bg-background px-2 py-1 text-sm"
                        />
                      </label>
                      <div className="flex gap-2 sm:col-span-2">
                        <button
                          type="button"
                          disabled={pending}
                          onClick={onEditSubmit}
                          className="rounded bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-50"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          disabled={pending}
                          onClick={onEditCancel}
                          className="rounded border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <dl className="grid gap-x-4 gap-y-1.5 text-xs sm:grid-cols-2">
                      <div>
                        <dt className="text-muted-foreground">Internal PO #</dt>
                        <dd className="font-medium text-foreground">{po.po_number}</dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Contract / invoice</dt>
                        <dd className="flex items-center gap-2 font-medium text-foreground">
                          <ContractInvoiceReceivedCheckbox
                            poNumber={po.po_number}
                            checked={contractInvoiceReceived}
                            pending={pending}
                            documentCount={po.documents.length}
                            onChange={onToggleContractInvoice}
                          />
                          <span>{po.supplier_reference || "—"}</span>
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Issued</dt>
                        <dd>{formatDate(po.issued_at)}</dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Client deadline</dt>
                        <dd>{formatDate(po.guest_details_deadline)}</dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Tickets received</dt>
                        <dd>{formatDate(po.tickets_received_at)}</dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Payment</dt>
                        <dd>
                          <PurchaseOrderPaymentCell po={po} pending={pending} onTogglePaid={onTogglePaid} />
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Payment due</dt>
                        <dd>{formatDate(po.payment_due_date)}</dd>
                      </div>
                      <div className="sm:col-span-2">
                        <dt className="text-muted-foreground">Note</dt>
                        <dd className="whitespace-pre-wrap">{po.note ? po.note : <span className="italic">No note</span>}</dd>
                      </div>
                    </dl>
                  )}
                </div>
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Attachments
                  </p>
                  {po.documents.length === 0 ? (
                    <p className="text-xs italic text-muted-foreground">
                      No signed contract or invoice attached yet.
                    </p>
                  ) : (
                    <ul className="space-y-1">
                      {po.documents.map((doc) => (
                        <li
                          key={doc.id}
                          className="flex items-center justify-between gap-2 rounded border border-border bg-background px-2 py-1 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => onOpenDocument(doc.id)}
                            className="flex-1 truncate text-left text-primary hover:underline"
                            title={doc.file_name}
                          >
                            {doc.file_name}
                          </button>
                          <span className="whitespace-nowrap tabular-nums text-muted-foreground">
                            {formatBytes(doc.file_size)}
                          </span>
                          <button
                            type="button"
                            onClick={() => onRemoveDocument(doc.id)}
                            className="text-[10px] font-medium text-destructive hover:underline"
                          >
                            Remove
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/jpeg,image/png,image/webp"
                      disabled={uploading}
                      onChange={(e) => {
                        const f = e.target.files?.[0]
                        if (f) void handleFileChosen(f)
                      }}
                      className="text-xs"
                    />
                    {uploading ? (
                      <span className="text-[11px] text-muted-foreground">Uploading…</span>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  )
}
