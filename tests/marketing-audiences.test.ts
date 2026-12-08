import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { describe, it } from "node:test"
import {
  DEFAULT_AUDIENCE_FILTER,
  abSplitNames,
  uniqueAbSplitNames,
  applyAudienceMembershipOverrides,
  filterAudienceMembers,
  isCurrentlySendable,
  isLiveSalesEnquiry,
  orderPairedAudiences,
  partitionAudienceForAbTest,
  resolveAudience,
  resolveAudienceMembersLocal,
  sanitizeAudienceFilter,
  sendBlockReason,
  summarizeSendability,
  type AudienceEventFact,
  type MarketingAudienceMember,
} from "../lib/crm/marketing-audience"
import { raceSeriesKey } from "../lib/crm/race-series"

function event(raceId: string, overrides: Partial<AudienceEventFact> = {}): AudienceEventFact {
  return {
    raceId,
    booked: false,
    attended: false,
    bookingForm: false,
    enquired: true,
    openEnquiry: false,
    notInterestedOnly: false,
    interested: false,
    refs: [],
    ...overrides,
  }
}

function member(overrides: Partial<MarketingAudienceMember> = {}): MarketingAudienceMember {
  return {
    contactId: "c1",
    accountId: "a1",
    email: "sam@example.com",
    name: "Sam Guest",
    accountName: "Sam Guest",
    isPrimary: true,
    accountKinds: ["direct_client"],
    source: "marketing",
    lifecycle: "lead",
    spend: 0,
    marketingOptIn: true,
    unsubscribedAt: null,
    suppressed: false,
    activeSequence: false,
    events: [event("abu-dhabi-2026")],
    ...overrides,
  }
}

const booked = (raceId = "abu-dhabi-2026", refs = ["DL0001"]) =>
  event(raceId, { booked: true, enquired: false, refs })

const DEFAULT_SENDABLE_FILTER = DEFAULT_AUDIENCE_FILTER

describe("race series", () => {
  it("groups years of the same circuit", () => {
    assert.equal(raceSeriesKey("abu-dhabi-2026"), "abu-dhabi")
    assert.equal(raceSeriesKey("abu-dhabi-2027"), "abu-dhabi")
    assert.equal(raceSeriesKey("singapore-2026"), "singapore")
  })
})

