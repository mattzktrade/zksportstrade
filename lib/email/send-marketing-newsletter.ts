import { Resend } from "resend"
import {
  getMarketingOutreachFromAddress,
  getResendApiKey,
  stripSurroundingQuotes,
} from "@/lib/email/config"
import { MARKETING_LEAD_NOTIFY_EMAILS } from "@/lib/integrations/marketing-leads/notify"

export type NewsletterSendResult =
  | { ok: true; id: string | null }
  | { ok: false; skipped?: string; error?: string; retryable?: boolean }

/** Resend errors that mean "try again later", not "this address is bad". */
export function isRetryableResendError(error: { name?: string | null; message?: string | null }): boolean {
  const name = String(error.name ?? "")
  if (name === "rate_limit_exceeded" || name === "concurrent_idempotent_requests") return true
  if (name === "application_error" || name === "internal_server_error") return true
  return /too many requests|rate limit|quota|try again/i.test(String(error.message ?? ""))
}

export async function sendMarketingNewsletterEmail(input: {
  to: string
  subject: string
  html: string
  text: string
  unsubscribeUrl: string
  idempotencyKey?: string
}): Promise<NewsletterSendResult> {
  const apiKey = getResendApiKey()
  const from = getMarketingOutreachFromAddress()
  const to = input.to.trim()
  if (!apiKey || !from) return { ok: false, skipped: "email_not_configured" }
  if (!to || !to.includes("@")) return { ok: false, skipped: "no_email" }
  const replyTo = stripSurroundingQuotes(process.env.MARKETING_OUTREACH_REPLY_TO?.trim() ?? "") || "sales@zk-sports.com"
  const resend = new Resend(apiKey)
  try {
    const { data, error } = await resend.emails.send(
      {
        from,
        to: [to],
        replyTo,
        subject: input.subject.trim() || "ZK Sports",
        html: input.html,
        text: input.text,
        headers: {
          "List-Unsubscribe": `<${input.unsubscribeUrl}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      },
      input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : undefined,
    )
    if (error) return { ok: false, error: error.message, retryable: isRetryableResendError(error) }
    return { ok: true, id: data?.id ?? null }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "send_failed",
      retryable: true,
    }
  }
}

export async function sendNewsletterSalesAlert(input: {
  subject: string
  audienceName: string
  count: number
}): Promise<void> {
  const apiKey = getResendApiKey()
  const from = getMarketingOutreachFromAddress()
  if (!apiKey || !from) return
  const resend = new Resend(apiKey)
  const { error } = await resend.emails.send({
    from,
    to: [...MARKETING_LEAD_NOTIFY_EMAILS],
    subject: `Newsletter sent: ${input.subject}`,
    text: [
      `A marketing newsletter just finished sending.`,
      `Subject: ${input.subject}`,
      `Audience: ${input.audienceName}`,
      `Sent to: ${input.count} people`,
      "",
      "Replies will hit sales@ — log them as enquiries the same day.",
    ].join("\n"),
  })
  if (error) console.error("[newsletter-alert]", error.message)
}
