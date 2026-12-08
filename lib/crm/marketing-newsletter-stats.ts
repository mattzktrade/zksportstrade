import type { createAdminClient } from "@/lib/supabase/admin"
import { isDeliveredRecipientStatus, isPendingRecipientStatus } from "@/lib/crm/marketing-newsletter-status"
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows"

type AdminClient = NonNullable<ReturnType<typeof createAdminClient>>

export type NewsletterStats = {
  sent: number
  pending: number
  failed: number
  clicks: number
  enquiries: number
  bookings: number
}

export type NewsletterSendProgress = {
  id: string
  status: string
  sent: number
  pending: number
  failed: number
  clicks: number
}

export function emptyNewsletterStats(): NewsletterStats {
  return { sent: 0, pending: 0, failed: 0, clicks: 0, enquiries: 0, bookings: 0 }
}

type StatsRpcRow = {
  newsletter_id: string
  sent: number | string | null
  pending: number | string | null
  failed: number | string | null
  clicks: number | string | null
  enquiries: number | string | null
  bookings: number | string | null
}

/** Pass `null` for every newsletter. Grouped in SQL by `marketing_newsletter_stats`. */
export async function loadNewsletterStatsMap(
  admin: AdminClient,
  newsletterIds: string[] | null,
): Promise<Map<string, NewsletterStats>> {
  const map = new Map<string, NewsletterStats>()
  if (newsletterIds && newsletterIds.length === 0) return map
  const { data, error } = await admin.rpc("marketing_newsletter_stats", { newsletter_ids: newsletterIds })
  if (!error && Array.isArray(data)) {
    for (const row of data as StatsRpcRow[]) {
      map.set(String(row.newsletter_id), {
        sent: Number(row.sent ?? 0),
        pending: Number(row.pending ?? 0),
        failed: Number(row.failed ?? 0),
        clicks: Number(row.clicks ?? 0),
        enquiries: Number(row.enquiries ?? 0),
        bookings: Number(row.bookings ?? 0),
      })
    }
    return map
  }
  console.warn("[marketing] newsletter stats RPC unavailable, counting rows:", error?.message)
  return countNewsletterStatsFromRows(admin, newsletterIds)
}

async function countNewsletterStatsFromRows(
  admin: AdminClient,
  newsletterIds: string[] | null,
): Promise<Map<string, NewsletterStats>> {
  const map = new Map<string, NewsletterStats>()
  const [{ data: recipients }, { data: attributions }] = await Promise.all([
    fetchAllRows<{ newsletter_id: string; status: string; first_clicked_at: string | null }>((from, to) => {
      let query = admin.from("marketing_newsletter_recipients").select("newsletter_id, status, first_clicked_at")
      if (newsletterIds) query = query.in("newsletter_id", newsletterIds)
      return query.order("id").range(from, to)
    }),
    fetchAllRows<{ newsletter_id: string; kind: string }>((from, to) => {
      let query = admin.from("marketing_attributions").select("newsletter_id, kind")
      if (newsletterIds) query = query.in("newsletter_id", newsletterIds)
      return query.order("id").range(from, to)
    }),
  ])
  for (const row of recipients) {
    const id = String(row.newsletter_id)
    const current = map.get(id) ?? emptyNewsletterStats()
    if (isDeliveredRecipientStatus(row.status)) current.sent += 1
    if (isPendingRecipientStatus(row.status)) current.pending += 1
    if (row.status === "failed") current.failed += 1
    if (row.first_clicked_at) current.clicks += 1
    map.set(id, current)
  }
  for (const row of attributions) {
    const id = String(row.newsletter_id)
    const current = map.get(id) ?? emptyNewsletterStats()
    if (row.kind === "enquiry") current.enquiries += 1
    if (row.kind === "booking") current.bookings += 1
    map.set(id, current)
  }
  return map
}
