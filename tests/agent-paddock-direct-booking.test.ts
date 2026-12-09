import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import {
  agentCanSkipBookingApproval,
  agentMustRequestBookingApproval,
} from "../lib/catalog/paddock-club"
import { isMissingPaddockDirectBookingColumnError } from "../lib/supabase/profile"

const migration = readFileSync(
  new URL("../supabase/migrations/20261209140000_agent_paddock_direct_booking.sql", import.meta.url),
  "utf8",
)
const checkoutActions = readFileSync(new URL("../app/(portal)/checkout/actions.ts", import.meta.url), "utf8")
const adminActions = readFileSync(new URL("../app/(admin)/actions.ts", import.meta.url), "utf8")
const agentsClient = readFileSync(
  new URL("../app/(admin)/admin/agents/agents-admin-client.tsx", import.meta.url),
  "utf8",
)
const checkoutClient = readFileSync(
  new URL("../app/(portal)/checkout/checkout-client.tsx", import.meta.url),
  "utf8",
)
const raceClient = readFileSync(
  new URL("../app/(portal)/packages/race/[id]/race-packages-client.tsx", import.meta.url),
  "utf8",
)
const profileLockOriginal = readFileSync(
  new URL("../supabase/migrations/20250512120000_phase_a.sql", import.meta.url),
  "utf8",
)

const paddockPkg = { name: "3 Day Paddock Club", requiresBookingApproval: true }
const otherPkg = { name: "Grandstand", requiresBookingApproval: false }
const standardAgent = {
  role: "agent" as const,
  approval_status: "approved" as const,
  paddock_direct_booking: false,
}
const authorisedAgent = {
  role: "agent" as const,
  approval_status: "approved" as const,
  paddock_direct_booking: true,
}

test("standard agents still request Paddock Club; authorised agents skip", () => {
  assert.equal(agentMustRequestBookingApproval(paddockPkg, standardAgent), true)
  assert.equal(agentMustRequestBookingApproval(paddockPkg, authorisedAgent), false)
  assert.equal(agentCanSkipBookingApproval(standardAgent), false)
  assert.equal(agentCanSkipBookingApproval(authorisedAgent), true)
})

test("other packages stay instant for both Standard and Authorised agents", () => {
  assert.equal(agentMustRequestBookingApproval(otherPkg, standardAgent), false)
  assert.equal(agentMustRequestBookingApproval(otherPkg, authorisedAgent), false)
})

test("skip privilege is only for approved trade agents", () => {
  assert.equal(
    agentCanSkipBookingApproval({
      role: "admin",
      approval_status: "approved",
      paddock_direct_booking: true,
    }),
    false,
  )
  assert.equal(
    agentCanSkipBookingApproval({
      role: "agent",
      approval_status: "pending",
      paddock_direct_booking: true,
    }),
    false,
  )
  assert.equal(agentCanSkipBookingApproval(null), false)
})

test("migration adds the profile flag, privilege lock, helper, and RPC guards", () => {
  assert.match(migration, /add column if not exists paddock_direct_booking boolean not null default false/)
  assert.match(migration, /new\.paddock_direct_booking := old\.paddock_direct_booking/)
  assert.match(migration, /create or replace function public\.agent_can_skip_booking_approval/)
  assert.match(migration, /p\.role = 'agent'/)
  assert.match(migration, /p\.approval_status = 'approved'/)
  assert.doesNotMatch(migration, /set paddock_direct_booking = true/)
  assert.match(
    migration,
    /if public\.agent_can_skip_booking_approval\(v_uid\) then\s+raise exception 'booking_approval_not_required'/,
  )
  assert.match(
    migration,
    /if v_requires_approval and p_agent_profile_id is null\s+and not public\.agent_can_skip_booking_approval\(v_uid\) then\s+raise exception 'booking_approval_required'/,
  )
  assert.match(migration, /Withdrawn: booked directly as an authorised agent/)
  assert.match(migration, /perform public\.allocate_order_cost_layers/)
  assert.match(profileLockOriginal, /create or replace function public\.profiles_lock_agent_privileges/)
})

test("portal checkout actions use the agent helper instead of the package flag alone", () => {
  assert.match(checkoutActions, /agentMustRequestBookingApproval\(pkg, profile\)/)
  assert.match(checkoutActions, /agentCanSkipBookingApproval\(profile\)/)
  assert.doesNotMatch(
    checkoutActions,
    /if \(packageRequiresBookingApproval\(pkg\)\) \{\s+return \{\s+ok: false,\s+error: "This package requires approval/,
  )
})

test("checkout and race listing honour canSkipBookingApproval from the server", () => {
  assert.match(checkoutClient, /canSkipBookingApproval/)
  assert.match(
    checkoutClient,
    /requiresApproval = pkg\.requiresBookingApproval === true && !canSkipBookingApproval/,
  )
  assert.match(raceClient, /canSkipBookingApproval/)
  assert.match(raceClient, /canSkipBookingApproval=\{canSkipBookingApproval\}/)
  assert.match(raceClient, /pkg\.requiresBookingApproval && !canSkipBookingApproval/)
})

test("profile load treats a missing paddock_direct_booking column as Standard", () => {
  assert.equal(
    isMissingPaddockDirectBookingColumnError("column profiles.paddock_direct_booking does not exist"),
    true,
  )
  assert.equal(
    isMissingPaddockDirectBookingColumnError(
      "Could not find the 'paddock_direct_booking' column of 'profiles' in the schema cache",
    ),
    true,
  )
  assert.equal(isMissingPaddockDirectBookingColumnError("column profiles.role does not exist"), false)
})

test("staff promote and demote from Portal → Agents", () => {
  assert.match(adminActions, /export async function setAgentPaddockDirectBooking/)
  assert.match(adminActions, /requireAdminAction\(\)/)
  assert.match(adminActions, /paddock_direct_booking: paddockDirectBooking/)
  assert.match(agentsClient, /setAgentPaddockDirectBooking/)
  assert.match(agentsClient, /Authorised only/)
  assert.match(agentsClient, /official authorised F1 Paddock Club agents/)
})
