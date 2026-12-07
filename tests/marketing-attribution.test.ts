import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { pickAttributionRecipient, shouldWriteAttribution } from "../lib/crm/marketing-attribution"

const recipient = {
  id: "r1",
  newsletterId: "n1",
  contactId: "c1",
  accountId: "a1",
  sentAt: "2026-12-08T10:00:00.000Z",
  firstClickedAt: "2026-12-08T11:00:00.000Z",
  openedAt: "2026-12-08T10:30:00.000Z",
}

describe("newsletter attribution", () => {
  it("prefers the last click inside 30 days and ignores older deals", () => {
    const now = new Date("2026-12-20T12:00:00.000Z")
    const picked = pickAttributionRecipient(
      {
        id: "d1",
        accountId: "a1",
        contactId: "c1",
        createdAt: "2026-12-09T09:00:00.000Z",
        stage: "draft",
      },
      [recipient, { ...recipient, id: "r0", firstClickedAt: null, sentAt: "2026-10-01T10:00:00.000Z" }],
      now,
    )
    assert.equal(picked?.recipient.id, "r1")
    assert.equal(picked?.strength, "click")
    const tooOld = pickAttributionRecipient(
      {
        id: "d0",
        accountId: "a1",
        contactId: "c1",
        createdAt: "2026-12-01T09:00:00.000Z",
        stage: "draft",
      },
      [recipient],
      now,
    )
    assert.equal(tooOld, null)
  })

  it("inserts an enquiry and upgrades it to a booking on the same deal", () => {
    const deal = {
      id: "d1",
      accountId: "a1",
      contactId: "c1",
      createdAt: "2026-12-09T09:00:00.000Z",
      stage: "draft",
    }
    const picked = { recipient, strength: "click" as const }
    const insert = shouldWriteAttribution({ deal, existing: null, picked })
    assert.equal(insert.action, "insert")
    if (insert.action === "insert") assert.equal(insert.kind, "enquiry")
    const upgrade = shouldWriteAttribution({
      deal: { ...deal, stage: "signed" },
      existing: { dealId: "d1", newsletterId: "n1", recipientId: "r1", kind: "enquiry" },
      picked,
    })
    assert.equal(upgrade.action, "upgrade")
    if (upgrade.action === "upgrade") assert.equal(upgrade.kind, "booking")
    const skip = shouldWriteAttribution({
      deal: { ...deal, stage: "signed" },
      existing: { dealId: "d1", newsletterId: "n1", recipientId: "r1", kind: "booking" },
      picked,
    })
    assert.equal(skip.action, "skip")
  })
})
