import { createAdminClient } from "@/lib/supabase/admin"
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows"
import {
  isoDateOnly,
  isFormula1MarketingRace,
  mergeCalendarRows,
  type CalendarRow,
  type MarketingBeatKind,
  type MarketingCalendarRace,
  type OpsThankYouSummary,
  type SavedCalendarItem,
} from "@/lib/crm/marketing-calendar"
import { isDirectClientAccount, thankYouDue } from "@/lib/operations/fulfilment"
import { isBookedDealStage } from "@/lib/crm/marketing-audience"
import { isDeliveredRecipientStatus } from "@/lib/crm/marketing-newsletter-status"
import { parseAccountKinds } from "@/lib/crm/account-kinds"

export async function loadMarketingCalendar(now = new Date()): Promise<{
  rows: CalendarRow[]
  races: MarketingCalendarRace[]
}> {
  const admin = createAdminClient()
  if (!admin) return { rows: [], races: [] }
  const today = isoDateOnly(now)
  const [{ data: raceRows }, { data: savedRows }, { data: newsletters }] = await Promise.all([
    admin.from("races").select("id, name, event_date, season, image, category").order("event_date"),
    admin
      .from("marketing_calendar_items")
      .select(
        "id, beat_kind, race_id, series_key, send_on, status, purpose, audience_id, newsletter_id, marketing_audiences ( name ), marketing_newsletters!marketing_calendar_items_newsletter_id_fkey ( name )",
      )
      .order("send_on"),
    admin.from("marketing_newsletters").select("id, name"),
  ])
  const races: MarketingCalendarRace[] = (raceRows ?? [])
    .map((row) => ({
      id: String(row.id),
      name: String(row.name ?? "Event"),
      eventDate: row.event_date ? String(row.event_date).slice(0, 10) : null,
      season: row.season == null ? null : Number(row.season),
      image: row.image ?? null,
      category: row.category ? String(row.category) : null,
    }))
    .filter((row) => isFormula1MarketingRace(row.category))
  const stats = await loadNewsletterStats()
  const saved: SavedCalendarItem[] = (savedRows ?? []).map((row) => {
    const audience = row.marketing_audiences as { name?: string } | { name?: string }[] | null
    const letter = row.marketing_newsletters as { name?: string } | { name?: string }[] | null
    const audienceName = Array.isArray(audience) ? audience[0]?.name : audience?.name
    const newsletterName = Array.isArray(letter) ? letter[0]?.name : letter?.name
    return {
      id: String(row.id),
      beatKind: row.beat_kind as MarketingBeatKind,
      raceId: row.race_id ?? null,
      seriesKey: row.series_key ?? null,
      sendOn: String(row.send_on).slice(0, 10),
      status: row.status as SavedCalendarItem["status"],
      purpose: String(row.purpose ?? ""),
      audienceId: row.audience_id ?? null,
      newsletterId: row.newsletter_id ?? null,
      audienceName: audienceName ?? null,
      newsletterName: newsletterName ?? (newsletters ?? []).find((item) => item.id === row.newsletter_id)?.name ?? null,
      stats: row.newsletter_id ? stats.get(String(row.newsletter_id)) ?? null : null,
    }
  })
  const opsByRace = await loadOpsThankYouByRace(races, today)
  return {
    races,
    rows: mergeCalendarRows({ races, saved, opsByRace, today }),
  }
}

async function loadNewsletterStats(): Promise<
  Map<string, { sent: number; clicks: number; enquiries: number; bookings: number }>
> {
  const admin = createAdminClient()
  const map = new Map<string, { sent: number; clicks: number; enquiries: number; bookings: number }>()
  if (!admin) return map
  const [{ data: recipients }, { data: attributions }] = await Promise.all([
    fetchAllRows<{ newsletter_id: string; status: string; first_clicked_at: string | null }>((from, to) =>
      admin
        .from("marketing_newsletter_recipients")
        .select("newsletter_id, status, first_clicked_at")
        .order("id")
        .range(from, to),
    ),
    fetchAllRows<{ newsletter_id: string; kind: string }>((from, to) =>
      admin.from("marketing_attributions").select("newsletter_id, kind").order("id").range(from, to),
    ),
  ])
  for (const row of recipients) {
    const id = String(row.newsletter_id)
    const current = map.get(id) ?? { sent: 0, clicks: 0, enquiries: 0, bookings: 0 }
    if (isDeliveredRecipientStatus(row.status)) current.sent += 1
    if (row.first_clicked_at) current.clicks += 1
    map.set(id, current)
  }
  for (const row of attributions ?? []) {
    const id = String(row.newsletter_id)
    const current = map.get(id) ?? { sent: 0, clicks: 0, enquiries: 0, bookings: 0 }
    if (row.kind === "enquiry") current.enquiries += 1
    if (row.kind === "booking") current.bookings += 1
    map.set(id, current)
  }
  return map
}

