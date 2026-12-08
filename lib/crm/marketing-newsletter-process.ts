import { createAdminClient } from "@/lib/supabase/admin"
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows"
import { getServerSiteOrigin } from "@/lib/auth/site-origin"
import { applyMergeTags, renderNewsletterHtml, type NewsletterBody } from "@/lib/crm/marketing-newsletter-html"
import { firstNameFrom, sendBlockReason, type MarketingAudienceMember } from "@/lib/crm/marketing-audience"
import { marketingUnsubscribeUrl, normalizeMarketingEmail } from "@/lib/crm/marketing-unsubscribe"
import { resolveAudienceMembers } from "@/lib/crm/marketing-audiences-store"
import {
  sendMarketingNewsletterEmail,
  sendNewsletterSalesAlert,
  type NewsletterSendResult,
} from "@/lib/email/send-marketing-newsletter"

const FREQUENCY_CAP_DAYS = 14
/** Emails per cron tick, shared across every newsletter that is sending. */
export const NEWSLETTER_TICK_BUDGET = 70
/** Resend allows 2 requests per second per team; this is the minimum gap between send starts. */
export const NEWSLETTER_SEND_GAP_MS = 550
/** Stop starting new sends after this long so a tick ends before the next one-minute cron. */
export const NEWSLETTER_TICK_DEADLINE_MS = 40_000
/** A claimed row older than this was left by a run that died; put it back in the queue. */
export const NEWSLETTER_STALE_CLAIM_MS = 15 * 60_000
const STATUS_RECHECK_EVERY = 10

type Admin = NonNullable<ReturnType<typeof createAdminClient>>

export type NewsletterSendOutcome = "sent" | "requeue" | "skipped" | "failed"

export function newsletterSendOutcome(result: NewsletterSendResult): NewsletterSendOutcome {
  if (result.ok) return "sent"
  if (result.skipped === "email_not_configured") return "requeue"
  if (result.skipped) return "skipped"
  if (result.retryable) return "requeue"
  return "failed"
}

/** Split the tick budget evenly so one large newsletter cannot starve the others. */
export function splitTickBudget(budget: number, newsletters: number): number {
  if (newsletters <= 0) return 0
  return Math.max(1, Math.ceil(budget / newsletters))
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function emailsAlreadyContacted(
  admin: Admin,
  input: { sinceIso: string; excludeNewsletterId: string },
): Promise<Set<string>> {
  const sent = await fetchAllRows<{ email: string }>((from, to) =>
    admin
      .from("marketing_newsletter_recipients")
      .select("email")
      .eq("status", "sent")
      .gte("sent_at", input.sinceIso)
      .order("id")
      .range(from, to),
  )
  if (sent.error) throw new Error(`Recent sends could not be loaded: ${sent.error.message}`)
  const pending = await fetchAllRows<{ email: string }>((from, to) =>
    admin
      .from("marketing_newsletter_recipients")
      .select("email")
      .in("status", ["queued", "sending"])
      .neq("newsletter_id", input.excludeNewsletterId)
      .order("id")
      .range(from, to),
  )
  if (pending.error) throw new Error(`Queued sends could not be loaded: ${pending.error.message}`)
  return new Set(
    [...sent.data, ...pending.data].map((row) => normalizeMarketingEmail(row.email)).filter(Boolean),
  )
}

export async function enqueueNewsletterRecipients(input: {
  newsletterId: string
  members: MarketingAudienceMember[]
  ignoreFrequencyCap?: boolean
}): Promise<{ queued: number; skipped: number }> {
  const admin = createAdminClient()
  if (!admin) return { queued: 0, skipped: 0 }
  const since = new Date(Date.now() - FREQUENCY_CAP_DAYS * 86_400_000).toISOString()
  const recent = input.ignoreFrequencyCap
    ? new Set<string>()
    : await emailsAlreadyContacted(admin, { sinceIso: since, excludeNewsletterId: input.newsletterId })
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
    if (!slice.length) continue
    const { error } = await admin.from("marketing_newsletter_recipients").insert(slice)
    if (error) throw new Error(`Recipients could not be queued: ${error.message}`)
  }
  return { queued, skipped }
}

async function requeueStaleClaims(admin: Admin, now: Date): Promise<void> {
  const cutoff = new Date(now.getTime() - NEWSLETTER_STALE_CLAIM_MS).toISOString()
  await admin
    .from("marketing_newsletter_recipients")
    .update({ status: "queued", claimed_at: null })
    .eq("status", "sending")
    .lt("claimed_at", cutoff)
}

async function claimRecipient(admin: Admin, id: string, now: Date): Promise<boolean> {
  const { data } = await admin
    .from("marketing_newsletter_recipients")
    .update({ status: "sending", claimed_at: now.toISOString() })
    .eq("id", id)
    .eq("status", "queued")
    .select("id")
  return Boolean(data && data.length > 0)
}

async function newsletterStillSending(admin: Admin, id: string): Promise<boolean> {
  const { data } = await admin.from("marketing_newsletters").select("status").eq("id", id).maybeSingle()
  return data?.status === "sending"
}