describe("marketing audiences", () => {
  it("keeps booked people off the enquired-only list", () => {
    const bookedMember = member({ contactId: "booked", email: "booked@example.com", events: [booked()] })
    const enquired = member({ contactId: "enq", email: "enq@example.com" })
    const rows = filterAudienceMembers([bookedMember, enquired], {
      ...DEFAULT_SENDABLE_FILTER,
      seriesKeys: ["abu-dhabi"],
      relationship: "enquired",
    })
    assert.deepEqual(rows.map((row) => row.email), ["enq@example.com"])
  })

  it("puts booked people on the attended-or-booked list with the booking as the reason", () => {
    const rows = filterAudienceMembers([member({ events: [booked()] })], {
      ...DEFAULT_SENDABLE_FILTER,
      seriesKeys: ["abu-dhabi"],
      relationship: "attended_or_booked",
    })
    assert.equal(rows.length, 1)
    assert.deepEqual(rows[0]?.reason, { kind: "booked", raceId: "abu-dhabi-2026", refs: ["DL0001"] })
  })

  it("keeps a booked client in a booked group even with an open enquiry", () => {
    const rows = filterAudienceMembers(
      [member({ events: [{ ...booked(), enquired: true, openEnquiry: true }] })],
      { ...DEFAULT_SENDABLE_FILTER, raceIds: ["abu-dhabi-2026"], relationship: "booked" },
    )
    assert.equal(rows.length, 1)
  })

  it("keeps open enquiries out of the enquired group only, with a reason", () => {
    const filter = { ...DEFAULT_SENDABLE_FILTER, seriesKeys: ["abu-dhabi"], relationship: "enquired" as const }
    const open = member({ events: [event("abu-dhabi-2026", { openEnquiry: true })] })
    const resolved = resolveAudience([open], filter)
    assert.equal(resolved.members.length, 0)
    assert.equal(resolved.leftOut[0]?.reason, "Open enquiry with sales")
  })

  it("includes closed-lost enquirers but not people who said not interested", () => {
    const filter = { ...DEFAULT_SENDABLE_FILTER, raceIds: ["abu-dhabi-2026"], relationship: "enquired" as const }
    const lost = member({ contactId: "lost", email: "lost@example.com" })
    const notInterested = member({
      contactId: "no",
      email: "no@example.com",
      events: [event("abu-dhabi-2026", { notInterestedOnly: true })],
    })
    const resolved = resolveAudience([lost, notInterested], filter)
    assert.deepEqual(resolved.members.map((row) => row.contactId), ["lost"])
    assert.equal(resolved.leftOut[0]?.reason, "Told sales they are not interested")
  })

  it("counts hand-marked interest as enquired-did-not-book", () => {
    const rows = filterAudienceMembers(
      [member({ events: [event("abu-dhabi-2026", { enquired: false, interested: true })] })],
      { ...DEFAULT_SENDABLE_FILTER, raceIds: ["abu-dhabi-2026"], relationship: "enquired" },
    )
    assert.equal(rows[0]?.reason?.kind, "interested")
  })

  it("Direct clients only means tagged Direct client; Unspecified and trade are left out with a reason", () => {
    const filter = { ...DEFAULT_SENDABLE_FILTER, raceIds: ["abu-dhabi-2026"], relationship: "enquired" as const }
    const mixed = member({ contactId: "mixed", email: "mixed@example.com", accountKinds: ["direct_client", "concierge"] })
    const unspecified = member({ contactId: "none", email: "none@example.com", accountKinds: [] })
    const agent = member({ contactId: "agent", email: "agent@example.com", accountKinds: ["travel_agency"] })
    const resolved = resolveAudience([mixed, unspecified, agent], filter)
    assert.deepEqual(resolved.members.map((row) => row.contactId), ["mixed"])
    assert.deepEqual(
      resolved.leftOut.map((row) => [row.member.contactId, row.reason]),
      [
        ["none", "Account has no type set"],
        ["agent", "Not a direct client (Travel agency)"],
      ],
    )
  })

  it("keeps people who cannot be emailed in the group, flagged with why", () => {
    const filter = { ...DEFAULT_SENDABLE_FILTER, seriesKeys: ["abu-dhabi"], relationship: "enquired" as const }
    const people = [
      member({ contactId: "1", email: "ok@example.com" }),
      member({ contactId: "2", email: "u@example.com", unsubscribedAt: "2026-12-01T00:00:00Z" }),
      member({ contactId: "3", email: "o@example.com", marketingOptIn: false }),
      member({ contactId: "4", email: "s@example.com", activeSequence: true }),
      member({ contactId: "5", email: null }),
      member({ contactId: "6", email: "p@example.com", isPrimary: false }),
    ]
    const rows = filterAudienceMembers(people, filter)
    assert.equal(rows.length, 6)
    assert.equal(sendBlockReason(rows[1]!), "Unsubscribed")
    assert.equal(sendBlockReason(rows[2]!), "Opted out of marketing")
    assert.equal(sendBlockReason(rows[3]!), "In an active outreach sequence")
    assert.equal(sendBlockReason(rows[4]!), "No email")
    assert.equal(sendBlockReason(rows[5]!), null)
    const summary = summarizeSendability(rows)
    assert.equal(summary.willReceive, 2)
    assert.equal(summary.wontReceive, 4)
  })

  it("a single-year group excludes other years; a series group includes them", () => {
    const lastYear = member({ events: [booked("abu-dhabi-2025")] })
    assert.equal(
      filterAudienceMembers([lastYear], { raceIds: ["abu-dhabi-2026"], relationship: "booked" }).length,
      0,
    )
    assert.equal(
      filterAudienceMembers([lastYear], { seriesKeys: ["abu-dhabi"], relationship: "booked" }).length,
      1,
    )
  })

  it("drops legacy hidden keys from saved filters", () => {
    const clean = sanitizeAudienceFilter({ primaryOnly: true, excludeLiveSales: true, hasEmail: true, relationship: "booked" })
    assert.deepEqual(clean, { relationship: "booked" })
  })

  it("dedupes the same email across accounts", () => {
    const rows = filterAudienceMembers(
      [
        member({ contactId: "1", accountId: "a", email: "sam@example.com" }),
        member({ contactId: "2", accountId: "b", email: "SAM@example.com" }),
      ],
      { ...DEFAULT_SENDABLE_FILTER, seriesKeys: ["abu-dhabi"], relationship: "enquired" },
    )
    assert.equal(rows.length, 1)
  })

  it("skips unsubscribed and opted-out people at send time", () => {
    assert.equal(isCurrentlySendable(member()), true)
    assert.equal(isCurrentlySendable(member({ unsubscribedAt: "2026-12-01" })), false)
    assert.equal(isCurrentlySendable(member({ marketingOptIn: false })), false)
    assert.equal(isCurrentlySendable(member({ suppressed: true })), false)
  })

  it("persists Meta opt-in on ingest", () => {
    const ingest = readFileSync("lib/integrations/marketing-leads/ingest.ts", "utf8")
    assert.match(ingest, /marketing_opt_in: payload.consent.marketingOptIn/)
    assert.match(ingest, /marketing_suppressions/)
  })

  it("treats in-conversation and booking-form stages as live sales work", () => {
    assert.equal(isLiveSalesEnquiry({ stage: "draft", enquiryStage: "contacted" }), true)
    assert.equal(isLiveSalesEnquiry({ stage: "awaiting_client_signature", enquiryStage: "expired" }), true)
    assert.equal(isLiveSalesEnquiry({ stage: "draft", enquiryStage: "expired" }), false)
    assert.equal(isLiveSalesEnquiry({ stage: "draft", enquiryStage: "new" }), false)
  })

  it("adds includes and keeps excluded matches out of live groups", () => {
    const matched = member({ contactId: "matched", email: "matched@example.com" })
    const removed = member({ contactId: "removed", email: "removed@example.com", name: "Removed" })
    const extra = member({
      contactId: "extra",
      email: "extra@example.com",
      name: "Extra",
      events: [event("singapore-2026")],
    })
    const filter = {
      ...DEFAULT_SENDABLE_FILTER,
      seriesKeys: ["abu-dhabi"],
      relationship: "enquired" as const,
    }
    const rows = applyAudienceMembershipOverrides([matched, removed, extra], filter, {
      includeContactIds: ["extra"],
      excludeContactIds: ["removed"],
    })
    assert.deepEqual(
      rows.map((row) => [row.email, row.membershipSource]),
      [
        ["matched@example.com", "matched"],
        ["extra@example.com", "added"],
      ],
    )
  })

  it("still blocks unsubscribed people at send time even if manually included", () => {
    const optedOut = member({
      contactId: "out",
      email: "out@example.com",
      unsubscribedAt: "2026-12-01",
      events: [event("singapore-2026")],
    })
    const rows = applyAudienceMembershipOverrides([optedOut], DEFAULT_SENDABLE_FILTER, {
      includeContactIds: ["out"],
    })
    assert.equal(rows.length, 1)
    assert.equal(isCurrentlySendable(rows[0]!), false)
  })

  it("uses snapshot ids only for frozen groups", () => {
    const a = member({ contactId: "a", email: "a@example.com" })
    const b = member({ contactId: "b", email: "b@example.com" })
    const rows = resolveAudienceMembersLocal([a, b], DEFAULT_SENDABLE_FILTER, {
      frozen: true,
      snapshotContactIds: ["b"],
    })
    assert.deepEqual(
      rows.map((row) => row.email),
      ["b@example.com"],
    )
    assert.equal(rows[0]?.membershipSource, "snapshot")
  })

  it("lets staff open and edit a saved group in the audiences UI", () => {
    const src = readFileSync("app/(admin)/admin/marketing/audiences/audiences-client.tsx", "utf8")
    assert.match(src, /Everyone in this group/)
    assert.match(src, /setAudienceMemberOverride/)
    assert.match(src, /Add a person/)
    assert.match(src, /Save filters/)
    assert.match(src, /Search groups/)
    assert.match(src, /MEMBER_PAGE_SIZE/)
    assert.match(src, /Previous/)
    assert.match(src, /AdminMobileList/)
    assert.match(src, /Split for A\/B/)
    assert.match(src, /Create email/)
    assert.match(src, /splitMarketingAudience/)
    assert.match(src, /Keep .* as the live group/)
    assert.match(src, /A\/B copies/)
  })
})

