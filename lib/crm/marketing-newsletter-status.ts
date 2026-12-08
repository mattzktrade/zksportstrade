/** Recipient rows that received the email. Older unsubscribes were stored as 'unsubscribed'. */
export function isDeliveredRecipientStatus(status: string | null | undefined): boolean {
  return status === "sent" || status === "unsubscribed"
}

/** Recipient rows still waiting to go out. */
export function isPendingRecipientStatus(status: string | null | undefined): boolean {
  return status === "queued" || status === "sending"
}

export type NewsletterSendControl = "start" | "stop" | "resume" | "none"

/** Which single button a newsletter shows: Start, Stop, Resume, or nothing once sent. */
export function newsletterSendControl(status: string): NewsletterSendControl {
  if (status === "sending" || status === "scheduled") return "stop"
  if (status === "paused") return "resume"
  if (status === "sent" || status === "cancelled") return "none"
  return "start"
}

export function newsletterStatusLabel(status: string): string {
  switch (status) {
    case "sending":
      return "Sending"
    case "paused":
      return "Paused"
    case "sent":
      return "Sent"
    case "scheduled":
      return "Scheduled"
    case "cancelled":
      return "Cancelled"
    default:
      return "Draft"
  }
}

/** Progress as whole-number percent of the people that will be emailed. */
export function newsletterProgressPercent(delivered: number, pending: number, failed = 0): number {
  const total = delivered + pending + failed
  if (total <= 0) return 0
  return Math.min(100, Math.round(((delivered + failed) / total) * 100))
}