async function countRecipients(admin: Admin, newsletterId: string, statuses: string[]): Promise<number> {
  const { count } = await admin
    .from("marketing_newsletter_recipients")
    .select("id", { count: "exact", head: true })
    .eq("newsletter_id", newsletterId)
    .in("status", statuses)
  return count ?? 0
}

async function finishIfDone(
  admin: Admin,
  newsletter: { id: string; name: string; subject: string | null; audience_id: string | null },
  now: Date,
): Promise<void> {
  if ((await countRecipients(admin, newsletter.id, ["queued", "sending"])) > 0) return
  const { data: finished } = await admin
    .from("marketing_newsletters")
    .update({ status: "sent", sent_at: now.toISOString() })
    .eq("id", newsletter.id)
    .eq("status", "sending")
    .select("id")
  if (!finished?.length) return
  await admin
    .from("marketing_calendar_items")
    .update({ status: "sent", updated_at: now.toISOString() })
    .eq("newsletter_id", newsletter.id)
  const { data: alertClaim } = await admin
    .from("marketing_newsletters")
    .update({ sent_alert_at: now.toISOString() })
    .eq("id", newsletter.id)
    .is("sent_alert_at", null)
    .select("id")
  if (!alertClaim?.length) return
  const sentCount = await countRecipients(admin, newsletter.id, ["sent"])
  const { data: audience } = newsletter.audience_id
    ? await admin.from("marketing_audiences").select("name").eq("id", newsletter.audience_id).maybeSingle()
    : { data: null }
  await sendNewsletterSalesAlert({
    subject: String(newsletter.subject || newsletter.name),
    audienceName: String(audience?.name ?? "—"),
    count: sentCount,
  })
}

export async function processMarketingNewsletters(options?: {
  newsletterId?: string
  budget?: number
  now?: Date
  gapMs?: number
  deadlineMs?: number
}): Promise<{ processed: number; sent: number; skipped: number; failed: number; requeued: number; message?: string }> {
  const admin = createAdminClient()
  const now = options?.now ?? new Date()
  const gapMs = options?.gapMs ?? NEWSLETTER_SEND_GAP_MS
  const deadline = Date.now() + (options?.deadlineMs ?? NEWSLETTER_TICK_DEADLINE_MS)
  const result = { processed: 0, sent: 0, skipped: 0, failed: 0, requeued: 0 }
  if (!admin) return result

  await requeueStaleClaims(admin, now)

  // Older rows scheduled before Start / Stop existed: start them once their time arrives.
  await admin
    .from("marketing_newsletters")
    .update({ status: "sending", sending_at: now.toISOString() })
    .eq("status", "scheduled")
    .lte("scheduled_at", now.toISOString())

  let query = admin
    .from("marketing_newsletters")
    .select("id, name, slug, subject, preview_text, body, audience_id")
    .eq("status", "sending")
    .order("sending_at", { ascending: true, nullsFirst: false })
  if (options?.newsletterId) query = query.eq("id", options.newsletterId)
  const { data: newsletters, error } = await query
  if (error) return { ...result, message: error.message }
  if (!newsletters?.length) return result

  const origin = getServerSiteOrigin()
  const perNewsletter = splitTickBudget(options?.budget ?? NEWSLETTER_TICK_BUDGET, newsletters.length)
  let lastSendStart = 0

  for (const newsletter of newsletters) {
    if (Date.now() >= deadline) break
    const { data: queued } = await admin
      .from("marketing_newsletter_recipients")
      .select("id, email, token, contact_id")
      .eq("newsletter_id", newsletter.id)
      .eq("status", "queued")
      .order("id")
      .limit(perNewsletter)

    if (!queued?.length) {
      await finishIfDone(admin, newsletter, now)
      continue
    }

    const contactIds = queued.map((row) => row.contact_id).filter(Boolean) as string[]
    const { data: contacts } = contactIds.length
      ? await admin.from("crm_contacts").select("id, full_name").in("id", contactIds)
      : { data: [] as Array<{ id: string; full_name: string }> }
    const names = new Map((contacts ?? []).map((row) => [row.id, row.full_name]))
    const body = (newsletter.body ?? { blocks: [] }) as NewsletterBody
    body.previewText = newsletter.preview_text || body.previewText

    let handled = 0
    for (const row of queued) {
      if (Date.now() >= deadline) break
      if (handled > 0 && handled % STATUS_RECHECK_EVERY === 0 && !(await newsletterStillSending(admin, newsletter.id))) {
        break
      }
      handled += 1
      const sinceLast = Date.now() - lastSendStart
      if (lastSendStart > 0 && sinceLast < gapMs) await wait(gapMs - sinceLast)
      if (!(await claimRecipient(admin, String(row.id), new Date()))) continue
      lastSendStart = Date.now()
      result.processed += 1

      const unsub = marketingUnsubscribeUrl(origin, row.email)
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
        idempotencyKey: `newsletter-${row.id}`,
      })

      const outcome = newsletterSendOutcome(sent)
      if (outcome === "sent") {
        result.sent += 1
        await admin
          .from("marketing_newsletter_recipients")
          .update({ status: "sent", sent_at: new Date().toISOString(), resend_id: sent.ok ? sent.id : null })
          .eq("id", row.id)
      } else if (outcome === "requeue") {
        result.requeued += 1
        await admin
          .from("marketing_newsletter_recipients")
          .update({ status: "queued", claimed_at: null })
          .eq("id", row.id)
        const reason = sent.ok ? "" : sent.error || sent.skipped || "retry later"
        return { ...result, message: `Paused this run: ${reason}` }
      } else if (outcome === "skipped") {
        result.skipped += 1
        await admin
          .from("marketing_newsletter_recipients")
          .update({ status: "skipped", skip_reason: sent.ok ? null : sent.skipped })
          .eq("id", row.id)
      } else {
        result.failed += 1
        const message = sent.ok ? "send_failed" : sent.error ?? "send_failed"
        await admin
          .from("marketing_newsletter_recipients")
          .update({ status: "failed", skip_reason: message })
          .eq("id", row.id)
        if (/bounce|invalid|not a valid/i.test(message)) {
          await admin.from("marketing_suppressions").upsert({
            email: normalizeMarketingEmail(row.email),
            reason: "bounce",
            source: "newsletter",
          })
        }
      }
    }
    await finishIfDone(admin, newsletter, new Date())
  }
  return result
}

