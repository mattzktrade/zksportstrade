import assert from "node:assert/strict"
import test from "node:test"
import { isCrmFestiveWindow } from "../components/admin/crm-festive"

test("festive window is 1 December through 6 January", () => {
  assert.equal(isCrmFestiveWindow(new Date(2026, 10, 30)), false)
  assert.equal(isCrmFestiveWindow(new Date(2026, 11, 1)), true)
  assert.equal(isCrmFestiveWindow(new Date(2026, 11, 25)), true)
  assert.equal(isCrmFestiveWindow(new Date(2027, 0, 1)), true)
  assert.equal(isCrmFestiveWindow(new Date(2027, 0, 6)), true)
  assert.equal(isCrmFestiveWindow(new Date(2027, 0, 7)), false)
})
