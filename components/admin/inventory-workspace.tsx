"use client"

import { useEffect, useMemo, useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  Download,
  FileText,
  ImageIcon,
  Package,
  Pencil,
  Plus,
  Search,
  Sparkles,
  ShoppingCart,
  Trash2,
  ArrowUpDown,
} from "lucide-react"
import {
  createNativeDeal,
  fetchAdminCatalogCopy,
} from "@/app/(admin)/actions"
import {
  removeInventoryProduct,
  updateInventoryProductPublishing,
} from "@/app/(admin)/admin/catalog/inventory-actions"
import { saveSalesListCrmParty } from "@/app/(admin)/admin/inventory/sales-list/actions"
import type { AdminPackageRow } from "@/lib/admin/queries"
import {
  adminPackageNetQuantity,
  adminPackageSellable,
  adminPackageSoldQuantity,
} from "@/lib/inventory/effective-availability"
import { CrmPartySelect } from "@/components/admin/crm-party-select"
import { DEAL_SOURCE_LABELS, DEAL_SOURCES, type CrmAccountOption } from "@/lib/crm/deal-types"
import { mergeCrmAccountOptions } from "@/lib/crm/party-search"
import { cn } from "@/lib/utils"
import { AdminPageHeader, AdminPanel, AdminStatCard, AdminStats, AdminDesktopTable, AdminMobileList, StatusPill } from "@/components/admin/admin-page-kit"
import { AdminListPreview } from "@/components/admin/admin-list-preview"
import { EventFilter, uniqueEventFilterOptions } from "@/components/admin/event-filter"
import { usePersistedAdminFilters } from "@/lib/admin/use-persisted-admin-filters"
import { useAdminListSelection } from "@/lib/admin/use-admin-list-selection"
import {
  createDealBasketLine,
  DealLineBasket,
  isPricedDealBasketLine,
  numericDealField,
  type DealBasketLine,
  type DealBasketSupplier,
} from "@/components/admin/deal-line-basket"
import {
  DealInvoiceCurrencyToggle,
  useDealInvoiceFxRates,
} from "@/components/admin/deal-invoice-currency-toggle"
import {
  convertInvoiceSalePrice,
  type DealInvoiceCurrency,
} from "@/lib/crm/deal-invoice-currency"
import { toDisplayImageUrl } from "@/lib/images/display-image-url"
import { PackageBrochureActions } from "@/components/admin/package-brochure-actions"
import { PackageGuestGuideActions } from "@/components/admin/package-guest-guide-actions"
import { PackageGallery } from "@/components/package-gallery"
import { sanitizeHttpsUrl, sanitizeHttpsUrlList } from "@/lib/auth/safe-url"
import { adminPackagePath } from "@/lib/admin/package-link"
import { isModifiedClick, openInNewTab, pageSearchProps } from "@/lib/browser/laptop-qol"

type Mode = "sales" | "manage"

function localDateKey(date = new Date()): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

function isCurrentOrFutureEvent(row: AdminPackageRow, today = localDateKey()): boolean {
  return !row.event_date || row.event_date >= today
}

export type InventoryAvailabilityPresentation = {
  sellable: number
  activeReservations: number
  openShortageQty: number
  bought?: number
  committed?: number
  historicalShortageQty?: number
  brokeredShortageQty?: number
  canonical?: boolean
  isLegacyShell: boolean
}

function money(value: number | null, currency: string): string {
  if (value == null) return "Price on request"
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency || "USD",
    maximumFractionDigits: 0,
  }).format(value)
}

function liveQty(row: AdminPackageRow): number {
  return adminPackageNetQuantity(row)
}

function qtyClass(value: number): string {
  return value < 0 ? "font-semibold text-destructive" : "font-semibold text-[#393c42]"
}

function heldQty(row: AdminPackageRow): number {
  if (row.canonical_availability) return Math.max(0, Math.floor(row.canonical_availability.reserved))
  return Number(row.inventory?.qty_held ?? 0)
}

function soldQty(row: AdminPackageRow): number {
  return adminPackageSoldQuantity(row)
}

function boughtQty(row: AdminPackageRow): number {
  // Purchased stock is the sum of recorded cost layers only. Falling back to
  // Imported or live+sold hides missing purchase orders and invents supply.
  return Math.max(
    0,
    Math.floor(Number(row.canonical_availability?.bought ?? row.layer_units_purchased ?? 0)),
  )
}

function shortageQty(row: AdminPackageRow, native?: InventoryAvailabilityPresentation): number {
  return Math.max(
    native?.openShortageQty ?? 0,
    row.canonical_availability?.shortage ?? 0,
    soldQty(row) - boughtQty(row),
  )
}

function downloadRows(rows: AdminPackageRow[], sharedGroupIds: Set<string>): void {
  const columns = [
    "Event",
    "Package",
    "Dates",
    "Location",
    "Stock type",
    "Live qty",
    "Held",
    "Bought",
    "Sold",
    "Price",
  ]
  const body = rows.map((row) => [
    row.race_name,
    row.name,
    row.date_range,
    row.location,
    row.inventory_group_id && sharedGroupIds.has(row.inventory_group_id) ? "Shared" : "Standalone",
    liveQty(row),
    heldQty(row),
    boughtQty(row),
    soldQty(row),
    row.trade_price ?? "",
  ])
  const csv = [columns, ...body]
    .map((line) => line.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(","))
    .join("\r\n")
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }))
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = `zk-inventory-${new Date().toISOString().slice(0, 10)}.csv`
  anchor.click()
  URL.revokeObjectURL(url)
}

function ProductThumb({ row, large = false }: { row: AdminPackageRow; large?: boolean }) {
  if (row.image) {
    const src = toDisplayImageUrl(row.image, { variant: large ? "card" : "list" })
    return (
      <img
        src={src}
        alt={`${row.name} at ${row.race_name}`}
        width={large ? 320 : 64}
        height={large ? 200 : 44}
        loading="lazy"
        decoding="async"
        className={cn("shrink-0 object-cover", large ? "h-[200px] w-full rounded-lg" : "h-11 w-16 rounded-md")}
      />
    )
  }
  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center bg-gradient-to-br from-slate-900 via-slate-700 to-primary text-white",
        large ? "h-[200px] w-full rounded-lg" : "h-11 w-16 rounded-md",
      )}
    >
      <Package className={large ? "h-8 w-8" : "h-4 w-4"} />
    </div>
  )
}