export async function startNewsletterSending(input: {
  newsletterId: string
  ignoreFrequencyCap?: boolean
}): Promise<{ ok: boolean; message: string; queued?: number }> {
  const admin = createAdminClient()
  if (!admin) return { ok: false, message: "Email is not configured." }
  const { data: newsletter } = await admin
    .from("marketing_newsletters")
    .select("id, name, subject, audience_id, status, ignore_frequency_cap")
    .eq("id", input.newsletterId)
    .maybeSingle()
  if (!newsletter) return { ok: false, message: "Newsletter not found." }
  if (newsletter.status === "sending") return { ok: true, message: "Already sending." }
  if (newsletter.status === "sent") return { ok: false, message: "This newsletter has already been sent." }
  if (newsletter.status === "paused") return resumeNewsletterSending({ newsletterId: newsletter.id })
  if (!newsletter.audience_id) return { ok: false, message: "Choose an audience before sending." }
  if (!String(newsletter.subject ?? "").trim()) return { ok: false, message: "Add a subject line before sending." }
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
  const ignoreFrequencyCap = input.ignoreFrequencyCap ?? Boolean(newsletter.ignore_frequency_cap)
  const queued = await enqueueNewsletterRecipients({
    newsletterId: newsletter.id,
    members,
    ignoreFrequencyCap,
  })
  if (queued.queued === 0) {
    return {
      ok: false,
      message: `No one to send to: ${queued.skipped} skipped (unsubscribed, suppressed, or emailed in the last 14 days).`,
      queued: 0,
    }
  }
  const nowIso = new Date().toISOString()
  await admin
    .from("marketing_newsletters")
    .update({ status: "sending", sending_at: nowIso, ignore_frequency_cap: ignoreFrequencyCap })
    .eq("id", newsletter.id)
  await admin
    .from("marketing_calendar_items")
    .update({ status: "scheduled", updated_at: nowIso })
    .eq("newsletter_id", newsletter.id)
  return {
    ok: true,
    message: `Sending to ${queued.queued} ${queued.queued === 1 ? "person" : "people"}. You can stop at any time.`,
    queued: queued.queued,
  }
}

export async function stopNewsletterSending(input: { newsletterId: string }): Promise<{ ok: boolean; message: string }> {
  const admin = createAdminClient()
  if (!admin) return { ok: false, message: "Email is not configured." }
  const { data } = await admin
    .from("marketing_newsletters")
    .update({ status: "paused" })
    .eq("id", input.newsletterId)
    .in("status", ["sending", "scheduled"])
    .select("id")
  if (!data?.length) return { ok: false, message: "This newsletter is not sending." }
  const left = await countRecipients(admin, input.newsletterId, ["queued", "sending"])
  return { ok: true, message: `Stopped. ${left} not yet emailed — press Resume to carry on.` }
}

export async function resumeNewsletterSending(input: { newsletterId: string }): Promise<{ ok: boolean; message: string }> {
  const admin = createAdminClient()
  if (!admin) return { ok: false, message: "Email is not configured." }
  const { data } = await admin
    .from("marketing_newsletters")
    .update({ status: "sending", sending_at: new Date().toISOString() })
    .eq("id", input.newsletterId)
    .eq("status", "paused")
    .select("id")
  if (!data?.length) return { ok: false, message: "This newsletter is not paused." }
  const left = await countRecipients(admin, input.newsletterId, ["queued", "sending"])
  return { ok: true, message: `Resumed. ${left} left to send.` }
}