describe("audience A/B split", () => {
  function seeded(seed: number) {
    let value = seed % 2147483647
    if (value <= 0) value += 2147483646
    return () => {
      value = (value * 16807) % 2147483647
      return (value - 1) / 2147483646
    }
  }

  function people(count: number): MarketingAudienceMember[] {
    return Array.from({ length: count }, (_, index) =>
      member({
        contactId: `c${index}`,
        accountId: `a${index}`,
        email: `p${index}@example.com`,
        name: `Person ${index}`,
      }),
    )
  }

  it("gives A the extra person when the count is odd", () => {
    const { a, b } = partitionAudienceForAbTest(people(5), seeded(3))
    assert.equal(a.length, 3)
    assert.equal(b.length, 2)
  })

  it("splits evenly when the count is even", () => {
    const { a, b } = partitionAudienceForAbTest(people(4), seeded(9))
    assert.equal(a.length, 2)
    assert.equal(b.length, 2)
  })

  it("keeps every person on exactly one half", () => {
    const source = people(7)
    const { a, b } = partitionAudienceForAbTest(source, seeded(11))
    const ids = [...a, ...b].map((row) => row.contactId).sort()
    assert.deepEqual(
      ids,
      source.map((row) => row.contactId).sort(),
    )
    const aIds = new Set(a.map((row) => row.contactId))
    assert.equal(
      b.some((row) => aIds.has(row.contactId)),
      false,
    )
    const aEmails = new Set(a.map((row) => row.email))
    assert.equal(
      b.some((row) => aEmails.has(row.email)),
      false,
    )
  })

  it("names the halves without stacking (A)", () => {
    assert.deepEqual(abSplitNames("Abu Dhabi 2026 — booked / attended"), {
      a: "Abu Dhabi 2026 — booked / attended (A)",
      b: "Abu Dhabi 2026 — booked / attended (B)",
    })
    assert.deepEqual(abSplitNames("Abu Dhabi 2026 — booked / attended (A)"), {
      a: "Abu Dhabi 2026 — booked / attended (A)",
      b: "Abu Dhabi 2026 — booked / attended (B)",
    })
  })

  it("keeps a second split of the same live group on unique copy names", () => {
    const second = uniqueAbSplitNames(
      "Abu Dhabi 2026 — booked / attended",
      [
        "Abu Dhabi 2026 — booked / attended",
        "Abu Dhabi 2026 — booked / attended (A)",
        "Abu Dhabi 2026 — booked / attended (B)",
      ],
      "8 Dec 2026",
    )
    assert.equal(second.a, "Abu Dhabi 2026 — booked / attended (A) · 8 Dec 2026")
    assert.equal(second.b, "Abu Dhabi 2026 — booked / attended (B) · 8 Dec 2026")
  })

  it("lists A then B together", () => {
    const ordered = orderPairedAudiences([
      { id: "b", abPairId: "p1", abVariant: "B" as const },
      { id: "x", abPairId: null, abVariant: null },
      { id: "a", abPairId: "p1", abVariant: "A" as const },
    ])
    assert.deepEqual(
      ordered.map((row) => row.id),
      ["a", "b", "x"],
    )
  })
})

