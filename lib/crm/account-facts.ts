import { DEAL_SOLD_STAGES } from "@/lib/crm/deal-types"
import { convertInvoiceAmountToUsd } from "@/lib/crm/deal-invoice-currency"
import { isMissingRpcError } from "@/lib/supabase/missing-rpc"

/**
 * One rule set for "who booked, attended, enquired or is interested".
 * The Accounts page, Marketing Audiences and the Client/Lead sync all read these facts.
 */

export const BOOKING_FORM_STAGES = new Set([
  "awaiting_booking_form_send",
  "booking_form_sent",
  "awaiting_client_signature",
  "awaiting_zk_signature",
  "form_expired",
])

export const LIVE_ENQUIRY_STAGES = new Set([
  "contacted",
  "responded",
  "sourcing_required",
  "sourcing_complete",
  "price_sent",
  "follow_up",
])

export function isBookedDealStage(stage: string | null | undefined): boolean {
  return (DEAL_SOLD_STAGES as readonly string[]).includes(stage ?? "")
}

export function isBookingFormDealStage(stage: string | null | undefined): boolean {
  return BOOKING_FORM_STAGES.has(stage ?? "")
}

export function isLiveSalesEnquiry(input: {
  stage: string | null | undefined
  enquiryStage: string | null | undefined
}): boolean {
  if (isBookingFormDealStage(input.stage)) return true
  return LIVE_ENQUIRY_STAGES.has(input.enquiryStage ?? "")
}

export function isNotInterestedDeal(input: {
  stage: string | null | undefined
  enquiryStage: string | null | undefined
}): boolean {
  if (isBookedDealStage(input.stage)) return false
  if (input.enquiryStage === "not_interested") return true
  return input.stage === "closed_lost" || input.stage === "cancelled"
}

export function isBookedOrderStatus(status: string | null | undefined): boolean {
  return (status ?? "") !== "cancelled"
}

export type FactsAccountRow = { id: string; portal_profile_id: string | null }

export type FactsDealRow = {
  id: string
  account_id: string | null
  reference: string | null
  race_id: string | null
  stage: string
  enquiry_stage: string | null
  total_amount: number | null
  currency: string | null
  order_id: string | null
  updated_at: string | null
}

export type FactsDealLineRow = { deal_id: string; race_id: string | null }

export type FactsOrderRow = {
  id: string
  reference: string | null
  crm_account_id: string | null
  agent_profile_id: string | null
  deal_id: string | null
  status: string | null
  total_amount: number | null
  currency: string | null
  race_id: string | null
  created_at: string | null
}

export type FactsTicketRow = {
  deal_id: string | null
  order_id: string | null
  race_id: string | null
  status: string | null
  arrived_at: string | null
}

export type FactsInterestRow = { account_id: string; race_id: string }

export type AccountFactsInput = {
  accounts: FactsAccountRow[]
  deals: FactsDealRow[]
  dealLines: FactsDealLineRow[]
  orders: FactsOrderRow[]
  tickets: FactsTicketRow[]
  interests: FactsInterestRow[]
}

export type AccountEventFact = {
  raceId: string
  booked: boolean
  attended: boolean
  /** Booking form out, not signed yet. */
  bookingForm: boolean
  /** Any enquiry or deal for the event that did not end in a booking. */
  enquired: boolean
  /** Enquiry still being worked by sales (in conversation or booking form out). */
  openEnquiry: boolean
  /** Every non-booked enquiry for the event ended lost, cancelled or not interested. */
  lostOnly: boolean
  /** Every non-booked enquiry for the event was marked "not interested" by sales. */
  notInterestedOnly: boolean
  /** Staff marked the account as interested. */
  interested: boolean
  /** Deal or order references that prove a booking. */
  bookingRefs: string[]
}

export type AccountFacts = {
  accountId: string
  events: Map<string, AccountEventFact>
  dealCount: number
  spendUsd: number
  hasLiveBooking: boolean
  lastDealActivityAt: string | null
}

export type EventRelationship = "booked" | "attended" | "enquired" | "interested" | "any"

