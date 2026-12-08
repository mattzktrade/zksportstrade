import { createAdminClient } from "@/lib/supabase/admin"
import { emptyNewsletterBody, type NewsletterBody } from "@/lib/crm/marketing-newsletter-html"
import { resolveAudienceMembers } from "@/lib/crm/marketing-audiences-store"
import { isCurrentlySendable, type MarketingAudienceFilter } from "@/lib/crm/marketing-audience"
import { isDeliveredRecipientStatus, isPendingRecipientStatus } from "@/lib/crm/marketing-newsletter-status"
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows"

export type MarketingNewsletterListRow = {
  id: string
  name: string
  subject: string
  status: string
  audienceId: string | null
  audienceName: string | null
  scheduledAt: string | null
  sentAt: string | null
  sent: number
  pending: number
  failed: number
  clicks: number
  enquiries: number
  bookings: number
}

type ListCounts = { sent: number; pending: number; failed: number; clicks: number; enquiries: number; bookings: number }

function emptyListCounts(): ListCounts {
  return { sent: 0, pending: 0, failed: 0, clicks: 0, enquiries: 0, bookings: 0 }
}

export async function listMarketingNewsletters(): Promise<MarketingNewsletterListRow[]> {
  const admin = createAdminClient()
  if (!admin) return []
  const { data } = await admin
    .from("marketing_newsletters")
    .select("id, name, subject, status, audience_id, scheduled_at, sent_at, marketing_audiences ( name )")
    .order("updated_at", { ascending: false })
  const ids = (data ?? []).map((row) => String(row.id))
  const stats = new Map<string, ListCounts>()
  if (ids.length > 0) {
    const [{ data: recipients }, { data: attributions }] = await Promise.all([
      fetchAllRows<{ newsletter_id: string; status: string; first_clicked_at: string | null }>((from, to) =>
        admin
          .from("marketing_newsletter_recipients")
          .select("newsletter_id, status, first_clicked_at")
          .in("newsletter_id", ids)
          .order("id")
          .range(from, to),
      ),
      fetchAllRows<{ newsletter_id: string; kind: string }>((from, to) =>
        admin
          .from("marketing_attributions")
          .select("newsletter_id, kind")
          .in("newsletter_id", ids)
          .order("id")
          .range(from, to),
      ),
    ])
    for (const row of recipients) {
      const id = String(row.newsletter_id)
      const current = stats.get(id) ?? emptyListCounts()
      if (isDeliveredRecipientStatus(row.status)) current.sent += 1
      if (isPendingRecipientStatus(row.status)) current.pending += 1
      if (row.status === "failed") current.failed += 1
      if (row.first_clicked_at) current.clicks += 1
      stats.set(id, current)
    }
    for (const row of attributions) {
      const id = String(row.newsletter_id)
      const current = stats.get(id) ?? emptyListCounts()
      if (row.kind === "enquiry") current.enquiries += 1
      if (row.kind === "booking") current.bookings += 1
      stats.set(id, current)
    }
  }
  return (data ?? []).map((row) => {
    const audience = row.marketing_audiences as { name?: string } | { name?: string }[] | null
    const audienceName = Array.isArray(audience) ? audience[0]?.name : audience?.name
    const counts = stats.get(String(row.id)) ?? emptyListCounts()
    return {
      id: String(row.id),
      name: String(row.name),
      subject: String(row.subject ?? ""),
      status: String(row.status),
      audienceId: row.audience_id ?? null,
      audienceName: audienceName ?? null,
      scheduledAt: row.scheduled_at ?? null,
      sentAt: row.sent_at ?? null,
      ...counts,
    }
  })
}

export type MarketingNewsletterDetail = {
  id: string
  name: string
  subject: string
  previewText: string
  status: string
  audienceId: string | null
  body: NewsletterBody
  scheduledAt: string | null
  sentAt: string | null
  ignoreFrequencyCap: boolean
  sent: number
  pending: number
  skipped: number
  failed: number
  opens: number
  clicks: number
  unsubscribes: number
  enquiries: number
  bookings: number
  attributedRevenue: number
  sampleNames: string[]
  audienceCount: number
  attributedDealIds: string[]
}

