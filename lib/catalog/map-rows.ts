import { answeredPackageFaqs, parsePackageFaqs } from "@/lib/catalog/package-faqs"
import { packageRequiresBookingApproval } from "@/lib/catalog/paddock-club"
import { toDisplayImageUrl } from "@/lib/images/display-image-url"
import type { Package, Race } from "@/lib/types/catalog"

type DbRace = {
  id: string
  name: string
  short_name: string
  circuit?: string | null
  location: string
  country: string
  country_code: string
  event_date: string
  date_range: string
  image: string
  season: number
  category?: string
}

type DbPackage = {
  id: string
  race_id: string
  name: string
  circuit: string
  location: string
  country: string
  country_code: string
  event_date: string
  date_range: string
  trade_price: number | null
  currency: string
  total_capacity: number
  is_enquiry: boolean
  is_hidden: boolean
  requires_booking_approval?: boolean
  image: string | null
  tier: string
  duration?: string | null
  inventory_group_id?: string | null
  inventory_is_standalone?: boolean
  shell_parent_package_id?: string | null
  includes: unknown
  featured: boolean
  sort_order: number
  brochure_url?: string | null
  zk_brochure_url?: string | null
  guest_guide_url?: string | null
  guest_guide?: unknown
  description?: string | null
  faqs?: unknown
  gallery_images?: unknown
  track_map?: string | null
  product_code?: string | null
  salesforce_product_id?: string | null
  retail_price_multiplier?: number | null
  wix_retail_price?: number | null
  sell_on_trade_portal?: boolean
  sell_on_wix?: boolean
  sell_on_partners?: boolean
  integration_sync_status?: string
  integration_synced_at?: string | null
  integration_sync_error?: string | null
  ticketing_mode?: string | null
  ticketing_venue_name?: string | null
  ticketing_doors_time?: string | null
  ticketing_require_headshot?: boolean | null
}

function parseGalleryImages(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  for (const x of raw) {
    if (typeof x === "string" && x.trim().length > 0) out.push(toDisplayImageUrl(x.trim()))
  }
  return out
}

function mapPackageImage(image: string | null): string {
  return image?.trim() ? toDisplayImageUrl(image.trim()) : "/placeholder.svg"
}

type DbInventory = {
  package_id: string
  qty_available: number
  qty_held: number
  available_quantity?: number
}

export function mapPackageRow(p: DbPackage, inv: DbInventory | undefined): Package {
  const includes = Array.isArray(p.includes) ? (p.includes as string[]) : []
  const price = p.trade_price != null ? Number(p.trade_price) : null
  const tier = (["paddock", "champions", "legend", "hero"].includes(p.tier) ? p.tier : "paddock") as Package["tier"]
  const durationRaw = typeof p.duration === "string" && p.duration.trim() ? p.duration.trim() : null
  const brochureRaw = p.brochure_url
  const brochureUrl =
    typeof brochureRaw === "string" && brochureRaw.trim().length > 0 ? brochureRaw.trim() : null
  const guestGuideRaw = p.guest_guide_url
  const guestGuideUrl =
    typeof guestGuideRaw === "string" && guestGuideRaw.trim().length > 0 ? guestGuideRaw.trim() : null
  const description = typeof p.description === "string" ? p.description : ""
  const galleryImages = parseGalleryImages(p.gallery_images)
  const trackMapRaw = typeof p.track_map === "string" ? p.track_map.trim() : ""
  const trackMap = trackMapRaw ? toDisplayImageUrl(trackMapRaw) : null
  const requiresBookingApproval = packageRequiresBookingApproval({
    name: p.name,
    requiresBookingApproval: p.requires_booking_approval,
  })

  if (p.is_enquiry) {
  return {
    id: p.id,
    name: p.name,
    circuit: p.circuit,
    location: p.location,
    country: p.country,
    countryCode: p.country_code,
    date: p.event_date,
    dateRange: p.date_range,
    price,
    currency: p.currency,
    availability: "Enquire",
    totalCapacity: p.total_capacity,
    image: mapPackageImage(p.image),
    tier,
    duration: durationRaw,
    includes,
    description: description.trim() ? description : null,
    faqs: answeredPackageFaqs(parsePackageFaqs(p.faqs)),
    galleryImages: galleryImages.length > 0 ? galleryImages : undefined,
    trackMap,
    featured: p.featured,
    brochureUrl,
    guestGuideUrl,
    raceId: p.race_id,
    requiresBookingApproval,
  }
  }

  const qtyAvailable = inv?.qty_available ?? 0
  const qtyHeld = inv?.qty_held ?? 0
  const sellable = Math.max(
    0,
    inv?.available_quantity == null
      ? qtyAvailable - qtyHeld
      : Number(inv.available_quantity),
  )

  return {
    id: p.id,
    name: p.name,
    circuit: p.circuit,
    location: p.location,
    country: p.country,
    countryCode: p.country_code,
    date: p.event_date,
    dateRange: p.date_range,
    price,
    currency: p.currency,
    availability: sellable,
    totalCapacity: p.total_capacity,
    image: mapPackageImage(p.image),
    tier,
    duration: durationRaw,
    includes,
    description: description.trim() ? description : null,
    faqs: answeredPackageFaqs(parsePackageFaqs(p.faqs)),
    galleryImages: galleryImages.length > 0 ? galleryImages : undefined,
    trackMap,
    featured: p.featured,
    brochureUrl,
    guestGuideUrl,
    raceId: p.race_id,
    requiresBookingApproval,
  }
}

export function mapRaceRow(r: DbRace, packages: Package[]): Race {
  const racePackages = packages.filter(
    (pkg) => pkg.raceId === r.id || (!pkg.raceId && (pkg.date === r.event_date || pkg.circuit.includes(r.short_name))),
  )
  const validPrices = racePackages.map((p) => p.price).filter((p): p is number => p !== null && p > 0)
  const lowestPrice = validPrices.length > 0 ? Math.min(...validPrices) : 0

  return {
    id: r.id,
    name: r.name,
    shortName: r.short_name,
    circuit: r.circuit?.trim() || undefined,
    location: r.location,
    country: r.country,
    countryCode: r.country_code,
    date: r.event_date,
    dateRange: r.date_range,
    image: toDisplayImageUrl(r.image),
    packagesAvailable: racePackages.length,
    lowestPrice,
    season: r.season,
    category: r.category ?? null,
  }
}

export function buildCatalog(raceRows: DbRace[], packageRows: DbPackage[], inventoryRows: DbInventory[]) {
  const invByPackage = new Map(inventoryRows.map((i) => [i.package_id, i]))
  const packages: Package[] = packageRows.map((p) => mapPackageRow(p, invByPackage.get(p.id)))

  const races: Race[] = raceRows.map((r) => mapRaceRow(r, packages))

  return { races, packages }
}

export type { DbRace, DbPackage, DbInventory }
