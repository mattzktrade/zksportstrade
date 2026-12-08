"use server"

import { revalidatePath } from "next/cache"
import { createAdminClient } from "@/lib/supabase/admin"
import { getPortalProfile } from "@/lib/supabase/profile"
import { hasCmsPermission } from "@/lib/auth/permissions"
import { getServerSiteOrigin } from "@/lib/auth/site-origin"
import {
  uniqueAbSplitNames,
  DEFAULT_AUDIENCE_FILTER,
  partitionAudienceForAbTest,
  sanitizeAudienceFilter,
  type MarketingAudienceFilter,
} from "@/lib/crm/marketing-audience"
import {
  resolveAudienceMembers,
  saveAudienceMembersSnapshot,
} from "@/lib/crm/marketing-audiences-store"
import type { AudienceOverrideKind } from "@/lib/crm/marketing-audience"
import { emptyNewsletterBody, renderNewsletterHtml, type NewsletterBody } from "@/lib/crm/marketing-newsletter-html"
import {
  resumeNewsletterSending,
  startNewsletterSending,
  stopNewsletterSending,
} from "@/lib/crm/marketing-newsletter-process"
import {
  emptyNewsletterStats,
  loadNewsletterStatsMap,
  type NewsletterSendProgress,
} from "@/lib/crm/marketing-newsletter-stats"
import { sendMarketingNewsletterEmail } from "@/lib/email/send-marketing-newsletter"
import { marketingUnsubscribeUrl } from "@/lib/crm/marketing-unsubscribe"
import { raceSeriesKey } from "@/lib/crm/race-series"

async function requireMarketing() {
  const profile = await getPortalProfile()
  if (!profile) return { ok: false as const, message: "Not signed in." }
  if (!hasCmsPermission(profile, "deals.view")) {
    return { ok: false as const, message: "You do not have permission for marketing." }
  }
  const admin = createAdminClient()
  if (!admin) return { ok: false as const, message: "Admin client is not configured." }
  return { ok: true as const, admin, profile }
}

function revalidateMarketing() {
  revalidatePath("/admin/marketing/calendar")
  revalidatePath("/admin/marketing/audiences")
  revalidatePath("/admin/marketing/newsletters")
}

