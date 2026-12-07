import { isBookedDealStage } from "@/lib/crm/marketing-audience"

export const MARKETING_ATTRIBUTION_WINDOW_DAYS = 30

export type AttributionKind = "enquiry" | "booking"
export type AttributionStrength = "click" | "open" | "send"

export type AttributionRecipient = {
  id: string
  newsletterId: string
  contactId: string | null
  accountId: string | null
  sentAt: string
  firstClickedAt: string | null
  openedAt: string | null
}

export type AttributionDeal = {
  id: string
  accountId: string | null
  contactId: string | null
  createdAt: string
  stage: string
  totalAmount?: number | null
}

export type ExistingAttribution = {
  dealId: string
  newsletterId: string
  recipientId: string
  kind: AttributionKind
}

function timeMs(value: string): number {
  return Date.parse(value)
}

export function attributionStrength(row: AttributionRecipient): AttributionStrength {
  if (row.firstClickedAt) return "click"
  if (row.openedAt) return "open"
  return "send"
}

export function pickAttributionRecipient(
  deal: AttributionDeal,
  recipients: AttributionRecipient[],
  now = new Date(),
): { recipient: AttributionRecipient; strength: AttributionStrength } | null {
  const windowStart = now.getTime() - MARKETING_ATTRIBUTION_WINDOW_DAYS * 86_400_000
  const created = timeMs(deal.createdAt)
  const candidates = recipients.filter((row) => {
    const sent = timeMs(row.sentAt)
    if (!Number.isFinite(sent) || sent < windowStart) return false
    if (Number.isFinite(created) && created < sent) return false
    const contactMatch = deal.contactId && row.contactId === deal.contactId
    const accountMatch = deal.accountId && row.accountId === deal.accountId
    return Boolean(contactMatch || accountMatch)
  })
  if (candidates.length === 0) return null
  const ranked = [...candidates].sort((a, b) => {
    const rank = { click: 0, open: 1, send: 2 }
    const diff = rank[attributionStrength(a)] - rank[attributionStrength(b)]
    if (diff !== 0) return diff
    const aTime = timeMs(a.firstClickedAt || a.openedAt || a.sentAt)
    const bTime = timeMs(b.firstClickedAt || b.openedAt || b.sentAt)
    return bTime - aTime
  })
  const recipient = ranked[0]
  if (!recipient) return null
  return { recipient, strength: attributionStrength(recipient) }
}

export function nextAttributionKind(stage: string, existing?: AttributionKind | null): AttributionKind {
  if (isBookedDealStage(stage)) return "booking"
  return existing ?? "enquiry"
}

export function shouldWriteAttribution(input: {
  deal: AttributionDeal
  existing: ExistingAttribution | null
  picked: { recipient: AttributionRecipient; strength: AttributionStrength } | null
}): { action: "insert" | "upgrade" | "skip"; kind: AttributionKind; recipient: AttributionRecipient } | { action: "skip" } {
  if (!input.picked) return { action: "skip" }
  const kind = nextAttributionKind(input.deal.stage, input.existing?.kind)
  if (!input.existing) {
    return { action: "insert", kind, recipient: input.picked.recipient }
  }
  if (input.existing.kind === "enquiry" && kind === "booking") {
    return { action: "upgrade", kind, recipient: input.picked.recipient }
  }
  return { action: "skip" }
}
