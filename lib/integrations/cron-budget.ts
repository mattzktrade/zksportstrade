import { NEWSLETTER_TICK_DEADLINE_MS } from "@/lib/crm/marketing-newsletter-process"

/** Whole tick should finish before the next one-minute cron starts. */
export const CRON_TICK_BUDGET_MS = 50_000
export const MIN_NEWSLETTER_WINDOW_MS = 5_000

/** Newsletter sends get whatever is left of the tick, capped at their usual window. */
export function newsletterDeadlineMs(elapsedMs: number): number {
  const remaining = CRON_TICK_BUDGET_MS - Math.max(0, elapsedMs)
  return Math.max(MIN_NEWSLETTER_WINDOW_MS, Math.min(NEWSLETTER_TICK_DEADLINE_MS, remaining))
}
