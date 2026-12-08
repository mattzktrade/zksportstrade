import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  buildAccountFacts,
  loadAccountFactsInput,
  eventFactMatches,
  primaryEventRelationship,
  type AccountFactsInput,
  type FactsDealRow,
  type FactsOrderRow,
} from "../lib/crm/account-facts"
import { AED_PER_USD } from "../lib/crm/deal-invoice-currency"

function deal(overrides: Partial<FactsDealRow> = {}): FactsDealRow {
  return {
    id: "d1",
    account_id: "a1",
    reference: "DL0001",
    race_id: "abu-dhabi-2026",
    stage: "paid_confirmed",
    enquiry_stage: null,
    total_amount: 1000,
    currency: "USD",
    order_id: null,
    updated_at: "2026-11-01T00:00:00Z",
    ...overrides,
  }
}

function order(overrides: Partial<FactsOrderRow> = {}): FactsOrderRow {
  return {
    id: "o1",
    reference: "ZK-2026-AAAA",
    crm_account_id: "a1",
    agent_profile_id: null,
    deal_id: null,
    status: "confirmed",
    total_amount: 500,
    currency: "USD",
    race_id: "abu-dhabi-2026",
    created_at: "2026-11-02T00:00:00Z",
    ...overrides,
  }
}

function input(overrides: Partial<AccountFactsInput> = {}): AccountFactsInput {
  return {
    accounts: [{ id: "a1", portal_profile_id: null }],
    deals: [],
    dealLines: [],
    orders: [],
    tickets: [],
    interests: [],
    ...overrides,
  }
}

