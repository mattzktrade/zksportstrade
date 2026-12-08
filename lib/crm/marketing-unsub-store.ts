import { createAdminClient } from "@/lib/supabase/admin"
import { emailFromUnsubscribeToken, normalizeMarketingEmail } from "@/lib/crm/marketing-unsubscribe"

export async function unsubscribeMarketingEmail(emailOrToken: string): Promise<{ ok: boolean; email: string | null }> {
  const tokenEmail = emailFromUnsubscribeToken(emailOrToken)
  const email = tokenEmail || (emailOrToken.includes("@") ? normalizeMarketingEmail(emailOrToken) : "")
  if (!email) return { ok: false, email: null }
  const admin = createAdminClient()
  if (!admin) return { ok: false, email }
  const now = new Date().toISOString()
  await admin.from("marketing_suppressions").upsert({
    email,
    reason: "unsubscribe",
    source: "link",
  })
  await admin.from("crm_contacts").update({ unsubscribed_at: now, unsubscribed_reason: "unsubscribe" }).ilike("email", email)
  await admin
    .from("marketing_newsletter_recipients")
    .update({ unsubscribed_at: now })
    .eq("email", email)
    .eq("status", "sent")
    .is("unsubscribed_at", null)
  await admin
    .from("marketing_newsletter_recipients")
    .update({ status: "skipped", skip_reason: "suppressed", claimed_at: null })
    .eq("email", email)
    .eq("status", "queued")
  return { ok: true, email }
}
