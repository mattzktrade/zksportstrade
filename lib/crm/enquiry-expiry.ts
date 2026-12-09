import {
  enquiryCrmStageFromDeal,
  isEnquiryPipelineStage,
  type EnquiryCrmStage,
} from "@/lib/crm/deal-pipeline"

export type EnquiryExpiryEvent = {
  eventDate: string | null | undefined
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/** Today's calendar date in Europe/London (YYYY-MM-DD), same cutoff as new bookings. */
export function enquiryExpiryToday(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now)
  const day = parts.find((part) => part.type === "day")?.value ?? "01"
  const month = parts.find((part) => part.type === "month")?.value ?? "01"
  const year = parts.find((part) => part.type === "year")?.value ?? "1970"
  return `${year}-${month}-${day}`
}

export function eventsFromRaceDate(eventDate: string | null | undefined): EnquiryExpiryEvent[] {
  return eventDate ? [{ eventDate }] : []
}

/**
 * An enquiry auto-moves to Expired only when it is still an enquiry and every
 * dated event on it has already taken place. One future event keeps the current stage.
 * Enquiries with no dated event stay where they are. An extra event with no date
 * does not keep a past-event enquiry open.
 * The event has taken place from the calendar day after its date, Europe/London,
 * the same cutoff used to stop new bookings.
 */
export function enquiryShouldAutoExpire(input: {
  stage: string
  enquiryStage?: string | null
  events: EnquiryExpiryEvent[]
  today: string
}): boolean {
  if (!isEnquiryPipelineStage(input.stage)) return false
  const stage = enquiryCrmStageFromDeal({
    stage: input.stage,
    enquiry_stage: input.enquiryStage,
  })
  if (stage === "expired" || stage === "not_interested") return false
  const today = input.today.slice(0, 10)
  const dates = input.events
    .map((event) => (event.eventDate ?? "").slice(0, 10))
    .filter((date) => DATE_RE.test(date))
  if (dates.length === 0) return false
  return dates.every((date) => date < today)
}

export function enquiryDueForExpiry(
  deal: {
    stage: string
    enquiry_stage?: string | null
    enquiryStage?: string | null
    events?: EnquiryExpiryEvent[]
  },
  now?: Date,
): boolean {
  return enquiryShouldAutoExpire({
    stage: deal.stage,
    enquiryStage: deal.enquiry_stage ?? deal.enquiryStage,
    events: deal.events ?? [],
    today: enquiryExpiryToday(now),
  })
}

/** Stage staff see and work from, including auto-Expired once every dated event has passed. */
export function effectiveEnquiryCrmStage(
  deal: {
    stage: string
    enquiry_stage?: string | null
    events?: EnquiryExpiryEvent[]
  },
  today: string,
): EnquiryCrmStage {
  if (
    enquiryShouldAutoExpire({
      stage: deal.stage,
      enquiryStage: deal.enquiry_stage,
      events: deal.events ?? [],
      today,
    })
  ) {
    return "expired"
  }
  return enquiryCrmStageFromDeal(deal)
}