export const EVENT_RELATIONSHIP_LABELS: Record<EventRelationship, string> = {
  any: "Any link",
  booked: "Booked",
  attended: "Attended",
  enquired: "Enquired, did not book",
  interested: "Marked interested",
}

export function eventFactMatches(fact: AccountEventFact | undefined, relationship: EventRelationship): boolean {
  if (!fact) return false
  switch (relationship) {
    case "booked":
      return fact.booked
    case "attended":
      return fact.attended
    case "enquired":
      return fact.enquired && !fact.booked && !fact.attended
    case "interested":
      return fact.interested
    case "any":
      return fact.booked || fact.attended || fact.enquired || fact.interested
  }
}

/** Strongest relationship first; used for chip colour. */
export function primaryEventRelationship(fact: AccountEventFact): Exclude<EventRelationship, "any"> {
  if (fact.attended) return "attended"
  if (fact.booked) return "booked"
  if (fact.enquired) return "enquired"
  return "interested"
}

function emptyFact(raceId: string): AccountEventFact {
  return {
    raceId,
    booked: false,
    attended: false,
    bookingForm: false,
    enquired: false,
    openEnquiry: false,
    lostOnly: false,
    notInterestedOnly: false,
    interested: false,
    bookingRefs: [],
  }
}

function emptyAccount(accountId: string): AccountFacts {
  return {
    accountId,
    events: new Map(),
    dealCount: 0,
    spendUsd: 0,
    hasLiveBooking: false,
    lastDealActivityAt: null,
  }
}

function later(a: string | null, b: string | null | undefined): string | null {
  if (!b) return a
  if (!a) return b
  return b > a ? b : a
}

function cleanRace(raceId: string | null | undefined): string {
  return raceId?.trim() ?? ""
}

function toUsd(amount: number | null | undefined, currency: string | null | undefined): number {
  const value = Number(amount ?? 0)
  if (!Number.isFinite(value) || value === 0) return 0
  return convertInvoiceAmountToUsd(value, currency)
}

