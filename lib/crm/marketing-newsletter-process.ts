import { createAdminClient } from "@/lib/supabase/admin"
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows"
import { getServerSiteOrigin } from "@/lib/auth/site-origin"
import { applyMergeTags, renderNewsletterHtml, type NewsletterBody } from "@/lib/crm/marketing-newsletter-html"
import { firstNameFrom, sendBlockReason, type MarketingAudienceMember } from "@/lib/crm/marketing-audience"
import { isNewsletterSendWindow } from "@/lib/crm/marketing-calendar"
import { marketingUnsubscribeToken, normalizeMarketingEmail } from "@/lib/crm/marketing-unsubscribe"
import { resolveAudienceMembers } from "@/lib/crm/marketing-audiences-store"
import { sendMarketingNewsletterEmail, sendNewsletterSalesAlert } from "@/lib/email/send-marketing-newsletter"

const FREQUENCY_CAP_DAYS = 14
const BATCH = 15

type Admin = NonNullable<ReturnType<typeof createAdminClient>>

async function recentlyEmailed(admin: Admin, sinceIso: string): Promise<Set<string>> {
  const { data, error } = await fetchAllRows<{ email: string }>((from, to) =>
    admin
      .from("marketing_newsletter_recipients")
      .select("email")
      .eq("status", "sent")
      .gte("sent_at", sinceIso)
      .order("id")
      .range(from, to),
  )
  if (error) throw new Error(`Recent sends could not be loaded: ${error.message}`)
  return new Set(data.map((row) => normalizeMarketingEmail(row.email)).filter(Boolean))
}

export async function enqueueNewsletterRecipients(input: {
  newsletterId: string
  members: MarketingAudienceMember[]
  ignoreFrequencyCap?: boolean
}): Promise<{ queued: number; skipped: number }> {
  const admin = createAdminClient()
  if (!admin) return { queued: 0, skipped: 0 }
  const since = new Date(Date.now() - FREQUENCY_CAP_DAYS * 86_400_000).toISOString()
  const recent = input.ignoreFrequencyCap ? new Set<string>() : await recentlyEmailed(admin, since)
  const { data: existing, error: existingError } = await fetchAllRows<{ email: string }>((from, to) =>
    admin
      .from("marketing_newsletter_recipients")
      .select("email")
      .eq("newsletter_id", input.newsletterId)
      .order("id")
      .range(from, to),
  )
  if (existingError) throw new Error(`Existing recipients could not be loaded: ${existingError.message}`)
  const already = new Set(existing.map((row) => normalizeMarketingEmail(row.email)))
  let queued = 0
  let skipped = 0
  const rows: Array<Record<string, unknown>> = []
  for (const member of input.members) {
    const email = normalizeMarketingEmail(member.email)
    if (!email) {
      skipped += 1
      continue
    }
    if (already.has(email)) continue
    already.add(email)
    const blocked = sendBlockReason(member)
    if (blocked) {
      rows.push({
        newsletter_id: input.newsletterId,
        contact_id: member.contactId,
        account_id: member.accountId,
        email,
        status: "skipped",
        skip_reason: blocked === "In an active outreach sequence" ? "active_sequence" : "suppressed",
      })
      skipped += 1
      continue
    }
    if (recent.has(email)) {
      rows.push({
        newsletter_id: input.newsletterId,
        contact_id: member.contactId,
        account_id: member.accountId,
        email,
        status: "skipped",
        skip_reason: "frequency_cap",
      })
      skipped += 1
      continue
    }
    rows.push({
      newsletter_id: input.newsletterId,
      contact_id: member.contactId,
      account_id: member.accountId,
      email,
      status: "queued",
    })
    queued += 1
  }
  for (let i = 0; i < rows.length; i += 200) {
    const slice = rows.slice(i, i + 200)
    if (slice.length) await admin.from("marketing_newsletter_recipients").insert(slice)
  }
  return { queued, skipped }
}

