import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { describe, it } from "node:test"
import {
  DEFAULT_SENDABLE_FILTER,
  applyAudienceMembershipOverrides,
  filterAudienceMembers,
  isCurrentlySendable,
  isLiveSalesEnquiry,
  resolveAudienceMembersLocal,
  type MarketingAudienceMember,
} from "../lib/crm/marketing-audience"
import { raceSeriesKey } from "../lib/crm/race-series"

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
    raceIds: ["abu-dhabi-2026"],
    bookedRaceIds: [],
    attendedRaceIds: [],
    bookingFormRaceIds: [],
    liveSalesRaceIds: [],
    notInterestedRaceIds: [],
    ...overrides,
  }
}

describe("race series", () => {
  it("groups years of the same circuit", () => {
    assert.equal(raceSeriesKey("abu-dhabi-2026"), "abu-dhabi")
    assert.equal(raceSeriesKey("abu-dhabi-2027"), "abu-dhabi")
    assert.equal(raceSeriesKey("singapore-2026"), "singapore")
  })
})

describe("marketing audiences", () => {
  it("keeps booked people off the enquired-only list", () => {
    const booked = member({
      contactId: "booked",
      email: "booked@example.com",
      bookedRaceIds: ["abu-dhabi-2026"],
      raceIds: ["abu-dhabi-2026"],
    })
    const enquired = member({ contactId: "enq", email: "enq@example.com" })
    const rows = filterAudienceMembers([booked, enquired], {
      ...DEFAULT_SENDABLE_FILTER,
      seriesKeys: ["abu-dhabi"],
      relationship: "enquired",
    })
    assert.deepEqual(rows.map((row) => row.email), ["enq@example.com"])
  })

  it("puts booked people on the attended-or-booked list", () => {
    const booked = member({ bookedRaceIds: ["abu-dhabi-2026"] })
    const rows = filterAudienceMembers([booked], {
      ...DEFAULT_SENDABLE_FILTER,
      seriesKeys: ["abu-dhabi"],
      relationship: "attended_or_booked",
    })
    assert.equal(rows.length, 1)
  })

  it("excludes trade, unsubscribed, opted-out, live sales and active sequences", () => {
    const filter = {
      ...DEFAULT_SENDABLE_FILTER,
      seriesKeys: ["abu-dhabi"],
      relationship: "enquired" as const,
    }
    assert.equal(filterAudienceMembers([member({ accountKinds: ["travel_agency"] })], filter).length, 0)
    assert.equal(filterAudienceMembers([member({ unsubscribedAt: "2026-12-01T00:00:00Z" })], filter).length, 0)
    assert.equal(filterAudienceMembers([member({ marketingOptIn: false })], filter).length, 0)
    assert.equal(filterAudienceMembers([member({ activeSequence: true })], filter).length, 0)
    assert.equal(
      filterAudienceMembers([member({ liveSalesRaceIds: ["abu-dhabi-2026"] })], filter).length,
      0,
    )
    assert.equal(filterAudienceMembers([member({ isPrimary: false })], filter).length, 0)
    assert.equal(filterAudienceMembers([member({ email: null })], filter).length, 0)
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
      raceIds: ["singapore-2026"],
      bookedRaceIds: [],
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
      raceIds: ["singapore-2026"],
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
  })
})