export function buildAccountFacts(input: AccountFactsInput): Map<string, AccountFacts> {
  const out = new Map<string, AccountFacts>()
  for (const account of input.accounts) out.set(account.id, emptyAccount(account.id))

  const accountByPortalProfile = new Map<string, string>()
  for (const account of input.accounts) {
    if (account.portal_profile_id) accountByPortalProfile.set(account.portal_profile_id, account.id)
  }

  const ensure = (accountId: string) => {
    let facts = out.get(accountId)
    if (!facts) {
      facts = emptyAccount(accountId)
      out.set(accountId, facts)
    }
    return facts
  }
  const eventFor = (accountId: string, raceId: string) => {
    const facts = ensure(accountId)
    let fact = facts.events.get(raceId)
    if (!fact) {
      fact = emptyFact(raceId)
      facts.events.set(raceId, fact)
    }
    return fact
  }

  const lineRaces = new Map<string, Set<string>>()
  for (const line of input.dealLines) {
    const race = cleanRace(line.race_id)
    if (!race) continue
    const set = lineRaces.get(line.deal_id) ?? new Set<string>()
    set.add(race)
    lineRaces.set(line.deal_id, set)
  }

  const dealById = new Map<string, FactsDealRow>()
  const dealRaces = new Map<string, string[]>()
  const orderIdsCoveredByDeal = new Set<string>()
  for (const deal of input.deals) {
    dealById.set(deal.id, deal)
    const races = new Set<string>(lineRaces.get(deal.id) ?? [])
    const own = cleanRace(deal.race_id)
    if (own) races.add(own)
    dealRaces.set(deal.id, [...races])
    if (deal.order_id && deal.account_id) orderIdsCoveredByDeal.add(deal.order_id)
  }

  // Enquiry outcome per account+race: did any non-booked enquiry stay open or end other than lost?
  const nonLostEnquiry = new Set<string>()
  const stillInterestedEnquiry = new Set<string>()

  for (const deal of input.deals) {
    if (!deal.account_id) continue
    const facts = ensure(deal.account_id)
    facts.dealCount += 1
    facts.lastDealActivityAt = later(facts.lastDealActivityAt, deal.updated_at)
    const booked = isBookedDealStage(deal.stage)
    if (booked) {
      facts.hasLiveBooking = true
      facts.spendUsd += toUsd(deal.total_amount, deal.currency)
    }
    const races = dealRaces.get(deal.id) ?? []
    for (const race of races) {
      const fact = eventFor(deal.account_id, race)
      if (booked) {
        fact.booked = true
        fact.bookingRefs.push(deal.reference?.trim() || "deal")
        continue
      }
      fact.enquired = true
      const key = `${deal.account_id}|${race}`
      if (isBookingFormDealStage(deal.stage)) fact.bookingForm = true
      if (isLiveSalesEnquiry({ stage: deal.stage, enquiryStage: deal.enquiry_stage })) fact.openEnquiry = true
      if (!isNotInterestedDeal({ stage: deal.stage, enquiryStage: deal.enquiry_stage })) nonLostEnquiry.add(key)
      if (deal.enquiry_stage !== "not_interested") stillInterestedEnquiry.add(key)
    }
  }

  const orderAccount = new Map<string, string>()
  const orderRace = new Map<string, string>()
  for (const order of input.orders) {
    const linkedDeal = order.deal_id ? dealById.get(order.deal_id) : undefined
    const accountId =
      order.crm_account_id ||
      linkedDeal?.account_id ||
      (order.agent_profile_id ? accountByPortalProfile.get(order.agent_profile_id) : undefined) ||
      null
    const race = cleanRace(order.race_id)
    if (race) orderRace.set(order.id, race)
    if (!accountId) continue
    orderAccount.set(order.id, accountId)
    // A deal already covers this order: count it once, through the deal.
    if (linkedDeal?.account_id || orderIdsCoveredByDeal.has(order.id)) continue
    const facts = ensure(accountId)
    facts.dealCount += 1
    facts.lastDealActivityAt = later(facts.lastDealActivityAt, order.created_at)
    if (!isBookedOrderStatus(order.status)) continue
    facts.hasLiveBooking = true
    facts.spendUsd += toUsd(order.total_amount, order.currency)
    if (race) {
      const fact = eventFor(accountId, race)
      fact.booked = true
      fact.bookingRefs.push(order.reference?.trim() || "order")
    }
  }

  for (const ticket of input.tickets) {
    if (!(ticket.status === "arrived" || Boolean(ticket.arrived_at))) continue
    const deal = ticket.deal_id ? dealById.get(ticket.deal_id) : undefined
    const accountId = deal?.account_id || (ticket.order_id ? orderAccount.get(ticket.order_id) : undefined)
    if (!accountId) continue
    const race =
      cleanRace(ticket.race_id) ||
      cleanRace(deal?.race_id) ||
      (ticket.order_id ? orderRace.get(ticket.order_id) ?? "" : "")
    if (!race) continue
    eventFor(accountId, race).attended = true
  }

  for (const interest of input.interests) {
    const race = cleanRace(interest.race_id)
    if (!interest.account_id || !race) continue
    eventFor(interest.account_id, race).interested = true
  }

  for (const facts of out.values()) {
    for (const fact of facts.events.values()) {
      if (fact.enquired && !fact.booked) {
        const key = `${facts.accountId}|${fact.raceId}`
        fact.lostOnly = !nonLostEnquiry.has(key)
        fact.notInterestedOnly = !stillInterestedEnquiry.has(key)
      }
      fact.bookingRefs = [...new Set(fact.bookingRefs)]
    }
  }

  return out
}

type QueryClient = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (table: string) => any
  rpc?: (
    fn: string,
    args?: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>
}

function one<T>(value: T | T[] | null | undefined): T | null {
  if (value == null) return null
  return Array.isArray(value) ? (value[0] ?? null) : value
}

export class AccountFactsLoadError extends Error {
  constructor(table: string, message: string) {
    super(`Could not load ${table}: ${message}`)
    this.name = "AccountFactsLoadError"
  }
}