async function loadOpsThankYouByRace(
  races: MarketingCalendarRace[],
  today: string,
): Promise<Record<string, OpsThankYouSummary>> {
  const admin = createAdminClient()
  const out: Record<string, OpsThankYouSummary> = {}
  for (const race of races) out[race.id] = { due: 0, sent: 0, skipped: 0 }
  if (!admin) return out
  const raceIds = races.map((row) => row.id)
  if (raceIds.length === 0) return out
  const dealsRes = await fetchAllRows<{
    id: string
    race_id: string | null
    account_id: string | null
    stage: string
  }>((from, to) =>
    admin
      .from("deals")
      .select("id, race_id, account_id, stage")
      .in("race_id", raceIds)
      .order("id")
      .range(from, to),
  )
  const booked = (dealsRes.data ?? []).filter((row) => isBookedDealStage(row.stage))
  const dealIds = booked.map((row) => row.id)
  const accountIds = [...new Set(booked.map((row) => row.account_id).filter(Boolean))] as string[]
  const kindsByAccount = new Map<string, ReturnType<typeof parseAccountKinds>>()
  const emailByDeal = new Map<string, string>()
  const opsByDeal = new Map<string, { skipped: string | null; delivery: string; fulfilment: string }>()
  for (let i = 0; i < accountIds.length; i += 80) {
    const slice = accountIds.slice(i, i + 80)
    const { data } = await admin.from("crm_accounts").select("id, account_types").in("id", slice)
    for (const row of data ?? []) kindsByAccount.set(String(row.id), parseAccountKinds(row.account_types))
  }
  for (let i = 0; i < dealIds.length; i += 80) {
    const slice = dealIds.slice(i, i + 80)
    if (!slice.length) continue
    const [{ data: emails }, { data: ops }] = await Promise.all([
      admin.from("operations_emails").select("deal_id, kind, sent_at").in("deal_id", slice).eq("kind", "after_event"),
      admin
        .from("deal_operations")
        .select("deal_id, thank_you_skipped_at, delivery_status, fulfilment_status")
        .in("deal_id", slice),
    ])
    for (const row of emails ?? []) {
      if (row.deal_id) emailByDeal.set(String(row.deal_id), String(row.sent_at))
    }
    for (const row of ops ?? []) {
      if (!row.deal_id) continue
      opsByDeal.set(String(row.deal_id), {
        skipped: row.thank_you_skipped_at ? String(row.thank_you_skipped_at) : null,
        delivery: String(row.delivery_status ?? "not_ready"),
        fulfilment: String(row.fulfilment_status ?? "confirmed"),
      })
    }
  }
  for (const deal of booked) {
    const raceId = deal.race_id
    if (!raceId || !out[raceId]) continue
    const race = races.find((row) => row.id === raceId)
    const sentAt = emailByDeal.get(deal.id) ?? null
    const ops = opsByDeal.get(deal.id)
    if (sentAt) {
      out[raceId].sent += 1
      continue
    }
    if (ops?.skipped) {
      out[raceId].skipped += 1
      continue
    }
    if (
      thankYouDue(
        {
          isDirectClient: isDirectClientAccount(kindsByAccount.get(deal.account_id ?? "") ?? []),
          eventDate: race?.eventDate ?? null,
          thankYouSentAt: sentAt,
          thankYouSkippedAt: ops?.skipped ?? null,
          deliveryStatus: ops?.delivery ?? "not_ready",
          fulfilmentStatus: ops?.fulfilment ?? "confirmed",
        },
        today,
      )
    ) {
      out[raceId].due += 1
    }
  }
  return out
}
