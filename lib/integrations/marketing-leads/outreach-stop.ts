import { createAdminClient } from "@/lib/supabase/admin"
import { fetchAllRows, mapChunks, POSTGREST_IN_FILTER_SIZE } from "@/lib/supabase/fetch-all-rows"
import { missingOutreachRelation } from "@/lib/integrations/marketing-leads/outreach-labels"
import { MARKETING_OUTREACH_SEQUENCE, type MarketingOutreachStopReason } from "@/lib/integrations/marketing-leads/outreach-types"

export async function stopMarketingOutreach(
  dealId: string,
  reason: MarketingOutreachStopReason,
): Promise<{ ok: boolean; stopped: boolean }> {
  const admin = createAdminClient()
  if (!admin) return { ok: false, stopped: false }
  const now = new Date().toISOString()
  const { data, error } = await admin
    .from("marketing_outreach_enrollments")
    .update({
      status: "stopped",
      stop_reason: reason,
      stopped_at: now,
      next_stage_due_at: null,
      updated_at: now,
    })
    .eq("deal_id", dealId)
    .eq("status", "active")
    .select("id")
  if (error) {
    if (missingOutreachRelation(error)) return { ok: true, stopped: false }
    return { ok: false, stopped: false }
  }
  const stopped = (data ?? []).length > 0
  if (stopped) {
    await admin.from("deal_activities").insert({
      deal_id: dealId,
      actor_profile_id: null,
      action: "marketing_outreach_stopped",
      summary:
        reason === "replied"
          ? "Lead replied — marketing follow-up stopped"
          : reason === "staff"
            ? "Staff took over — marketing follow-up stopped"
            : reason === "not_interested"
              ? "Marked not interested — marketing follow-up stopped"
              : reason === "expired"
                ? "Enquiry expired — marketing follow-up stopped"
              : reason === "stop_keyword"
                ? "Lead asked to stop marketing follow-up"
                : reason === "no_channel"
                  ? "No email or phone for marketing follow-up"
                  : reason === "spoke"
                    ? "Spoke on the phone — marketing follow-up stopped"
                    : reason === "purchased"
                      ? "Booked — marketing follow-up stopped"
                      : reason === "do_not_contact"
                        ? "Do not contact — marketing follow-up stopped"
                        : reason === "website"
                          ? "Website availability request — marketing follow-up stopped"
                          : "Marketing follow-up stopped",
      metadata: { reason },
    })
  }
  return { ok: true, stopped }
}

export function staffStageShouldStopOutreach(enquiryStage: string): boolean {
  return enquiryStage !== "new"
}

/** Abu Dhabi landing-page / website availability requests must not stay on the Meta sequence. */
export async function stopWebsiteOriginOutreach(): Promise<{ stopped: number }> {
  const admin = createAdminClient()
  if (!admin) return { stopped: 0 }

  const { data: enrollments, error } = await fetchAllRows<{ deal_id: string }>((from, to) =>
    admin
      .from("marketing_outreach_enrollments")
      .select("deal_id")
      .eq("status", "active")
      .eq("sequence_key", MARKETING_OUTREACH_SEQUENCE)
      .order("deal_id")
      .range(from, to),
  )
  if (error) {
    if (missingOutreachRelation(error)) return { stopped: 0 }
    throw new Error(error.message)
  }

  const dealIds = [...new Set(enrollments.map((row) => String(row.deal_id)))]
  if (dealIds.length === 0) return { stopped: 0 }

  const websiteDealIds = new Set<string>()
  await mapChunks(dealIds, POSTGREST_IN_FILTER_SIZE, async (chunk) => {
    const [notesRes, ingestRes] = await Promise.all([
      admin.from("deals").select("id").in("id", chunk).ilike("notes", "Website enquiry%"),
      admin.from("marketing_lead_ingest").select("deal_id").in("deal_id", chunk).filter("payload->>origin", "eq", "website"),
    ])
    if (notesRes.error) throw new Error(notesRes.error.message)
    if (ingestRes.error) throw new Error(ingestRes.error.message)
    for (const row of notesRes.data ?? []) websiteDealIds.add(String(row.id))
    for (const row of ingestRes.data ?? []) {
      if (row.deal_id) websiteDealIds.add(String(row.deal_id))
    }
  })

  let stopped = 0
  for (const dealId of websiteDealIds) {
    const result = await stopMarketingOutreach(dealId, "website")
    if (result.stopped) stopped += 1
  }
  return { stopped }
}
