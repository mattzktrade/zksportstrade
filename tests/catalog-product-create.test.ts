import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { maxBookableGuestsFromSellable } from "../lib/catalog/booking-guests"

test("guest cap follows sellable stock and ignores suite capacity", () => {
  assert.equal(maxBookableGuestsFromSellable(8, 2), 8)
  assert.equal(maxBookableGuestsFromSellable(8, 0), 8)
  assert.equal(maxBookableGuestsFromSellable(0, 50), 0)
})

test("new package paddock templates no longer auto-tick enquiry", () => {
  const src = readFileSync("app/(admin)/admin/catalog/catalog-new-package.tsx", "utf8")
  assert.doesNotMatch(src, /setIsEnquiry\(t\.requiresBookingApproval\)/)
  assert.match(src, /setIsEnquiry\(false\)/)
})

test("new package circuit field is labelled Circuit and comes from the event", () => {
  const src = readFileSync("app/(admin)/admin/catalog/catalog-new-package.tsx", "utf8")
  assert.doesNotMatch(src, /Circuit \/ listing title/)
  assert.match(src, /isFormula1 \? "Circuit" : "Venue"/)
})

test("new package lets staff pick ticketing and attach an invoice without issued date", () => {
  const src = readFileSync("app/(admin)/admin/catalog/catalog-new-package.tsx", "utf8")
  assert.match(src, /Ticketing/)
  assert.match(src, /ticketingModesForSelect/)
  assert.match(src, /AttachInvoiceButton/)
  assert.match(src, /Live on portal/)
  assert.match(src, /Client deadline/)
  assert.match(src, /initial_guest_details_deadline/)
  assert.doesNotMatch(src, /Issued date/)
  assert.doesNotMatch(src, /Official ticket \+ ZK door pass/)
})

test("portal package details no longer show suite capacity", () => {
  const src = readFileSync("app/(portal)/packages/race/[id]/race-packages-client.tsx", "utf8")
  assert.doesNotMatch(src, /Suite capacity/)
})
