import assert from "node:assert/strict"
import test from "node:test"
import { accountMatchesStatus } from "../lib/crm/directory-filters"

test("Status needs checking is Client/Lead disagreeing with bookings, not a hand-set Client", () => {
  assert.equal(
    accountMatchesStatus({ lifecycle: "client", has_booking: false, lifecycle_manual: false }, "mismatch"),
    true,
  )
  assert.equal(
    accountMatchesStatus({ lifecycle: "lead", has_booking: true, lifecycle_manual: false }, "mismatch"),
    true,
  )
  assert.equal(
    accountMatchesStatus({ lifecycle: "client", has_booking: false, lifecycle_manual: true }, "mismatch"),
    false,
  )
  assert.equal(
    accountMatchesStatus({ lifecycle: "lead", has_booking: true, lifecycle_manual: true }, "mismatch"),
    false,
  )
  assert.equal(
    accountMatchesStatus({ lifecycle: "client", has_booking: true, lifecycle_manual: false }, "mismatch"),
    false,
  )
})