describe("account facts", () => {
  it("counts a website checkout (deal plus linked order) once, with spend", () => {
    const facts = buildAccountFacts(
      input({
        deals: [deal({ id: "d1", order_id: "o1", total_amount: 2000 })],
        orders: [order({ id: "o1", deal_id: "d1", total_amount: 2000 })],
      }),
    ).get("a1")!
    assert.equal(facts.dealCount, 1)
    assert.equal(facts.spendUsd, 2000)
    assert.equal(facts.hasLiveBooking, true)
    assert.equal(facts.events.get("abu-dhabi-2026")?.booked, true)
    assert.deepEqual(facts.events.get("abu-dhabi-2026")?.bookingRefs, ["DL0001"])
  })

  it("counts a portal order with no deal through the portal profile", () => {
    const facts = buildAccountFacts(
      input({
        accounts: [{ id: "agent", portal_profile_id: "p1" }],
        orders: [order({ crm_account_id: null, agent_profile_id: "p1" })],
      }),
    ).get("agent")!
    assert.equal(facts.dealCount, 1)
    assert.equal(facts.spendUsd, 500)
    assert.equal(facts.events.get("abu-dhabi-2026")?.booked, true)
  })

  it("prefers the order's CRM account over the portal agent", () => {
    const all = buildAccountFacts(
      input({
        accounts: [
          { id: "buyer", portal_profile_id: null },
          { id: "website-agent", portal_profile_id: "web" },
        ],
        orders: [order({ crm_account_id: "buyer", agent_profile_id: "web" })],
      }),
    )
    assert.equal(all.get("buyer")?.hasLiveBooking, true)
    assert.equal(all.get("website-agent")?.hasLiveBooking, false)
  })

  it("books every line-item race, not just the deal race", () => {
    const facts = buildAccountFacts(
      input({
        deals: [deal({ race_id: "abu-dhabi-2026" })],
        dealLines: [{ deal_id: "d1", race_id: "singapore-2026" }],
      }),
    ).get("a1")!
    assert.equal(facts.events.get("abu-dhabi-2026")?.booked, true)
    assert.equal(facts.events.get("singapore-2026")?.booked, true)
  })

  it("treats a cancelled deal as a lost enquiry, not a booking", () => {
    const facts = buildAccountFacts(input({ deals: [deal({ stage: "cancelled" })] })).get("a1")!
    const fact = facts.events.get("abu-dhabi-2026")!
    assert.equal(fact.booked, false)
    assert.equal(fact.enquired, true)
    assert.equal(fact.lostOnly, true)
    assert.equal(facts.hasLiveBooking, false)
    assert.equal(facts.spendUsd, 0)
  })

  it("follows a deal moved to another account", () => {
    const all = buildAccountFacts(
      input({
        accounts: [
          { id: "a1", portal_profile_id: null },
          { id: "a2", portal_profile_id: null },
        ],
        deals: [deal({ account_id: "a2" })],
      }),
    )
    assert.equal(all.get("a1")?.hasLiveBooking, false)
    assert.equal(all.get("a2")?.hasLiveBooking, true)
  })

  it("keeps a booked client booked when they also have an open enquiry", () => {
    const facts = buildAccountFacts(
      input({
        deals: [
          deal({ id: "d1" }),
          deal({ id: "d2", reference: "DL0002", stage: "draft", enquiry_stage: "price_sent", total_amount: 0 }),
        ],
      }),
    ).get("a1")!
    const fact = facts.events.get("abu-dhabi-2026")!
    assert.equal(fact.booked, true)
    assert.equal(fact.openEnquiry, true)
    assert.equal(eventFactMatches(fact, "booked"), true)
    assert.equal(eventFactMatches(fact, "enquired"), false)
  })

  it("marks attendance from check-ins on deals and on orders", () => {
    const all = buildAccountFacts(
      input({
        accounts: [
          { id: "a1", portal_profile_id: null },
          { id: "a2", portal_profile_id: null },
        ],
        deals: [deal({ id: "d1" })],
        orders: [order({ id: "o2", crm_account_id: "a2" })],
        tickets: [
          { deal_id: "d1", order_id: null, race_id: null, status: "arrived", arrived_at: null },
          { deal_id: null, order_id: "o2", race_id: null, status: "issued", arrived_at: "2026-12-06T10:00:00Z" },
        ],
      }),
    )
    assert.equal(all.get("a1")?.events.get("abu-dhabi-2026")?.attended, true)
    assert.equal(all.get("a2")?.events.get("abu-dhabi-2026")?.attended, true)
    assert.equal(primaryEventRelationship(all.get("a1")!.events.get("abu-dhabi-2026")!), "attended")
  })

  it("converts mixed currencies to USD", () => {
    const facts = buildAccountFacts(
      input({
        deals: [deal({ total_amount: 1000, currency: "USD" })],
        orders: [order({ total_amount: AED_PER_USD * 100, currency: "AED" })],
      }),
    ).get("a1")!
    assert.equal(Math.round(facts.spendUsd), 1100)
  })

  it("does not count a cancelled order as a booking", () => {
    const facts = buildAccountFacts(input({ orders: [order({ status: "cancelled" })] })).get("a1")!
    assert.equal(facts.hasLiveBooking, false)
    assert.equal(facts.events.get("abu-dhabi-2026")?.booked ?? false, false)
    assert.equal(facts.dealCount, 1)
  })

  it("prefers crm_account_facts_payload when the RPC returns a payload", async () => {
    const payload = {
      deals: [deal()],
      dealLines: [{ deal_id: "d1", race_id: "abu-dhabi-2026" }],
      orders: [],
      tickets: [],
      interests: [],
    }
    const loaded = await loadAccountFactsInput(
      {
        from: () => {
          throw new Error("paged load should not run")
        },
        rpc: async () => ({ data: payload, error: null }),
      },
      [{ id: "a1", portal_profile_id: null }],
      async () => {
        throw new Error("paged load should not run")
      },
    )
    assert.equal(loaded.deals.length, 1)
    assert.equal(loaded.deals[0]?.id, "d1")
    assert.equal(loaded.dealLines[0]?.race_id, "abu-dhabi-2026")
  })

  it("pages the five tables when the facts RPC is missing", async () => {
    const chain = () => {
      const api: {
        select: () => typeof api
        order: () => typeof api
        or: () => typeof api
        range: () => Promise<{ data: []; error: null }>
      } = {
        select: () => api,
        order: () => api,
        or: () => api,
        range: async () => ({ data: [], error: null }),
      }
      return api
    }
    const loaded = await loadAccountFactsInput(
      {
        from: () => chain(),
        rpc: async () => ({ data: null, error: { message: "function not found" } }),
      },
      [{ id: "a1", portal_profile_id: null }],
      async (page) => {
        const result = await page(0, 999)
        return { data: result.data ?? [], error: result.error }
      },
    )
    assert.deepEqual(loaded.deals, [])
    assert.deepEqual(loaded.orders, [])
  })

  it("keeps hand-marked interest separate from enquiries", () => {
    const facts = buildAccountFacts(input({ interests: [{ account_id: "a1", race_id: "monaco-2027" }] })).get("a1")!
    const fact = facts.events.get("monaco-2027")!
    assert.equal(eventFactMatches(fact, "interested"), true)
    assert.equal(eventFactMatches(fact, "enquired"), false)
    assert.equal(eventFactMatches(fact, "any"), true)
  })
})