export async function getMarketingNewsletter(id: string): Promise<MarketingNewsletterDetail | null> {
  const admin = createAdminClient()
  if (!admin) return null
  const { data } = await admin
    .from("marketing_newsletters")
    .select("id, name, subject, preview_text, status, audience_id, body, scheduled_at, sent_at, ignore_frequency_cap")
    .eq("id", id)
    .maybeSingle()
  if (!data) return null
  const [recipientsRes, { data: attributions }] = await Promise.all([
    fetchAllRows<{
      status: string
      opened_at: string | null
      first_clicked_at: string | null
      unsubscribed_at: string | null
      email: string
    }>((from, to) =>
      admin
        .from("marketing_newsletter_recipients")
        .select("status, opened_at, first_clicked_at, unsubscribed_at, email")
        .eq("newsletter_id", id)
        .order("id")
        .range(from, to),
    ),
    admin.from("marketing_attributions").select("kind, amount, deal_id").eq("newsletter_id", id),
  ])
  const recipients = recipientsRes.data
  const sent = recipients.filter((row) => isDeliveredRecipientStatus(row.status)).length
  const pending = recipients.filter((row) => isPendingRecipientStatus(row.status)).length
  const skipped = (recipients ?? []).filter((row) => row.status === "skipped").length
  const failed = (recipients ?? []).filter((row) => row.status === "failed").length
  const opens = (recipients ?? []).filter((row) => row.opened_at).length
  const clicks = (recipients ?? []).filter((row) => row.first_clicked_at).length
  const unsubscribes = (recipients ?? []).filter((row) => row.unsubscribed_at || row.status === "unsubscribed").length
  const enquiries = (attributions ?? []).filter((row) => row.kind === "enquiry").length
  const bookings = (attributions ?? []).filter((row) => row.kind === "booking").length
  const attributedRevenue = (attributions ?? [])
    .filter((row) => row.kind === "booking")
    .reduce((sum, row) => sum + (Number(row.amount) || 0), 0)
  const body = (data.body ?? emptyNewsletterBody()) as NewsletterBody
  if (!body.blocks) body.blocks = emptyNewsletterBody().blocks
  let audienceCount = 0
  let sampleNames = (recipients ?? []).slice(0, 8).map((row) => String(row.email))
  if (data.audience_id) {
    const { data: audience } = await admin
      .from("marketing_audiences")
      .select("filter, frozen")
      .eq("id", data.audience_id)
      .maybeSingle()
    if (audience) {
      try {
        const members = (
          await resolveAudienceMembers((audience.filter ?? {}) as MarketingAudienceFilter, {
            audienceId: String(data.audience_id),
            frozen: Boolean(audience.frozen),
          })
        ).filter(isCurrentlySendable)
        audienceCount = members.length
        if (sampleNames.length === 0) {
          sampleNames = members.slice(0, 8).map((row) => row.name || row.email || "contact")
        }
      } catch (error) {
        console.warn("[marketing] audience count unavailable:", error instanceof Error ? error.message : error)
      }
    }
  }
  return {
    id: String(data.id),
    name: String(data.name),
    subject: String(data.subject ?? ""),
    previewText: String(data.preview_text ?? ""),
    status: String(data.status),
    audienceId: data.audience_id ?? null,
    body,
    scheduledAt: data.scheduled_at ?? null,
    sentAt: data.sent_at ?? null,
    ignoreFrequencyCap: Boolean(data.ignore_frequency_cap),
    sent,
    pending,
    skipped,
    failed,
    opens,
    clicks,
    unsubscribes,
    enquiries,
    bookings,
    attributedRevenue,
    sampleNames,
    audienceCount,
    attributedDealIds: (attributions ?? []).map((row) => String(row.deal_id)).filter(Boolean),
  }
}

export async function listRacesForMarketing(): Promise<Array<{ id: string; label: string; eventDate: string | null }>> {
  const admin = createAdminClient()
  if (!admin) return []
  const { data } = await admin.from("races").select("id, name, event_date, season").order("event_date")
  return (data ?? []).map((row) => {
    const name = String(row.name ?? row.id)
    const season = row.season ? String(row.season) : ""
    return {
      id: String(row.id),
      label: season && !name.includes(season) ? `${name} ${season}` : name,
      eventDate: row.event_date ? String(row.event_date) : null,
    }
  })
}