type FactsPayload = {
  deals?: FactsDealRow[]
  dealLines?: FactsDealLineRow[]
  orders?: FactsOrderRow[]
  tickets?: FactsTicketRow[]
  interests?: FactsInterestRow[]
}

async function loadAccountFactsPayload(client: QueryClient): Promise<Omit<AccountFactsInput, "accounts"> | null> {
  if (typeof client.rpc !== "function") return null
  const { data, error } = await client.rpc("crm_account_facts_payload")
  if (isMissingRpcError(error)) return null
  if (error) throw new AccountFactsLoadError("account facts", error.message)
  if (data == null || typeof data !== "object" || Array.isArray(data)) {
    return { deals: [], dealLines: [], orders: [], tickets: [], interests: [] }
  }
  const payload = data as FactsPayload
  return {
    deals: Array.isArray(payload.deals) ? payload.deals : [],
    dealLines: Array.isArray(payload.dealLines) ? payload.dealLines : [],
    orders: Array.isArray(payload.orders) ? payload.orders : [],
    tickets: Array.isArray(payload.tickets) ? payload.tickets : [],
    interests: Array.isArray(payload.interests) ? payload.interests : [],
  }
}

/** Loads every row the facts need. Throws instead of returning partial data. */
export async function loadAccountFactsInput(
  client: QueryClient,
  accounts: FactsAccountRow[],
  fetchAll: <T>(
    page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null }>,
  ) => Promise<{ data: T[]; error: { message: string; code?: string } | null }>,
): Promise<AccountFactsInput> {
  const fromRpc = await loadAccountFactsPayload(client)
  if (fromRpc) return { accounts, ...fromRpc }

  const [dealsRes, linesRes, ordersRes, ticketsRes, interestsRes] = await Promise.all([
    fetchAll<FactsDealRow>((from, to) =>
      client
        .from("deals")
        .select("id, account_id, reference, race_id, stage, enquiry_stage, total_amount, currency, order_id, updated_at")
        .order("id")
        .range(from, to),
    ),
    fetchAll<{ deal_id: string; packages: { race_id: string | null } | { race_id: string | null }[] | null }>(
      (from, to) => client.from("deal_line_items").select("deal_id, packages ( race_id )").order("id").range(from, to),
    ),
    fetchAll<
      Omit<FactsOrderRow, "race_id"> & {
        packages: { race_id: string | null } | { race_id: string | null }[] | null
      }
    >((from, to) =>
      client
        .from("orders")
        .select(
          "id, reference, crm_account_id, agent_profile_id, deal_id, status, total_amount, currency, created_at, packages ( race_id )",
        )
        .order("id")
        .range(from, to),
    ),
    fetchAll<FactsTicketRow>((from, to) =>
      client
        .from("tickets")
        .select("deal_id, order_id, race_id, status, arrived_at")
        .or("status.eq.arrived,arrived_at.not.is.null")
        .order("id")
        .range(from, to),
    ),
    fetchAll<FactsInterestRow>((from, to) =>
      client
        .from("crm_account_event_interests")
        .select("account_id, race_id")
        .order("account_id")
        .order("race_id")
        .range(from, to),
    ),
  ])
  if (dealsRes.error) throw new AccountFactsLoadError("deals", dealsRes.error.message)
  if (linesRes.error) throw new AccountFactsLoadError("deal lines", linesRes.error.message)
  if (ordersRes.error) throw new AccountFactsLoadError("orders", ordersRes.error.message)
  if (ticketsRes.error) throw new AccountFactsLoadError("check-ins", ticketsRes.error.message)
  if (interestsRes.error) throw new AccountFactsLoadError("event interests", interestsRes.error.message)

  return {
    accounts,
    deals: dealsRes.data,
    dealLines: linesRes.data.map((line) => ({ deal_id: line.deal_id, race_id: one(line.packages)?.race_id ?? null })),
    orders: ordersRes.data.map(({ packages, ...order }) => ({ ...order, race_id: one(packages)?.race_id ?? null })),
    tickets: ticketsRes.data,
    interests: interestsRes.data,
  }
}
