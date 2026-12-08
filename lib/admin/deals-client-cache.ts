import {
  clearSessionJsonCache,
  readSessionJsonCache,
  writeSessionJsonCache,
} from "@/lib/admin/session-json-cache"
import type { BookingFormAdminRow, BookingFormEventRow } from "@/lib/booking-forms/types"
import type { DealListRow } from "@/lib/crm/deal-types"

export type DealsClientCache = {
  deals: DealListRow[]
  bookingForms: BookingFormAdminRow[]
  bookingFormEvents: BookingFormEventRow[]
  awaitingZkDealIds: string[]
  fetchedAt: number
}

const CACHE_KEY = "zk-admin-deals-board-v1"
const TTL_MS = 5 * 60 * 1000

function isCache(value: unknown): value is DealsClientCache {
  if (!value || typeof value !== "object") return false
  const parsed = value as DealsClientCache
  return (
    Array.isArray(parsed.deals) &&
    Array.isArray(parsed.bookingForms) &&
    Array.isArray(parsed.bookingFormEvents) &&
    Array.isArray(parsed.awaitingZkDealIds)
  )
}

export function readDealsClientCache(): DealsClientCache | null {
  return readSessionJsonCache(CACHE_KEY, TTL_MS, isCache)
}

export function writeDealsClientCache(value: Omit<DealsClientCache, "fetchedAt">): void {
  writeSessionJsonCache(CACHE_KEY, value)
}

export function clearDealsClientCache(): void {
  clearSessionJsonCache(CACHE_KEY)
}