export async function processMarketingNewsletters(options?: {
  newsletterId?: string
  limit?: number
  now?: Date
  ignoreWindow?: boolean
}): Promise<{ processed: number; sent: number; skipped: number; failed: number; message?: string }> {
  const admin = createAdminClient()
  const now = options?.now ?? new Date()
  const result = { processed: 0, sent: 0, skipped: 0, failed: 0 }
  if (!admin) return result
  if (!options?.ignoreWindow && !options?.newsletterId && !isNewsletterSendWindow(now)) {
    return result
  }

  let query = admin
    .from("marketing_newsletters")
    .select("id, name, slug, status, subject, preview_text, body, audience_id, ignore_frequency_cap, scheduled_at")
    .in("status", ["sending", "scheduled"])
    .order("updated_at")
  if (options?.newsletterId) query = query.eq("id", options.newsletterId)
  const { data: newsletters } = await query
  const origin = getServerSiteOrigin()

  for (const newsletter of newsletters ?? []) {
    if (newsletter.status === "scheduled") {
      const scheduled = newsletter.scheduled_at ? Date.parse(String(newsletter.scheduled_at)) : 0
      if (scheduled > now.getTime()) continue
      if (!options?.ignoreWindow && !isNewsletterSendWindow(now)) continue
      await admin
        .from("marketing_newsletters")
        .update({ status: "sending", sending_at: now.toISOString() })
        .eq("id", newsletter.id)
        .eq("status", "scheduled")
    }

    const { data: queued } = await admin
      .from("marketing_newsletter_recipients")
      .select("id, email, token, contact_id, account_id")
      .eq("newsletter_id", newsletter.id)
      .eq("status", "queued")
      .limit(options?.limit ?? BATCH)
    if (!queued || queued.length === 0) {
      const { count } = await admin
        .from("marketing_newsletter_recipients")
        .select("id", { count: "exact", head: true })
        .eq("newsletter_id", newsletter.id)
        .eq("status", "queued")
      if (!count) {
        await admin
          .from("marketing_newsletters")
          .update({ status: "sent", sent_at: now.toISOString() })
          .eq("id", newsletter.id)
          .eq("status", "sending")
        await admin
          .from("marketing_calendar_items")
          .update({ status: "sent", updated_at: now.toISOString() })
          .eq("newsletter_id", newsletter.id)
      }
      continue
    }

    const contactIds = queued.map((row) => row.contact_id).filter(Boolean) as string[]
    const { data: contacts } = contactIds.length
      ? await admin.from("crm_contacts").select("id, full_name, email").in("id", contactIds)
      : { data: [] as Array<{ id: string; full_name: string; email: string | null }> }

    const names = new Map((contacts ?? []).map((row) => [row.id, row.full_name]))
    const body = (newsletter.body ?? { blocks: [] }) as NewsletterBody
    body.previewText = newsletter.preview_text || body.previewText

    for (const row of queued) {
      result.processed += 1
      const unsub = `${origin}/api/marketing/unsubscribe?t=${encodeURIComponent(marketingUnsubscribeToken(row.email))}`
      const merge = { firstName: firstNameFrom(names.get(String(row.contact_id ?? "")) ?? "") }
      const rendered = renderNewsletterHtml({
        body,
        merge,
        origin,
        token: String(row.token),
        campaign: String(newsletter.slug || newsletter.id).slice(0, 40),
        unsubscribeUrl: unsub,
      })
      const sent = await sendMarketingNewsletterEmail({
        to: row.email,
        subject: applyMergeTags(String(newsletter.subject || newsletter.name), merge),
        html: rendered.html,
        text: rendered.text,
        unsubscribeUrl: unsub,
      })
      if (sent.ok) {
        result.sent += 1
        await admin
          .from("marketing_newsletter_recipients")
          .update({ status: "sent", sent_at: now.toISOString(), resend_id: sent.id })
          .eq("id", row.id)
      } else if (sent.skipped) {
        result.skipped += 1
        await admin
          .from("marketing_newsletter_recipients")
          .update({ status: "skipped", skip_reason: sent.skipped })
          .eq("id", row.id)
      } else {
        result.failed += 1
        await admin
          .from("marketing_newsletter_recipients")
          .update({ status: "failed", skip_reason: sent.error ?? "send_failed" })
          .eq("id", row.id)
        const hard = /bounce|invalid|not a valid/i.test(sent.error ?? "")
        if (hard) {
          await admin.from("marketing_suppressions").upsert({
            email: normalizeMarketingEmail(row.email),
            reason: "bounce",
            source: "newsletter",
          })
        }
      }
    }
  }
  return result
}

export async function startNewsletterSend(input: {
  newsletterId: string
  sendNow: boolean
  scheduledAt?: string | null
  ignoreFrequencyCap?: boolean
}): Promise<{ ok: boolean; message: string; queued?: number }> {
  const admin = createAdminClient()
  if (!admin) return { ok: false, message: "Email is not configured." }
  const { data: newsletter } = await admin
    .from("marketing_newsletters")
    .select("id, name, subject, audience_id, ignore_frequency_cap, status")
    .eq("id", input.newsletterId)
    .maybeSingle()
  if (!newsletter) return { ok: false, message: "Newsletter not found." }
  if (!newsletter.audience_id) return { ok: false, message: "Choose an audience before sending." }
  const { data: audience } = await admin
    .from("marketing_audiences")
    .select("id, name, filter, frozen")
    .eq("id", newsletter.audience_id)
    .maybeSingle()
  if (!audience) return { ok: false, message: "Audience not found." }
  const members = await resolveAudienceMembers(audience.filter ?? {}, {
    audienceId: audience.id,
    frozen: Boolean(audience.frozen),
  })
  const queued = await enqueueNewsletterRecipients({
    newsletterId: newsletter.id,
    members,
    ignoreFrequencyCap: input.ignoreFrequencyCap ?? Boolean(newsletter.ignore_frequency_cap),
  })
  if (input.sendNow) {
    await admin
      .from("marketing_newsletters")
      .update({ status: "sending", sending_at: new Date().toISOString(), ignore_frequency_cap: Boolean(input.ignoreFrequencyCap) })
      .eq("id", newsletter.id)
    const processed = await processMarketingNewsletters({
      newsletterId: newsletter.id,
      limit: 40,
      ignoreWindow: true,
    })
    await sendNewsletterSalesAlert({
      subject: String(newsletter.subject || newsletter.name),
      audienceName: String(audience.name),
      count: queued.queued,
    })
    return {
      ok: true,
      message: `Queued ${queued.queued}. Sent ${processed.sent} in this batch.`,
      queued: queued.queued,
    }
  }
  await admin
    .from("marketing_newsletters")
    .update({
      status: "scheduled",
      scheduled_at: input.scheduledAt || new Date().toISOString(),
      ignore_frequency_cap: Boolean(input.ignoreFrequencyCap),
    })
    .eq("id", newsletter.id)
  await admin
    .from("marketing_calendar_items")
    .update({ status: "scheduled", updated_at: new Date().toISOString() })
    .eq("newsletter_id", newsletter.id)
  return { ok: true, message: `Scheduled for ${queued.queued} people.`, queued: queued.queued }
}