export function InventoryWorkspace({
  initialRows,
  mode,
  onAddProduct,
  onDataChanged,
  accountOptions = [],
  supplierOptions = [],
  nativeAvailability = {},
}: {
  initialRows: AdminPackageRow[]
  mode: Mode
  onAddProduct?: () => void
  onDataChanged?: () => void
  accountOptions?: CrmAccountOption[]
  supplierOptions?: DealBasketSupplier[]
  nativeAvailability?: Record<string, InventoryAvailabilityPresentation>
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [listState, setListState] = usePersistedAdminFilters(`zk-admin-inventory-${mode}-filters-v1`, {
    search: "",
    stockFilter: (mode === "sales" ? "available" : "all") as "all" | "available" | "low",
    eventTimingFilter: "future" as "future" | "all",
    eventFilter: [] as string[],
    yearFilter: "",
    stockTypeFilter: "",
    statusFilter: "",
    sortKey: "date" as "event" | "product" | "date" | "stock" | "price",
    sortDescending: false,
  })
  const {
    search,
    stockFilter,
    eventTimingFilter,
    eventFilter,
    yearFilter,
    stockTypeFilter,
    statusFilter,
    sortKey,
    sortDescending,
  } = listState
  const {
    isDesktop,
    selectedId,
    selectRow,
    closePreview,
    showPreview,
  } = useAdminListSelection()
  const [galleryIndex, setGalleryIndex] = useState(0)
  const [isHidden, setIsHidden] = useState(false)
  const [sellOnPortal, setSellOnPortal] = useState(true)
  const [sellOnWebsite, setSellOnWebsite] = useState(false)
  const [websitePrice, setWebsitePrice] = useState("")
  const [dealOpen, setDealOpen] = useState(false)
  const [dealMode, setDealMode] = useState<"deal" | "hold">("deal")
  const [dealAccountId, setDealAccountId] = useState("")
  const [extraDealAccounts, setExtraDealAccounts] = useState<CrmAccountOption[]>([])
  const [dealCreatingCompany, setDealCreatingCompany] = useState(false)
  const [dealCompanyName, setDealCompanyName] = useState("")
  const [dealContactId, setDealContactId] = useState("")
  const [dealContactName, setDealContactName] = useState("")
  const [dealContactEmail, setDealContactEmail] = useState("")
  const [dealContactPhone, setDealContactPhone] = useState("")
  const [dealLines, setDealLines] = useState<DealBasketLine[]>([])
  const [dealInvoiceCurrency, setDealInvoiceCurrency] = useState<DealInvoiceCurrency>("USD")
  const invoiceFxRates = useDealInvoiceFxRates()
  const [dealReserve, setDealReserve] = useState(true)
  const [dealSource, setDealSource] = useState("whatsapp")

  const catalogRows = useMemo(
    () => initialRows.filter((row) => !row.shell_parent_package_id),
    [initialRows],
  )
  const dealProducts = useMemo(
    () =>
      catalogRows
        .map((row) => ({
          id: row.id,
          eventName: row.race_name,
          packageName: row.name,
          label: `${row.race_name} — ${row.name}`,
          price: row.trade_price,
          currency: row.currency || "USD",
          stockLeft: Math.min(
            nativeAvailability[row.id]?.sellable ?? Number.POSITIVE_INFINITY,
            adminPackageSellable(row),
          ),
          netStock: liveQty(row),
        })),
    [catalogRows, nativeAvailability],
  )
  const sharedGroupIds = useMemo(() => {
    const counts = new Map<string, number>()
    for (const row of catalogRows) {
      const groupId = row.inventory_group_id?.trim()
      if (groupId) counts.set(groupId, (counts.get(groupId) ?? 0) + 1)
    }
    return new Set(
      [...counts.entries()]
        .filter(([, memberCount]) => memberCount > 1)
        .map(([groupId]) => groupId),
    )
  }, [catalogRows])
  const today = useMemo(() => localDateKey(), [])
  const eventScopeRows = useMemo(
    () =>
      eventTimingFilter === "future"
        ? catalogRows.filter((row) => isCurrentOrFutureEvent(row, today))
        : catalogRows,
    [catalogRows, eventTimingFilter, today],
  )
  const eventOptions = useMemo(
    () =>
      uniqueEventFilterOptions(
        eventScopeRows.map((row) => ({
          id: row.race_id,
          label: row.race_name,
          eventDate: row.event_date ?? null,
        })),
      ),
    [eventScopeRows],
  )
  const yearOptions = useMemo(
    () =>
      [...new Set(eventScopeRows.map((row) => row.event_date?.slice(0, 4)).filter(Boolean))]
        .sort()
        .reverse() as string[],
    [eventScopeRows],
  )
  const dealAccounts = useMemo(
    () => mergeCrmAccountOptions([...(accountOptions ?? []), ...extraDealAccounts]),
    [accountOptions, extraDealAccounts],
  )
  const selectedDealAccount = dealAccounts.find((account) => account.id === dealAccountId) ?? null
  const rows = useMemo(() => {
    const query = search.trim().toLowerCase()
    const filtered = catalogRows.filter((row) => {
      const available = Math.min(
        nativeAvailability[row.id]?.sellable ?? Number.POSITIVE_INFINITY,
        adminPackageSellable(row),
      )
      if (stockFilter === "available" && available <= 0) return false
      if (stockFilter === "low" && (available <= 0 || available > 10)) return false
      if (eventTimingFilter === "future" && !isCurrentOrFutureEvent(row, today)) return false
      if (eventFilter.length > 0 && !eventFilter.includes(row.race_id)) return false
      if (yearFilter && row.event_date?.slice(0, 4) !== yearFilter) return false
      if (stockTypeFilter === "in_stock" && liveQty(row) <= 0) return false
      if (stockTypeFilter === "out_of_stock" && liveQty(row) > 0) return false
      if (statusFilter === "active" && row.is_hidden) return false
      if (statusFilter === "archived" && !row.is_hidden) return false
      if (statusFilter === "portal" && (row.is_hidden || row.sell_on_trade_portal === false)) return false
      if (statusFilter === "website" && (row.is_hidden || !row.sell_on_wix)) return false
      if (
        statusFilter === "not_live" &&
        (row.is_hidden || row.sell_on_trade_portal !== false || row.sell_on_wix)
      ) return false
      if (!query) return true
      return [row.race_name, row.name, row.location, row.circuit, row.product_code]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query))
    })
    return filtered.sort((a, b) => {
      const available = (row: AdminPackageRow) =>
        Math.min(
          nativeAvailability[row.id]?.sellable ?? Number.POSITIVE_INFINITY,
          adminPackageSellable(row),
        )
      const comparison =
        sortKey === "product"
          ? a.name.localeCompare(b.name)
          : sortKey === "date"
            ? String(a.event_date).localeCompare(String(b.event_date))
            : sortKey === "stock"
              ? available(a) - available(b)
              : sortKey === "price"
                ? Number(a.trade_price ?? 0) - Number(b.trade_price ?? 0)
                : a.race_name.localeCompare(b.race_name) || a.name.localeCompare(b.name)
      return sortDescending ? -comparison : comparison
    })
  }, [
    catalogRows,
    eventFilter,
    eventTimingFilter,
    nativeAvailability,
    search,
    sortDescending,
    sortKey,
    statusFilter,
    stockFilter,
    stockTypeFilter,
    yearFilter,
    today,
  ])

  const [previewCopy, setPreviewCopy] = useState<{
    id: string
    description: string | null
    gallery_images: string[]
    includes: string[]
  } | null>(null)
  const selectedBase = selectedId ? rows.find((row) => row.id === selectedId) ?? null : null
  const selected =
    selectedBase && previewCopy?.id === selectedBase.id
      ? { ...selectedBase, ...previewCopy }
      : selectedBase
  const selectedImages = useMemo(() => {
    if (!selected) return []
    const raw = [
      selected.image,
      ...(Array.isArray(selected.gallery_images) ? selected.gallery_images : []),
    ].filter((value): value is string => typeof value === "string" && Boolean(value.trim()))
    return [...new Set(sanitizeHttpsUrlList(raw))]
  }, [selected])
  const selectedBrochure = sanitizeHttpsUrl(selected?.brochure_url)
  const selectedZkBrochure = sanitizeHttpsUrl(selected?.zk_brochure_url)
  const selectedGuestGuide = sanitizeHttpsUrl(selected?.guest_guide_url)
  const selectedContents = useMemo(
    () =>
      Array.isArray(selected?.includes)
        ? selected.includes.filter(
            (item): item is string => typeof item === "string" && Boolean(item.trim()),
          )
        : [],
    [selected],
  )
  useEffect(() => {
    setGalleryIndex(0)
  }, [selectedId])
  useEffect(() => {
    if (!selectedId || !selectedBase) {
      setPreviewCopy(null)
      return
    }
    const hasCopy =
      Boolean(selectedBase.description?.trim()) ||
      (Array.isArray(selectedBase.gallery_images) && selectedBase.gallery_images.length > 0) ||
      (Array.isArray(selectedBase.includes) && selectedBase.includes.length > 0)
    if (hasCopy) {
      setPreviewCopy(null)
      return
    }
    let cancelled = false
    void fetchAdminCatalogCopy(selectedId).then((copy) => {
      if (cancelled || !copy) return
      setPreviewCopy({ id: selectedId, ...copy })
    })
    return () => {
      cancelled = true
    }
  }, [selectedId, selectedBase])
  useEffect(() => {
    setIsHidden(Boolean(selected?.is_hidden))
    setSellOnPortal(selected?.sell_on_trade_portal !== false)
    setSellOnWebsite(Boolean(selected?.sell_on_wix))
    setWebsitePrice(
      selected?.effective_website_price == null ? "" : String(selected.effective_website_price),
    )
  }, [
    selected?.id,
    selected?.is_hidden,
    selected?.sell_on_trade_portal,
    selected?.sell_on_wix,
    selected?.effective_website_price,
    selected?.wix_retail_price,
  ])
  const activeRows = eventScopeRows.filter((row) => !row.is_hidden)
  const lowStock = eventScopeRows.filter((row) => {
    const available = Math.min(
      nativeAvailability[row.id]?.sellable ?? Number.POSITIVE_INFINITY,
      adminPackageSellable(row),
    )
    return available > 0 && available <= 10
  }).length
  const totalAvailable = eventScopeRows.reduce(
    (sum, row) => sum + Math.min(
      nativeAvailability[row.id]?.sellable ?? Number.POSITIVE_INFINITY,
      adminPackageSellable(row),
    ),
    0,
  )
  const featuredThisMonth = eventScopeRows.filter((row) => row.featured).length

  function savePublishing(next?: {
    isHidden?: boolean
    sellOnPortal?: boolean
    sellOnWebsite?: boolean
  }) {
    if (!selected) return
    const nextHidden = next?.isHidden ?? isHidden
    const nextPortal = nextHidden ? false : (next?.sellOnPortal ?? sellOnPortal)
    const nextWebsite = nextHidden ? false : (next?.sellOnWebsite ?? sellOnWebsite)
    const parsedPrice = websitePrice.trim() === "" ? null : Number(websitePrice)
    if (parsedPrice != null && (!Number.isFinite(parsedPrice) || parsedPrice < 0)) {
      toast.error("Enter a valid website price.")
      return
    }
    if (nextWebsite && parsedPrice == null) {
      toast.error("Enter a website price before making this live on the website.")
      return
    }
    setIsHidden(nextHidden)
    setSellOnPortal(nextPortal)
    setSellOnWebsite(nextWebsite)
    startTransition(async () => {
      const result = await updateInventoryProductPublishing({
        packageId: selected.id,
        isHidden: nextHidden,
        sellOnPortal: nextPortal,
        sellOnWebsite: nextWebsite,
        websitePrice: parsedPrice,
      })
      if (!result.ok) {
        setIsHidden(Boolean(selected.is_hidden))
        setSellOnPortal(selected.sell_on_trade_portal !== false)
        setSellOnWebsite(Boolean(selected.sell_on_wix))
        setWebsitePrice(
          selected.effective_website_price == null ? "" : String(selected.effective_website_price),
        )
        toast.error(result.message)
        return
      }
      toast.success(result.message)
      onDataChanged?.()
      router.refresh()
    })
  }

  function submitDeal() {
    if (!selected) return
    if (!selectedDealAccount && !dealCreatingCompany) {
      toast.error("Select an existing company or create a new one.")
      return
    }
    if (!dealContactName.trim()) {
      toast.error("Select an existing contact or add a new contact name.")
      return
    }
    if (dealLines.some((line) => !isPricedDealBasketLine(line))) {
      toast.error("Check the quantity and sale price for every product.")
      return
    }
    startTransition(async () => {
      const party = await saveSalesListCrmParty({
        accountId: selectedDealAccount?.id ?? null,
        accountName: dealCompanyName,
        contactId: dealContactId || null,
        contactName: dealContactName || null,
        contactEmail: dealContactEmail || null,
        contactPhone: dealContactPhone || null,
      })
      if (!party.ok) {
        toast.error(party.message)
        return
      }
      const result = await createNativeDeal({
        accountId: party.accountId,
        contactId: party.contactId,
        invoiceCurrency: dealInvoiceCurrency,
        lines: dealLines.map((line) => ({
          packageId: line.packageId,
          quantity: numericDealField(line.quantity),
          unitPrice: numericDealField(line.unitPrice),
          sourcingMode: line.sourcingMode,
          supplierId: line.supplierId || null,
          expectedUnitCost: line.expectedUnitCost,
          supplierQuoteAt: line.supplierQuoteAt || null,
        })),
        reserve: dealMode === "hold" ? true : dealReserve,
        source: dealSource,
      })
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      toast.success(result.message)
      setDealOpen(false)
      setDealMode("deal")
      setDealAccountId("")
      setExtraDealAccounts([])
      setDealCreatingCompany(false)
      setDealCompanyName("")
      setDealContactId("")
      setDealContactName("")
      setDealContactEmail("")
      setDealContactPhone("")
      setDealLines([])
      setDealInvoiceCurrency("USD")
      setDealSource("whatsapp")
      if (dealMode === "deal") router.push("/admin/enquiries")
      router.refresh()
    })
  }

  function openDealComposer(mode: "deal" | "hold") {
    if (!selected) return
    const product = dealProducts.find((option) => option.id === selected.id)
    if (!product) return
    setDealMode(mode)
    setDealReserve(mode === "hold")
    setDealInvoiceCurrency("USD")
    setDealLines([createDealBasketLine(product, "USD")])
    setDealOpen(true)
  }

  function chooseDealAccount(account: CrmAccountOption, contactId?: string) {
    setExtraDealAccounts((current) => mergeCrmAccountOptions([...current, account]))
    setDealAccountId(account.id)
    setDealCreatingCompany(false)
    setDealCompanyName(account.name)
    const chosen = contactId
      ? account.contacts.find((contact) => contact.id === contactId)
      : account.contacts.length === 1
        ? account.contacts[0]
        : null
    if (chosen) {
      chooseDealContact(chosen)
      return
    }
    setDealContactId("")
    setDealContactName("")
    setDealContactEmail("")
    setDealContactPhone("")
  }

  function chooseDealContact(contact: CrmAccountOption["contacts"][number]) {
    setDealContactId(contact.id)
    setDealContactName(contact.full_name)
    setDealContactEmail(contact.email ?? "")
    setDealContactPhone(contact.phone ?? "")
  }

  function startNewDealCompany(name: string) {
    const trimmed = name.trim()
    if (!trimmed) {
      toast.error("Enter the new company name.")
      return
    }
    setDealAccountId("")
    setDealCreatingCompany(true)
    setDealCompanyName(trimmed)
    setDealContactId("")
    setDealContactName("")
    setDealContactEmail("")
    setDealContactPhone("")
  }

  function removeSelectedProduct() {
    if (!selected) return
    if (
      !window.confirm(
        `Delete "${selected.name}"? If it has any business history it will be archived instead, so historical deals and orders remain safe.`,
      )
    ) return
    startTransition(async () => {
      const result = await removeInventoryProduct(selected.id)
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      toast.success(result.message)
      closePreview()
      onDataChanged?.()
      router.refresh()
    })
  }

  return (
    <div className="space-y-3">
      <AdminPageHeader
        title="Inventory"
        description={
          mode === "sales"
            ? "Sales list — live stock, deals, holds, and product brochures"
            : "Manage inventory — create, edit and control products, pricing and stock levels"
        }
      />

      <AdminStats className="sm:grid-cols-2 xl:grid-cols-4">
        <AdminStatCard
          icon={Package}
          value={eventScopeRows.length.toLocaleString()}
          label="Total products"
          tone="blue"
        />
        <AdminStatCard
          icon={mode === "sales" ? Boxes : CheckCircle2}
          value={mode === "sales" ? totalAvailable.toLocaleString() : activeRows.length.toLocaleString()}
          label={mode === "sales" ? "Available quantity" : "Active products"}
          tone="green"
        />
        <AdminStatCard
          icon={mode === "sales" ? Sparkles : AlertTriangle}
          value={mode === "sales" ? featuredThisMonth : lowStock}
          label={mode === "sales" ? "Featured this month" : "Low stock items"}
          tone={mode === "sales" ? "purple" : "amber"}
        />
        <AdminStatCard
          icon={mode === "sales" ? AlertTriangle : FileText}
          value={mode === "sales" ? lowStock : eventScopeRows.filter((row) => row.is_hidden).length}
          label={mode === "sales" ? "Low stock alerts" : "Draft / unpublished"}
          tone={mode === "sales" ? "amber" : "purple"}
        />
      </AdminStats>

      <AdminPanel>
        <div className="flex flex-wrap items-center gap-2 border-b border-[#eceef1] p-3">
          <div className="relative min-w-0 w-full flex-1 sm:min-w-[240px] sm:max-w-[370px]">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              {...pageSearchProps}
              value={search}
              onChange={(event) => setListState((current) => ({ ...current, search: event.target.value }))}
              placeholder="Search event, product, circuit or package..."
              className="h-8 w-full rounded-md border border-[#e4e6ea] bg-white pl-9 pr-3 text-[10px] outline-none focus:border-primary/40"
            />
          </div>
          <select
            value={eventTimingFilter}
            onChange={(event) => {
              setListState((current) => ({
                ...current,
                eventTimingFilter: event.target.value as "future" | "all",
                eventFilter: [],
                yearFilter: "",
              }))
            }}
            className="h-8 rounded-md border border-[#e4e6ea] bg-white px-2 text-[9px] font-medium text-[#62666e]"
          >
            <option value="future">Future events</option>
            <option value="all">All events</option>
          </select>
          <EventFilter
            options={eventOptions}
            selectedIds={eventFilter}
            onChange={(eventFilter) => setListState((current) => ({ ...current, eventFilter }))}
            inputClassName="h-8 border-[#e4e6ea] text-[#62666e] focus:border-primary/40"
          />
          <select value={yearFilter} onChange={(event) => setListState((current) => ({ ...current, yearFilter: event.target.value }))} className="h-8 rounded-md border border-[#e4e6ea] bg-white px-2 text-[9px] text-[#62666e]">
            <option value="">All years</option>
            {yearOptions.map((year) => <option key={year} value={year}>{year}</option>)}
          </select>
          <select value={stockTypeFilter} onChange={(event) => setListState((current) => ({ ...current, stockTypeFilter: event.target.value }))} className="h-8 rounded-md border border-[#e4e6ea] bg-white px-2 text-[9px] text-[#62666e]">
            <option value="">All stock</option>
            <option value="in_stock">In stock</option>
            <option value="out_of_stock">Out of stock</option>
          </select>
          <select value={statusFilter} onChange={(event) => setListState((current) => ({ ...current, statusFilter: event.target.value }))} className="h-8 rounded-md border border-[#e4e6ea] bg-white px-2 text-[9px] text-[#62666e]">
            <option value="">All statuses</option>
            <option value="active">Not hidden</option>
            <option value="portal">Live on portal</option>
            <option value="website">Live on website</option>
            <option value="not_live">Not live</option>
            <option value="archived">Hidden</option>
          </select>
          <select value={sortKey} onChange={(event) => setListState((current) => ({ ...current, sortKey: event.target.value as typeof sortKey }))} className="h-8 rounded-md border border-[#e4e6ea] bg-white px-2 text-[9px] text-[#62666e]">
            <option value="event">Sort: Event</option>
            <option value="product">Sort: Product</option>
            <option value="date">Sort: Date</option>
            <option value="stock">Sort: Stock</option>
            <option value="price">Sort: Price</option>
          </select>
          <button type="button" onClick={() => setListState((current) => ({ ...current, sortDescending: !current.sortDescending }))} title={sortDescending ? "Descending" : "Ascending"} className="flex h-8 w-8 items-center justify-center rounded-md border border-[#e4e6ea] text-[#62666e]">
            <ArrowUpDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => downloadRows(rows, sharedGroupIds)}
            className="ml-auto flex h-8 items-center gap-1.5 rounded-md border border-[#e4e6ea] px-3 text-[9px] text-[#62666e]"
          >
            <Download className="h-3.5 w-3.5" />
            Export list
          </button>
          {mode === "manage" ? (
            <button
              type="button"
              onClick={onAddProduct}
              className="flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-[9px] font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              Add product
            </button>
          ) : null}
        </div>

        {mode === "sales" ? (
          <div className="flex flex-wrap gap-1.5 border-b border-[#eceef1] px-3 py-2">
            {[
              ["all", "All stock"],
              ["available", "Available"],
              ["low", "Low stock"],
            ].map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setListState((current) => ({ ...current, stockFilter: value as "all" | "available" | "low" }))}
                className={cn(
                  "rounded-md border px-3 py-1.5 text-[9px] font-medium",
                  stockFilter === value
                    ? "border-primary bg-red-50 text-primary"
                    : "border-[#e5e7eb] text-[#6c7078]",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        ) : null}

        <div className={cn(
          "grid md:min-h-[600px]",
          selected && "xl:grid-cols-[minmax(0,1fr)_minmax(320px,360px)]",
        )}>
          <div className={cn("min-w-0", selected && "xl:border-r xl:border-[#eceef1]")}>
            <AdminDesktopTable>
            <table className="w-full min-w-[980px] text-left">
              <thead className="bg-[#fafbfc] text-[8px] uppercase tracking-wide text-[#92969e]">
                <tr>
                  <th className="px-3 py-2 font-medium">Event</th>
                  <th className="px-3 py-2 font-medium">Package</th>
                  <th className="px-3 py-2 font-medium">Dates</th>
                  <th className="px-3 py-2 font-medium">Location</th>
                  {mode === "manage" ? <th className="px-3 py-2 font-medium">Stock type</th> : null}
                  {mode === "manage" ? <th className="px-3 py-2 font-medium">Status</th> : null}
                  <th className="px-3 py-2 font-medium">{mode === "manage" ? "Live qty" : "Qty"}</th>
                  {mode === "manage" ? <th className="px-3 py-2 font-medium">Held</th> : null}
                  {mode === "manage" ? <th className="px-3 py-2 font-medium">Bought</th> : null}
                  {mode === "manage" ? <th className="px-3 py-2 font-medium">Sold</th> : null}
                  <th className="px-3 py-2 font-medium">Sell price</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f0f1f3] text-[9px]">
                {rows.map((row) => {
                  const available = Math.min(
                    nativeAvailability[row.id]?.sellable ?? Number.POSITIVE_INFINITY,
                    adminPackageSellable(row),
                  )
                  const availability = nativeAvailability[row.id]
                  const selectedRow = selected?.id === row.id
                  return (
                    <tr
                      key={row.id}
                      onClick={(event) => {
                        if ((event.target as HTMLElement).closest("a,button,input,select,textarea,label")) return
                        if (isModifiedClick(event)) {
                          openInNewTab(adminPackagePath(row.id))
                          return
                        }
                        selectRow(row.id)
                      }}
                      className={cn(
                        "cursor-pointer [content-visibility:auto] [contain-intrinsic-size:0_56px] hover:bg-slate-50",
                        selectedRow && "bg-red-50/60",
                      )}
                    >
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-[#3b3e44]">{row.race_name}</div>
                        <div className="mt-0.5 text-[8px] text-[#a0a3a9]">{row.country || row.location}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <ProductThumb row={row} />
                          <div className="min-w-0">
                            <Link
                              href={adminPackagePath(row.id)}
                              onClick={(event) => event.stopPropagation()}
                              className="max-w-[150px] font-medium text-primary hover:underline"
                            >
                              {row.name}
                            </Link>
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-[#6a6e76]">{row.date_range || "—"}</td>
                      <td className="px-3 py-2.5 text-[#6a6e76]">{row.location || row.circuit}</td>
                      {mode === "manage" ? (
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap gap-1">
                            <StatusPill tone={row.inventory_group_id && sharedGroupIds.has(row.inventory_group_id) ? "purple" : "green"}>
                              {row.inventory_group_id && sharedGroupIds.has(row.inventory_group_id) ? "Shared" : "Standalone"}
                            </StatusPill>
                            {availability?.openShortageQty ? (
                              <StatusPill tone="amber">{availability.openShortageQty} shortage</StatusPill>
                            ) : null}
                          </div>
                        </td>
                      ) : null}
                      {mode === "manage" ? (
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap gap-1">
                            {row.is_hidden ? <StatusPill tone="gray">Hidden</StatusPill> : null}
                            {!row.is_hidden && row.sell_on_trade_portal !== false ? <StatusPill tone="green">Portal</StatusPill> : null}
                            {!row.is_hidden && row.sell_on_wix ? <StatusPill tone="blue">Website</StatusPill> : null}
                            {!row.is_hidden && row.sell_on_trade_portal === false && !row.sell_on_wix ? <StatusPill tone="gray">Not live</StatusPill> : null}
                          </div>
                        </td>
                      ) : null}
                      <td className={cn("px-3 py-2.5 tabular-nums", qtyClass(liveQty(row)))}>
                        {liveQty(row)}
                      </td>
                      {mode === "manage" ? (
                        <td className="px-3 py-2.5 text-[#6a6e76]">{heldQty(row)}</td>
                      ) : null}
                      {mode === "manage" ? (
                        <td className="px-3 py-2.5 text-[#6a6e76]">{boughtQty(row)}</td>
                      ) : null}
                      {mode === "manage" ? (
                        <td className="px-3 py-2.5 text-[#6a6e76]">{soldQty(row)}</td>
                      ) : null}
                      <td className="whitespace-nowrap px-3 py-2.5 font-medium text-[#393c42]">
                        {money(row.trade_price, row.currency)}
                      </td>
                    </tr>
                  )
                })}
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={mode === "manage" ? 11 : 6} className="px-4 py-12 text-center text-[10px] text-slate-400">
                      No inventory matches these filters.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
            </AdminDesktopTable>
            <AdminMobileList>
              {rows.map((row) => {
                const available = Math.min(
                  nativeAvailability[row.id]?.sellable ?? Number.POSITIVE_INFINITY,
                  adminPackageSellable(row),
                )
                return (
                  <button
                    type="button"
                    key={row.id}
                    onClick={() => selectRow(row.id)}
                    className={cn(
                      "flex w-full items-start justify-between gap-3 px-4 py-3 text-left",
                      selected?.id === row.id && "bg-red-50/60",
                    )}
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-primary">{row.name}</p>
                      <p className="mt-0.5 font-medium text-slate-700">{row.race_name}</p>
                      <p className="mt-0.5 text-[8px] text-slate-400">{row.date_range || row.location || "—"}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-semibold">{money(row.trade_price, row.currency)}</p>
                      <p className={cn("mt-0.5 text-[8px]", liveQty(row) < 0 ? "text-destructive" : "text-slate-500")}>
                        {mode === "manage" ? `${liveQty(row)} live` : `${liveQty(row)} qty`}
                      </p>
                    </div>
                  </button>
                )
              })}
              {rows.length === 0 ? (
                <p className="px-4 py-12 text-center text-[10px] text-slate-400">No inventory matches these filters.</p>
              ) : null}
            </AdminMobileList>
          </div>

          {selected && showPreview ? (
            <AdminListPreview isDesktop={isDesktop} onClose={closePreview} className="p-4 sm:p-5">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-[12px] font-semibold text-[#292b30]">{selected.name} — {selected.race_name}</h2>
                    <p className="mt-0.5 text-[9px] text-[#8b8f97]">{selected.product_code || selected.id}</p>
                  </div>
                  <button type="button" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-xl text-slate-400 md:h-auto md:w-auto md:text-base" onClick={closePreview}>×</button>
                </div>
                <div className="space-y-2">
                  <PackageGallery
                    images={selectedImages}
                    alt={`${selected.name} at ${selected.race_name}`}
                    selectedIndex={Math.min(galleryIndex, Math.max(0, selectedImages.length - 1))}
                    onSelectIndex={setGalleryIndex}
                    warmCache={isDesktop}
                    className="aspect-[16/10]"
                  />
                  {selectedImages.length > 1 ? (
                    <div className="grid grid-cols-5 gap-1.5">
                      {selectedImages.map((image, index) => (
                        <button
                          key={image}
                          type="button"
                          onClick={() => setGalleryIndex(index)}
                          className={cn(
                            "relative aspect-[4/3] overflow-hidden rounded-md border-2",
                            galleryIndex === index ? "border-primary" : "border-transparent",
                          )}
                          aria-label={`View photo ${index + 1}`}
                        >
                          <img
                            src={toDisplayImageUrl(image, { variant: "list" })}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            className="absolute inset-0 h-full w-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <div className="space-y-2">
                    {selectedImages[galleryIndex] ? (
                      <a
                        href={selectedImages[galleryIndex]}
                        target="_blank"
                        rel="noreferrer"
                        className="flex h-8 w-full items-center justify-center gap-1.5 rounded-md border text-[8px] font-semibold text-slate-600"
                      >
                        <ImageIcon className="h-3.5 w-3.5" />
                        Open photo
                      </a>
                    ) : null}
                    <PackageBrochureActions
                      packageId={selected.id}
                      brochureUrl={selectedBrochure}
                      zkBrochureUrl={selectedZkBrochure}
                      productName={selected.name}
                      eventName={selected.race_name}
                      compact
                      downloadOnly
                      onUrlChange={() => router.refresh()}
                    />
                    <PackageGuestGuideActions
                      packageId={selected.id}
                      guestGuideUrl={selectedGuestGuide}
                      productName={selected.name}
                      eventName={selected.race_name}
                      compact
                      downloadOnly
                    />
                  </div>
                </div>
                <dl className="grid grid-cols-[88px_1fr] gap-y-2 text-[9px]">
                  <dt className="text-[#93979f]">Dates</dt><dd className="font-medium">{selected.date_range || "—"}</dd>
                  <dt className="text-[#93979f]">Location</dt><dd className="font-medium">{selected.location || selected.circuit}</dd>
                  <dt className="text-[#93979f]">Stock type</dt>
                  <dd>
                    <StatusPill tone={selected.inventory_group_id && sharedGroupIds.has(selected.inventory_group_id) ? "purple" : "green"}>
                      {selected.inventory_group_id && sharedGroupIds.has(selected.inventory_group_id) ? "Shared across products" : "Standalone"}
                    </StatusPill>
                  </dd>
                  {mode === "manage" ? (
                    <>
                      <dt className="text-[#93979f]">Live qty</dt>
                      <dd className={cn("font-semibold", liveQty(selected) < 0 && "text-destructive")}>{liveQty(selected)}</dd>
                      <dt className="text-[#93979f]">Held</dt>
                      <dd className="font-semibold">{heldQty(selected)}</dd>
                      <dt className="text-[#93979f]">Total bought</dt>
                      <dd className="font-semibold">{boughtQty(selected)}</dd>
                      <dt className="text-[#93979f]">Total sold</dt>
                      <dd className="font-semibold">{soldQty(selected)}</dd>
                    </>
                  ) : (
                    <>
                      <dt className="text-[#93979f]">Quantity</dt>
                      <dd className={cn("font-semibold", liveQty(selected) < 0 && "text-destructive")}>
                        {liveQty(selected)}
                      </dd>
                    </>
                  )}
                  <dt className="text-[#93979f]">Price from</dt><dd className="font-semibold">{money(selected.trade_price, selected.currency)} per person</dd>
                </dl>
                <div className="rounded-lg border border-slate-200 p-3">
                  <h3 className="text-[9px] font-semibold text-slate-800">Package contents</h3>
                  {selectedContents.length > 0 ? (
                    <ul className="mt-2 space-y-1.5">
                      {selectedContents.map((item) => (
                        <li key={item} className="flex items-start gap-2 text-[8px] leading-4 text-slate-600">
                          <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-emerald-600" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-[8px] text-slate-400">No package contents have been added yet.</p>
                  )}
                </div>
                {selected.description?.trim() ? (
                  <div className="rounded-lg bg-slate-50 p-3">
                    <h3 className="text-[9px] font-semibold text-slate-800">Package overview</h3>
                    <p className="mt-1.5 whitespace-pre-line text-[8px] leading-4 text-slate-600">
                      {selected.description}
                    </p>
                  </div>
                ) : null}

                {mode === "manage" ? (
                  <div className="space-y-2 rounded-lg border border-[#e5e7eb] bg-[#fafbfc] p-3">
                    <div>
                      <h3 className="text-[9px] font-semibold text-[#555961]">Product visibility</h3>
                      <p className="mt-0.5 text-[8px] text-[#93979f]">Hidden products stay off the portal and website. Staff can still add them to a deal.</p>
                    </div>
                    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md bg-white px-2.5 py-2 text-[9px]">
                      <span className="font-medium text-[#555961]">Live on agent portal</span>
                      <input type="checkbox" checked={!isHidden && sellOnPortal} disabled={pending} onChange={(event) => savePublishing({ sellOnPortal: event.target.checked, isHidden: event.target.checked ? false : isHidden })} className="h-4 w-4 accent-primary" />
                    </label>
                    <div className="rounded-md bg-white px-2.5 py-2">
                      <div className="flex items-center justify-between gap-3">
                        <label className="flex cursor-pointer items-center gap-2 text-[9px] font-medium text-[#555961]">
                          <input type="checkbox" checked={!isHidden && sellOnWebsite} disabled={pending} onChange={(event) => savePublishing({ sellOnWebsite: event.target.checked, isHidden: event.target.checked ? false : isHidden })} className="h-4 w-4 accent-primary" />
                          Live on website
                        </label>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[8px] text-[#93979f]">{selected.currency || "USD"}</span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={websitePrice}
                            onChange={(event) => setWebsitePrice(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") savePublishing()
                            }}
                            placeholder="Website price"
                            className="h-7 w-24 rounded-md border border-[#e4e6ea] px-2 text-right text-[9px] outline-none focus:border-primary/50"
                          />
                          <button type="button" disabled={pending} onClick={() => savePublishing()} className="h-7 rounded-md border border-primary px-2 text-[8px] font-medium text-primary disabled:opacity-50">
                            Save
                          </button>
                        </div>
                      </div>
                    </div>
                    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md bg-white px-2.5 py-2 text-[9px]">
                      <span>
                        <span className="block font-medium text-[#555961]">Hidden</span>
                        <span className="text-[8px] text-[#93979f]">Keep this product off the portal and website</span>
                      </span>
                      <input type="checkbox" checked={isHidden} disabled={pending} onChange={(event) => savePublishing({ isHidden: event.target.checked, sellOnPortal: event.target.checked ? false : sellOnPortal, sellOnWebsite: event.target.checked ? false : sellOnWebsite })} className="h-4 w-4 accent-primary" />
                    </label>
                  </div>
                ) : null}

                <div className="border-t border-[#eceef1] pt-3">
                  <h3 className="mb-2 text-[9px] font-semibold text-[#555961]">Stock overview</h3>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {(mode === "manage"
                      ? [
                          ["Live qty", liveQty(selected)],
                          ["Held", heldQty(selected)],
                          ["Bought", boughtQty(selected)],
                          ["Sold", soldQty(selected)],
                        ]
                      : [
                          ["Bought", nativeAvailability[selected.id]?.bought ?? boughtQty(selected)],
                          [
                            "Quantity",
                            liveQty(selected),
                          ],
                          [
                            "Reserved",
                            nativeAvailability[selected.id]?.activeReservations ?? heldQty(selected),
                          ],
                          ["Committed", nativeAvailability[selected.id]?.committed ?? soldQty(selected)],
                        ]
                    ).map(([label, value]) => (
                      <div key={String(label)} className="rounded-md bg-[#fafbfc] p-2 text-center">
                        <p className={cn("text-[12px] font-semibold tabular-nums", Number(value) < 0 && "text-destructive")}>{value}</p>
                        <p className="mt-0.5 text-[8px] text-[#93979f]">{label}</p>
                      </div>
                    ))}
                  </div>
                  {mode === "manage" && shortageQty(selected, nativeAvailability[selected.id]) > 0 ? (
                    <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 p-2 text-[8px] text-amber-800">
                      {shortageQty(selected, nativeAvailability[selected.id])}{" "}
                      sold place(s) are not covered by a recorded purchase. Add the missing purchase order or review
                      the Negative Stock list.
                    </div>
                  ) : null}
                </div>

                {mode === "sales" ? (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => openDealComposer("deal")}
                        className="flex h-9 items-center justify-center rounded-md bg-primary text-[9px] font-semibold text-white"
                      >
                        Create deal
                      </button>
                      <button
                        type="button"
                        onClick={() => openDealComposer("hold")}
                        className="flex h-9 items-center justify-center rounded-md border border-primary text-[9px] font-semibold text-primary"
                      >
                        Place hold
                      </button>
                    </div>
                    {dealOpen ? (
                      <div className="space-y-2 rounded-lg border border-[#e5e7eb] bg-[#fafbfc] p-3">
                        <h3 className="text-[9px] font-semibold text-[#42464d]">
                          {dealMode === "hold" ? "Place a 7-day stock hold" : "Create deal"}
                        </h3>
                        {!selectedDealAccount && !dealCreatingCompany ? (
                          <CrmPartySelect
                            accountId={dealAccountId}
                            localAccounts={dealAccounts}
                            onSelect={(account, contactId) => {
                              if (!account.id) {
                                setDealAccountId("")
                                setDealContactId("")
                                return
                              }
                              chooseDealAccount(account, contactId)
                            }}
                            placeholder="Search accounts and contacts…"
                            emptyLabel="No accounts or contacts match"
                            createLabel={(name) => `+ Create “${name}” as a new company`}
                            onCreate={startNewDealCompany}
                            className="h-9 w-full rounded-md border bg-white px-2 text-[9px]"
                          />
                        ) : (
                          <>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[8px] font-medium text-emerald-700">
                                {dealCreatingCompany ? "New CRM company" : "Existing CRM company"}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setDealAccountId("")
                                  setDealCreatingCompany(false)
                                  setDealCompanyName("")
                                  setDealContactId("")
                                  setDealContactName("")
                                  setDealContactEmail("")
                                  setDealContactPhone("")
                                }}
                                className="text-[8px] font-medium text-primary"
                              >
                                Change company
                              </button>
                            </div>
                            <input value={dealCompanyName} onChange={(event) => setDealCompanyName(event.target.value)} placeholder="Company name" className="h-9 w-full rounded-md border bg-white px-2 text-[9px]" />
                            {selectedDealAccount && selectedDealAccount.contacts.length > 1 ? (
                              <select
                                value={dealContactId}
                                onChange={(event) => {
                                  const contact = selectedDealAccount.contacts.find((item) => item.id === event.target.value)
                                  if (contact) chooseDealContact(contact)
                                  else {
                                    setDealContactId("")
                                    setDealContactName("")
                                    setDealContactEmail("")
                                    setDealContactPhone("")
                                  }
                                }}
                                className="h-9 w-full rounded-md border bg-white px-2 text-[9px]"
                              >
                                <option value="">Add a new contact…</option>
                                {selectedDealAccount.contacts.map((contact) => (
                                  <option key={contact.id} value={contact.id}>{contact.full_name}{contact.email ? ` · ${contact.email}` : ""}</option>
                                ))}
                              </select>
                            ) : null}
                            {selectedDealAccount && dealContactId ? (
                              <button type="button" onClick={() => {
                                setDealContactId("")
                                setDealContactName("")
                                setDealContactEmail("")
                                setDealContactPhone("")
                              }} className="text-left text-[8px] font-medium text-primary">
                                + Add a different contact to this company
                              </button>
                            ) : null}
                            <input value={dealContactName} onChange={(event) => setDealContactName(event.target.value)} placeholder="Contact name" className="h-9 w-full rounded-md border bg-white px-2 text-[9px]" />
                            <div className="grid grid-cols-2 gap-2">
                              <input type="email" value={dealContactEmail} onChange={(event) => setDealContactEmail(event.target.value)} placeholder="Contact email" className="h-9 rounded-md border bg-white px-2 text-[9px]" />
                              <input value={dealContactPhone} onChange={(event) => setDealContactPhone(event.target.value)} placeholder="Contact phone" className="h-9 rounded-md border bg-white px-2 text-[9px]" />
                            </div>
                          </>
                        )}
                        <label className="text-[8px] font-medium text-[#555961]">
                          Source
                          <select
                            value={dealSource}
                            onChange={(event) => setDealSource(event.target.value)}
                            className="mt-1 h-9 w-full rounded-md border bg-white px-2 text-[9px] font-normal"
                          >
                            {DEAL_SOURCES.map((source) => (
                              <option key={source} value={source}>{DEAL_SOURCE_LABELS[source]}</option>
                            ))}
                          </select>
                        </label>
                        <DealInvoiceCurrencyToggle
                          compact
                          value={dealInvoiceCurrency}
                          fxRate={invoiceFxRates[dealInvoiceCurrency]}
                          onChange={(next) => {
                            const from = dealInvoiceCurrency
                            setDealInvoiceCurrency(next)
                            setDealLines((lines) =>
                              lines.map((line) => ({
                                ...line,
                                unitPrice:
                                  typeof line.unitPrice === "number"
                                    ? convertInvoiceSalePrice(line.unitPrice, from, next, invoiceFxRates)
                                    : line.unitPrice,
                              })),
                            )
                          }}
                        />
                        <DealLineBasket
                          products={dealProducts}
                          suppliers={supplierOptions}
                          lines={dealLines}
                          onChange={setDealLines}
                          compact
                          invoiceCurrency={dealInvoiceCurrency}
                          fxRate={invoiceFxRates[dealInvoiceCurrency]}
                        />
                        <div className="grid grid-cols-1 gap-2">
                          {dealMode === "hold" ? (
                            <div className="flex items-center rounded-md bg-amber-50 px-2 text-[8px] font-medium text-amber-700">Automatically releases after 7 days</div>
                          ) : (
                            <label className="flex items-center gap-2 text-[8px] font-medium">
                              <input type="checkbox" checked={dealReserve} onChange={(e) => setDealReserve(e.target.checked)} />
                              Reserve stock for 7 days
                            </label>
                          )}
                        </div>
                        <div className="flex justify-end gap-2">
                          <button type="button" onClick={() => setDealOpen(false)} className="h-8 rounded-md border bg-white px-3 text-[8px]">Cancel</button>
                          <button type="button" disabled={pending} onClick={submitDeal} className="h-8 rounded-md bg-primary px-3 text-[8px] font-semibold text-white disabled:opacity-50">
                            {pending ? "Saving…" : dealMode === "hold" ? "Place hold" : "Create deal"}
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <Link href={`/admin/catalog/${selected.id}`} className="flex h-9 items-center justify-center gap-1 rounded-md bg-primary text-[8px] font-semibold text-white">
                        <Pencil className="h-3 w-3" /> Edit product
                      </Link>
                      <Link href={`/admin/catalog/${selected.id}?tab=inventory`} className="flex h-9 items-center justify-center gap-1 rounded-md border border-primary text-[8px] font-semibold text-primary">
                        <ShoppingCart className="h-3 w-3" /> Add stock
                      </Link>
                      <button
                        type="button"
                        disabled={pending}
                        onClick={removeSelectedProduct}
                        className="flex h-9 items-center justify-center gap-1 rounded-md border border-red-200 text-[8px] font-medium text-red-600 disabled:opacity-50"
                      >
                        <Trash2 className="h-3 w-3" /> Delete product
                      </button>
                    </div>
                  </>
                )}
              </div>
            </AdminListPreview>
          ) : null}
        </div>
      </AdminPanel>
    </div>
  )
}
