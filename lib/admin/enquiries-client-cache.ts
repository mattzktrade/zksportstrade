import {
  clearSessionJsonCache,
  readSessionJsonCache,
  writeSessionJsonCache,
} from "@/lib/admin/session-json-cache"
import type { BookingFormAdminRow, BookingFormEventRow } from "@/lib/booking-forms/types"
import type { EnquiryCallSummary } from "@/lib/crm/call-outcomes"
import type { DealListRow } from "@/lib/crm/deal-types"
import type { EnquiryOutreachBadge } from "@/lib/integrations/marketing-leads/outreach-labels"

export type EnquiriesClientCache = {
  deals: DealListRow[]
  outreachByDeal: Record<string, EnquiryOutreachBadge>
  callsByDeal: Record<string, EnquiryCallSummary>
  outreachSequenceEnabled: boolean
  convertedThisMonth: number
  bookingForms: BookingFormAdminRow[]
  bookingFormEvents: BookingFormEventRow[]
  fetchedAt: number
}

const CACHE_KEY = "zk-admin-enquiries-board-v1"
const TTL_MS = 5 * 60 * 1000

function isCache(value: unknown): value is EnquiriesClientCache {
  if (!value || typeof value !== "object") return false
  const parsed = value as EnquiriesClientCache
  return (
    Array.isArray(parsed.deals) &&
    Array.isArray(parsed.bookingForms) &&
    Array.isArray(parsed.bookingFormEvents) &&
    typeof parsed.outreachByDeal === "object" &&
    parsed.outreachByDeal != null &&
    typeof parsed.callsByDeal === "object" &&
    parsed.callsByDeal != null
  )
}

export function readEnquiriesClientCache(): EnquiriesClientCache | null {
  return readSessionJsonCache(CACHE_KEY, TTL_MS, isCache)
}

export function writeEnquiriesClientCache(
  value: Omit<EnquiriesClientCache, "fetchedAt">,
): void {
  writeSessionJsonCache(CACHE_KEY, value)
}

export function clearEnquiriesClientCache(): void {
  clearSessionJsonCache(CACHE_KEY)
}