export async function saveMarketingAudience(input: {
  id?: string | null
  name: string
  description?: string
  filter: MarketingAudienceFilter
  freeze?: boolean
}): Promise<{ ok: boolean; message: string; id?: string }> {
  const gate = await requireMarketing()
  if (!gate.ok) return gate
  const name = input.name.trim()
  if (!name) return { ok: false, message: "Name the group." }
  const filter = sanitizeAudienceFilter(input.filter)
  const freeze = Boolean(input.freeze)
  let id = input.id ?? null
  let wasFrozen = false
  if (id) {
    const { data: existing } = await gate.admin.from("marketing_audiences").select("frozen").eq("id", id).maybeSingle()
    wasFrozen = Boolean(existing?.frozen)
    const { error } = await gate.admin
      .from("marketing_audiences")
      .update({
        name,
        description: input.description?.trim() || null,
        filter,
        frozen: freeze,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
    if (error) return { ok: false, message: error.message }
  } else {
    const { data, error } = await gate.admin
      .from("marketing_audiences")
      .insert({
        name,
        description: input.description?.trim() || null,
        filter,
        frozen: freeze,
        created_by: gate.profile.id,
      })
      .select("id")
      .single()
    if (error || !data) return { ok: false, message: error?.message || "Could not save." }
    id = String(data.id)
  }
  if (freeze && id && !wasFrozen) {
    const members = await resolveAudienceMembers(filter, { audienceId: id, frozen: false })
    await saveAudienceMembersSnapshot(gate.admin, id, members)
  }
  revalidateMarketing()
  return { ok: true, message: freeze ? "Group saved as a snapshot." : "Audience saved.", id }
}

export async function splitMarketingAudience(input: { audienceId: string }): Promise<{
  ok: boolean
  message: string
  aId?: string
  bId?: string
  aCount?: number
  bCount?: number
}> {
  const gate = await requireMarketing()
  if (!gate.ok) return gate
  const audienceId = input.audienceId.trim()
  if (!audienceId) return { ok: false, message: "Pick a group to split." }

  const { data: audience, error: loadError } = await gate.admin
    .from("marketing_audiences")
    .select("id, name, description, filter, frozen, ab_pair_id")
    .eq("id", audienceId)
    .maybeSingle()
  if (loadError) {
    if (/ab_pair_id/.test(loadError.message)) {
      return { ok: false, message: "Apply the A/B split database migration first." }
    }
    return { ok: false, message: loadError.message }
  }
  if (!audience) return { ok: false, message: "Group not found." }
  if (audience.ab_pair_id) {
    return { ok: false, message: "This group is already half of an A/B test. Split the live group instead." }
  }

  const members = await resolveAudienceMembers((audience.filter ?? {}) as MarketingAudienceFilter, {
    audienceId,
    frozen: Boolean(audience.frozen),
  })
  if (members.length < 2) {
    return { ok: false, message: "Need at least two people in the group to split." }
  }

  const { data: existingNames } = await gate.admin.from("marketing_audiences").select("name")
  const stamp = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
  const names = uniqueAbSplitNames(
    String(audience.name),
    (existingNames ?? []).map((row) => String(row.name)),
    stamp,
  )
  const { a, b } = partitionAudienceForAbTest(members)
  const pairId = crypto.randomUUID()
  const now = new Date().toISOString()
  const filter = sanitizeAudienceFilter(audience.filter)
  const shared = {
    description: audience.description,
    filter,
    frozen: true,
    ab_pair_id: pairId,
    ab_source_audience_id: audienceId,
    created_by: gate.profile.id,
    updated_at: now,
  }

  let created = await gate.admin
    .from("marketing_audiences")
    .insert([
      { ...shared, name: names.a, ab_variant: "A" },
      { ...shared, name: names.b, ab_variant: "B" },
    ])
    .select("id, ab_variant")

  if (created.error && /ab_source_audience_id/.test(created.error.message)) {
    const withoutSource = {
      description: shared.description,
      filter: shared.filter,
      frozen: shared.frozen,
      ab_pair_id: shared.ab_pair_id,
      created_by: shared.created_by,
      updated_at: shared.updated_at,
    }
    created = await gate.admin
      .from("marketing_audiences")
      .insert([
        { ...withoutSource, name: names.a, ab_variant: "A" },
        { ...withoutSource, name: names.b, ab_variant: "B" },
      ])
      .select("id, ab_variant")
  }
  if (created.error || !created.data?.length) {
    if (created.error && /ab_pair_id|ab_variant/.test(created.error.message)) {
      return { ok: false, message: "Apply the A/B split database migration first." }
    }
    return { ok: false, message: created.error?.message || "Could not create the A/B copies." }
  }

  const aId = created.data.find((row) => row.ab_variant === "A")?.id
  const bId = created.data.find((row) => row.ab_variant === "B")?.id
  if (!aId || !bId) {
    await gate.admin.from("marketing_audiences").delete().in("id", created.data.map((row) => String(row.id)))
    return { ok: false, message: "Could not create both A and B." }
  }

  try {
    await saveAudienceMembersSnapshot(gate.admin, String(aId), a)
    await saveAudienceMembersSnapshot(gate.admin, String(bId), b)
  } catch (error) {
    await gate.admin.from("marketing_audiences").delete().in("id", [String(aId), String(bId)])
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Could not finish the split.",
    }
  }

  const { count: calendarCount } = await gate.admin
    .from("marketing_calendar_items")
    .select("id", { count: "exact", head: true })
    .eq("audience_id", audienceId)
  const calendarNote =
    (calendarCount ?? 0) > 0
      ? " Calendar sends on this live group still go to everyone — attach the two test emails to A and B."
      : ""

  revalidateMarketing()
  return {
    ok: true,
    message: `This group is still live. Frozen copies: A (${a.length}) and B (${b.length}).${calendarNote}`,
    aId: String(aId),
    bId: String(bId),
    aCount: a.length,
    bCount: b.length,
  }
}

export async function setAudienceMemberOverride(input: {
  audienceId: string
  contactId: string
  kind: AudienceOverrideKind | "clear"
}): Promise<{ ok: boolean; message: string }> {
  const gate = await requireMarketing()
  if (!gate.ok) return gate
  const audienceId = input.audienceId.trim()
  const contactId = input.contactId.trim()
  if (!audienceId || !contactId) return { ok: false, message: "Pick a person." }

  const { data: audience } = await gate.admin
    .from("marketing_audiences")
    .select("id, frozen")
    .eq("id", audienceId)
    .maybeSingle()
  if (!audience) return { ok: false, message: "Group not found." }
  if (audience.frozen) {
    return { ok: false, message: "This is a snapshot — use add/remove on the list, not live overrides." }
  }

  if (input.kind === "clear") {
    const { error } = await gate.admin
      .from("marketing_audience_overrides")
      .delete()
      .eq("audience_id", audienceId)
      .eq("contact_id", contactId)
    if (error) return { ok: false, message: error.message }
    revalidateMarketing()
    return { ok: true, message: "Restored to the live filter." }
  }

  const { error } = await gate.admin.from("marketing_audience_overrides").upsert(
    {
      audience_id: audienceId,
      contact_id: contactId,
      kind: input.kind,
    },
    { onConflict: "audience_id,contact_id" },
  )
  if (error) return { ok: false, message: error.message }
  revalidateMarketing()
  return { ok: true, message: input.kind === "exclude" ? "Removed from this group." : "Added to this group." }
}

export async function addAudienceSnapshotMember(input: {
  audienceId: string
  contactId: string
}): Promise<{ ok: boolean; message: string }> {
  const gate = await requireMarketing()
  if (!gate.ok) return gate
  const { data: audience } = await gate.admin
    .from("marketing_audiences")
    .select("id, frozen")
    .eq("id", input.audienceId)
    .maybeSingle()
  if (!audience?.frozen) return { ok: false, message: "Only snapshot groups use this add." }

  const { data: contact } = await gate.admin
    .from("crm_contacts")
    .select("id, account_id, email")
    .eq("id", input.contactId)
    .maybeSingle()
  if (!contact) return { ok: false, message: "Contact not found." }

  const { error } = await gate.admin.from("marketing_audience_members").upsert(
    {
      audience_id: input.audienceId,
      contact_id: String(contact.id),
      account_id: contact.account_id ?? null,
      email: contact.email ?? null,
      snapshot_at: new Date().toISOString(),
    },
    { onConflict: "audience_id,contact_id" },
  )
  if (error) return { ok: false, message: error.message }
  await gate.admin
    .from("marketing_audiences")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", input.audienceId)
  revalidateMarketing()
  return { ok: true, message: "Added to the snapshot." }
}

export async function removeAudienceSnapshotMember(input: {
  audienceId: string
  contactId: string
}): Promise<{ ok: boolean; message: string }> {
  const gate = await requireMarketing()
  if (!gate.ok) return gate
  const { data: audience } = await gate.admin
    .from("marketing_audiences")
    .select("id, frozen")
    .eq("id", input.audienceId)
    .maybeSingle()
  if (!audience?.frozen) return { ok: false, message: "Only snapshot groups use this remove." }

  const { error } = await gate.admin
    .from("marketing_audience_members")
    .delete()
    .eq("audience_id", input.audienceId)
    .eq("contact_id", input.contactId)
  if (error) return { ok: false, message: error.message }
  await gate.admin
    .from("marketing_audiences")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", input.audienceId)
  revalidateMarketing()
  return { ok: true, message: "Removed from the snapshot." }
}

export async function deleteMarketingNewsletter(input: {
  id: string
}): Promise<{ ok: boolean; message: string }> {
  const gate = await requireMarketing()
  if (!gate.ok) return gate
  const id = input.id.trim()
  if (!id) return { ok: false, message: "Missing newsletter." }
  const { data: existing } = await gate.admin
    .from("marketing_newsletters")
    .select("id, status, name")
    .eq("id", id)
    .maybeSingle()
  if (!existing) return { ok: false, message: "Newsletter not found." }
  if (existing.status === "sending") {
    return { ok: false, message: "Wait until the send finishes before deleting." }
  }
  const { error } = await gate.admin.from("marketing_newsletters").delete().eq("id", id)
  if (error) return { ok: false, message: error.message }
  revalidateMarketing()
  return { ok: true, message: "Newsletter deleted." }
}

export async function saveMarketingNewsletter(input: {
  id?: string | null
  name: string
  subject: string
  previewText: string
  audienceId: string | null
  body: NewsletterBody
  calendarItemId?: string | null
  /** Skip list refresh — used while typing so a paste is not lost on reload. */
  quiet?: boolean
}): Promise<{ ok: boolean; message: string; id?: string }> {
  const gate = await requireMarketing()
  if (!gate.ok) return gate
  const name = input.name.trim()
  if (!name) return { ok: false, message: "Name the newsletter." }
  const payload = {
    name,
    subject: input.subject.trim(),
    preview_text: input.previewText.trim(),
    audience_id: input.audienceId,
    body: input.body ?? emptyNewsletterBody(),
    calendar_item_id: input.calendarItemId ?? null,
    updated_at: new Date().toISOString(),
  }
  let id = input.id ?? null
  if (id) {
    const { error } = await gate.admin.from("marketing_newsletters").update(payload).eq("id", id)
    if (error) return { ok: false, message: error.message }
  } else {
    const { data, error } = await gate.admin
      .from("marketing_newsletters")
      .insert({ ...payload, status: "draft", created_by: gate.profile.id })
      .select("id")
      .single()
    if (error || !data) return { ok: false, message: error?.message || "Could not save." }
    id = String(data.id)
  }
  if (input.calendarItemId && id) {
    await gate.admin
      .from("marketing_calendar_items")
      .update({
        newsletter_id: id,
        audience_id: input.audienceId,
        status: "draft",
        updated_at: new Date().toISOString(),
      })
      .eq("id", input.calendarItemId)
  }
  if (!input.quiet) {
    revalidateMarketing()
    revalidatePath(`/admin/marketing/newsletters/${id}`)
  }
  return { ok: true, message: "Draft saved.", id }
}

async function requireSender() {
  const gate = await requireMarketing()
  if (!gate.ok) return gate
  if (!hasCmsPermission(gate.profile, "deals.manage")) {
    return { ok: false as const, message: "You need permission to send." }
  }
  return gate
}

function revalidateNewsletter(newsletterId: string) {
  revalidateMarketing()
  revalidatePath(`/admin/marketing/newsletters/${newsletterId}`)
}

export async function startMarketingNewsletterSending(input: {
  newsletterId: string
  ignoreFrequencyCap?: boolean
}): Promise<{ ok: boolean; message: string }> {
  const gate = await requireSender()
  if (!gate.ok) return gate
  const result = await startNewsletterSending({
    newsletterId: input.newsletterId,
    ignoreFrequencyCap: input.ignoreFrequencyCap,
  })
  revalidateNewsletter(input.newsletterId)
  return result
}

export async function stopMarketingNewsletterSending(input: {
  newsletterId: string
}): Promise<{ ok: boolean; message: string }> {
  const gate = await requireSender()
  if (!gate.ok) return gate
  const result = await stopNewsletterSending({ newsletterId: input.newsletterId })
  revalidateNewsletter(input.newsletterId)
  return result
}

export async function resumeMarketingNewsletterSending(input: {
  newsletterId: string
}): Promise<{ ok: boolean; message: string }> {
  const gate = await requireSender()
  if (!gate.ok) return gate
  const result = await resumeNewsletterSending({ newsletterId: input.newsletterId })
  revalidateNewsletter(input.newsletterId)
  return result
}

/** Lightweight poll for send progress; avoids re-rendering the whole page every few seconds. */
export async function getNewsletterSendProgress(input: {
  newsletterIds: string[]
}): Promise<NewsletterSendProgress[]> {
  const gate = await requireMarketing()
  if (!gate.ok) return []
  const ids = [...new Set(input.newsletterIds.map((id) => id.trim()).filter(Boolean))].slice(0, 50)
  if (ids.length === 0) return []
  const [{ data: rows }, stats] = await Promise.all([
    gate.admin.from("marketing_newsletters").select("id, status").in("id", ids),
    loadNewsletterStatsMap(gate.admin, ids),
  ])
  return (rows ?? []).map((row) => {
    const counts = stats.get(String(row.id)) ?? emptyNewsletterStats()
    return {
      id: String(row.id),
      status: String(row.status),
      sent: counts.sent,
      pending: counts.pending,
      failed: counts.failed,
      clicks: counts.clicks,
    }
  })
}

export async function sendNewsletterTest(input: {
  newsletterId: string
}): Promise<{ ok: boolean; message: string }> {
  const gate = await requireMarketing()
  if (!gate.ok) return gate
  const { data } = await gate.admin
    .from("marketing_newsletters")
    .select("subject, preview_text, body, name")
    .eq("id", input.newsletterId)
    .maybeSingle()
  if (!data) return { ok: false, message: "Newsletter not found." }
  const to = gate.profile.email?.trim()
  if (!to) return { ok: false, message: "Your login has no email address." }
  const origin = getServerSiteOrigin()
  const unsubscribeUrl = marketingUnsubscribeUrl(origin, to)
  const body = (data.body ?? emptyNewsletterBody()) as NewsletterBody
  body.previewText = data.preview_text || body.previewText
  const rendered = renderNewsletterHtml({
    body,
    merge: { firstName: gate.profile.full_name || "there" },
    origin,
    token: null,
    campaign: "test",
    unsubscribeUrl,
  })
  const sent = await sendMarketingNewsletterEmail({
    to,
    subject: `[Test] ${data.subject || data.name}`,
    html: rendered.html,
    text: rendered.text,
    unsubscribeUrl,
  })
  if (!sent.ok) return { ok: false, message: sent.error || sent.skipped || "Could not send the test." }
  return { ok: true, message: `Test sent to ${to}.` }
}

export async function skipCalendarItem(input: {
  id?: string | null
  skip: boolean
  beatKind?: string
  raceId?: string | null
  sendOn?: string
  purpose?: string
}): Promise<{ ok: boolean; message: string }> {
  const gate = await requireMarketing()
  if (!gate.ok) return gate
  const now = new Date().toISOString()
  let id = input.id ?? null
  if (!id && input.beatKind && input.raceId) {
    const { data: existing } = await gate.admin
      .from("marketing_calendar_items")
      .select("id")
      .eq("beat_kind", input.beatKind)
      .eq("race_id", input.raceId)
      .maybeSingle()
    id = existing?.id ? String(existing.id) : null
  }
  if (id) {
    const { error } = await gate.admin
      .from("marketing_calendar_items")
      .update({ status: input.skip ? "skipped" : "suggested", updated_at: now })
      .eq("id", id)
    if (error) return { ok: false, message: error.message }
  } else if (input.skip) {
    const { error } = await gate.admin.from("marketing_calendar_items").insert({
      beat_kind: input.beatKind || "custom",
      race_id: input.raceId ?? null,
      series_key: input.raceId ? raceSeriesKey(input.raceId) : null,
      send_on: input.sendOn || now.slice(0, 10),
      purpose: input.purpose || "",
      status: "skipped",
      created_by: gate.profile.id,
    })
    if (error) return { ok: false, message: error.message }
  } else {
    return { ok: false, message: "Nothing to restore." }
  }
  revalidateMarketing()
  return { ok: true, message: input.skip ? "Skipped." : "Restored." }
}

export async function saveCalendarItem(input: {
  id?: string | null
  purpose: string
  sendOn: string
  beatKind?: string
  raceId?: string | null
  audienceId?: string | null
}): Promise<{ ok: boolean; message: string }> {
  const gate = await requireMarketing()
  if (!gate.ok) return gate
  const purpose = input.purpose.trim()
  if (!purpose || !input.sendOn) return { ok: false, message: "Add a date and what this send is for." }
  if (input.id) {
    const { error } = await gate.admin
      .from("marketing_calendar_items")
      .update({
        purpose,
        send_on: input.sendOn,
        audience_id: input.audienceId ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", input.id)
    if (error) return { ok: false, message: error.message }
  } else {
    const { error } = await gate.admin.from("marketing_calendar_items").insert({
      beat_kind: input.beatKind || "custom",
      race_id: input.raceId ?? null,
      send_on: input.sendOn,
      purpose,
      audience_id: input.audienceId ?? null,
      status: "suggested",
      created_by: gate.profile.id,
    })
    if (error) return { ok: false, message: error.message }
  }
  revalidateMarketing()
  return { ok: true, message: "Calendar updated." }
}

async function ensureBeatAudience(input: {
  admin: NonNullable<ReturnType<typeof createAdminClient>>
  beatKind: string
  raceId: string | null
  profileId: string
}): Promise<string | null> {
  if (input.beatKind !== "season_open" || !input.raceId) return null
  const series = raceSeriesKey(input.raceId)
  if (!series) return null
  const slug = `season-open-${series}`
  const { data: existing } = await input.admin.from("marketing_audiences").select("id").eq("slug", slug).maybeSingle()
  if (existing?.id) return String(existing.id)
  const filter: MarketingAudienceFilter = {
    ...DEFAULT_AUDIENCE_FILTER,
    seriesKeys: [series],
    relationship: "attended_or_booked",
  }
  const { data, error } = await input.admin
    .from("marketing_audiences")
    .insert({
      slug,
      name: `Season open — ${series.replace(/-/g, " ")} bookers`,
      description: "Prior bookers / attendees for the season opener. Widen in Audiences if you want enquiries too.",
      filter,
      frozen: false,
      created_by: input.profileId,
    })
    .select("id")
    .single()
  if (error || !data) return null
  return String(data.id)
}

export async function createNewsletterFromBeat(input: {
  beatKind: string
  raceId: string | null
  purpose: string
  sendOn: string
  savedId?: string | null
  audienceId?: string | null
}): Promise<{ ok: boolean; message: string; id?: string }> {
  const gate = await requireMarketing()
  if (!gate.ok) return gate
  const audienceId =
    input.audienceId ??
    (await ensureBeatAudience({
      admin: gate.admin,
      beatKind: input.beatKind,
      raceId: input.raceId,
      profileId: gate.profile.id,
    }))
  let calendarId = input.savedId ?? null
  if (!calendarId) {
    const { data, error } = await gate.admin
      .from("marketing_calendar_items")
      .insert({
        beat_kind: input.beatKind,
        race_id: input.raceId,
        series_key: input.raceId ? raceSeriesKey(input.raceId) : null,
        send_on: input.sendOn,
        purpose: input.purpose,
        audience_id: audienceId,
        status: "draft",
        created_by: gate.profile.id,
      })
      .select("id")
      .single()
    if (error || !data) return { ok: false, message: error?.message || "Could not create the calendar item." }
    calendarId = String(data.id)
  }
  return saveMarketingNewsletter({
    name: input.purpose.slice(0, 80),
    subject: "",
    previewText: "",
    audienceId,
    body: emptyNewsletterBody(),
    calendarItemId: calendarId,
  })
}
