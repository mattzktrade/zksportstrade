import { unstable_noStore as noStore } from "next/cache"
import { chunkList } from "@/lib/supabase/fetch-all-rows"
import { createClient } from "@/lib/supabase/server"
import { ADMIN_READ_TTL_MS, rememberTtl } from "@/lib/server/ttl-cache"
import type {
  BookingFormAdminRow,
  BookingFormEventRow,
} from "@/lib/booking-forms/types"

const BOOKING_FORM_ADMIN_SELECT =
  "id, deal_id, document_ref, revision, status, client_name, client_email, sent_at, first_viewed_at, client_signed_at, zk_signed_at, completed_at, client_token_expires_at, reminder_count, last_reminder_at, last_error, unsigned_pdf_path, final_pdf_path, created_at"

export async function getBookingFormsForDeals(): Promise<{
  forms: BookingFormAdminRow[]
  events: BookingFormEventRow[]
}> {
  noStore()
  return rememberTtl("booking-forms-for-deals", ADMIN_READ_TTL_MS, loadBookingFormsForDeals)
}

async function loadBookingFormsForDeals(): Promise<{
  forms: BookingFormAdminRow[]
  events: BookingFormEventRow[]
}> {
  const supabase = await createClient()
  const [{ data: forms, error }, { data: awaitingZkForms }] = await Promise.all([
    supabase
      .from("booking_forms")
      .select(BOOKING_FORM_ADMIN_SELECT)
      .order("created_at", { ascending: false })
      .limit(500),
    supabase
      .from("booking_forms")
      .select(BOOKING_FORM_ADMIN_SELECT)
      .eq("status", "awaiting_zk_signature")
      .order("created_at", { ascending: false }),
  ])
  if (error || !forms) return { forms: [], events: [] }

  const byId = new Map<string, BookingFormAdminRow>()
  for (const form of forms as BookingFormAdminRow[]) byId.set(String(form.id), form)
  for (const form of (awaitingZkForms ?? []) as BookingFormAdminRow[]) {
    byId.set(String(form.id), form)
  }
  const merged = [...byId.values()]
  const formIds = merged.map((form) => String(form.id))
  const eventRows: BookingFormEventRow[] = []
  const eventResults = await Promise.all(
    chunkList(formIds, 80).map((chunk) =>
      supabase
        .from("booking_form_events")
        .select("id, booking_form_id, event_type, actor_email, metadata, created_at")
        .in("booking_form_id", chunk)
        .order("created_at", { ascending: false })
        .limit(400),
    ),
  )
  for (const { data: events } of eventResults) {
    eventRows.push(...((events ?? []) as BookingFormEventRow[]))
    if (eventRows.length >= 2000) break
  }

  return {
    forms: merged,
    events: eventRows.slice(0, 2000),
  }
}

export async function listNativeBookingFormsAwaitingApprovalDealIds(): Promise<string[]> {
  noStore()
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("booking_forms")
    .select("deal_id")
    .eq("status", "awaiting_zk_signature")
    .order("created_at", { ascending: true })
  if (error || !data) return []
  return data.map((row) => String(row.deal_id ?? "")).filter(Boolean)
}

export async function countNativeBookingFormsAwaitingApproval(): Promise<number> {
  noStore()
  const supabase = await createClient()
  const { count, error } = await supabase
    .from("booking_forms")
    .select("*", { count: "exact", head: true })
    .eq("status", "awaiting_zk_signature")
  if (error) return 0
  return count ?? 0
}

export async function countNativeBookingFormsReadyToSend(): Promise<number> {
  noStore()
  const supabase = await createClient()
  const { count, error } = await supabase
    .from("deals")
    .select("*", { count: "exact", head: true })
    .eq("stage", "awaiting_booking_form_send")
  if (error) return 0
  return count ?? 0
}

export async function getBookingFormsForDeal(dealId: string): Promise<{
  form: BookingFormAdminRow | null
  events: BookingFormEventRow[]
}> {
  noStore()
  const id = dealId.trim()
  if (!id) return { form: null, events: [] }
  const supabase = await createClient()
  const { data: forms, error } = await supabase
    .from("booking_forms")
    .select(BOOKING_FORM_ADMIN_SELECT)
    .eq("deal_id", id)
    .order("revision", { ascending: false })
    .limit(1)
  if (error || !forms?.[0]) return { form: null, events: [] }
  const form = forms[0] as BookingFormAdminRow
  const { data: events } = await supabase
    .from("booking_form_events")
    .select("id, booking_form_id, event_type, actor_email, metadata, created_at")
    .eq("booking_form_id", form.id)
    .order("created_at", { ascending: false })
  return { form, events: (events ?? []) as BookingFormEventRow[] }
}