describe("marketing crm migration", () => {
  it("adds interest sync, suppressions and newsletter tables", () => {
    const sql = readFileSync("supabase/migrations/20261207120000_marketing_crm.sql", "utf8")
    assert.match(sql, /marketing_audiences/)
    assert.match(sql, /marketing_newsletters/)
    assert.match(sql, /marketing_calendar_items/)
    assert.match(sql, /marketing_suppressions/)
    assert.match(sql, /sync_account_event_interest_from_deal/)
    assert.match(sql, /attribute_deal_to_marketing_newsletter/)
    assert.match(sql, /marketing_opt_in/)
    const seasonOpen = readFileSync("supabase/migrations/20261207130000_marketing_calendar_season_open.sql", "utf8")
    assert.match(seasonOpen, /season_open/)
    const overrides = readFileSync("supabase/migrations/20261207140000_marketing_audience_overrides.sql", "utf8")
    assert.match(overrides, /marketing_audience_overrides/)
    assert.match(overrides, /include/)
    assert.match(overrides, /exclude/)
    const ab = readFileSync("supabase/migrations/20261208102000_marketing_audience_ab_split.sql", "utf8")
    assert.match(ab, /ab_pair_id/)
    assert.match(ab, /ab_variant/)
    assert.match(ab, /ab_source_audience_id/)
    const source = readFileSync("supabase/migrations/20261208102100_marketing_audience_ab_source.sql", "utf8")
    assert.match(source, /ab_source_audience_id/)
  })
})
