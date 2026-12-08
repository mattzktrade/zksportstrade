"use server"

import { revalidatePath } from "next/cache"
import { requireAdminAction } from "@/app/(admin)/actions"
import type { AdminRaceOption } from "@/lib/admin/queries"
import { isAccountKind, parseAccountKinds, primaryAccountType, type AccountKind } from "@/lib/crm/account-kinds"
import type { ClientDirectoryRow, StaffOption } from "@/lib/crm/lead-types"
import { ensureSupplierForAccount } from "@/lib/inventory/suppliers"

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/**
 * Bulk set the account type from the Accounts list.
 * `replace` overwrites the types; `add` keeps existing types and adds the chosen ones.
 */
export async function bulkSetAccountTypes(input: {
  accountIds: string[]
  kinds: string[]
  mode: "replace" | "add"
}): Promise<{ ok: true; message: string; updated: Array<{ id: string; account_types: AccountKind[] }> } | { ok: false; message: string }> {
  const gate = await requireAdminAction("accounts.manage")
  if (!gate.ok) return gate
  const kinds = [...new Set(input.kinds.filter(isAccountKind))]
  if (kinds.length === 0) return { ok: false, message: "Choose at least one type." }
  const accountIds = [...new Set(input.accountIds.map((id) => id.trim()).filter((id) => UUID_RE.test(id)))]
  if (accountIds.length === 0) return { ok: false, message: "Select at least one account." }

  const current = new Map<string, AccountKind[]>()
  for (let offset = 0; offset < accountIds.length; offset += 80) {
    const chunk = accountIds.slice(offset, offset + 80)
    const { data, error } = await gate.supabase.from("crm_accounts").select("id, account_types").in("id", chunk)
    if (error) return { ok: false, message: error.message }
    for (const row of data ?? []) current.set(String(row.id), parseAccountKinds(row.account_types))
  }

  const byResult = new Map<string, { kinds: AccountKind[]; ids: string[] }>()
  for (const id of accountIds) {
    if (!current.has(id)) continue
    const next =
      input.mode === "add" ? [...new Set([...(current.get(id) ?? []), ...kinds])] : (kinds as AccountKind[])
    const key = [...next].sort().join(",")
    const group = byResult.get(key) ?? { kinds: next, ids: [] }
    group.ids.push(id)
    byResult.set(key, group)
  }

  const updated: Array<{ id: string; account_types: AccountKind[] }> = []
  const now = new Date().toISOString()
  for (const group of byResult.values()) {
    for (let offset = 0; offset < group.ids.length; offset += 80) {
      const chunk = group.ids.slice(offset, offset + 80)
      const { error } = await gate.supabase
        .from("crm_accounts")
        .update({ account_types: group.kinds, account_type: primaryAccountType(group.kinds), updated_at: now })
        .in("id", chunk)
      if (error) return { ok: false, message: error.message }
      for (const id of chunk) updated.push({ id, account_types: group.kinds })
    }
    if (group.kinds.includes("supplier")) {
      for (const id of group.ids) await ensureSupplierForAccount(gate.supabase, id)
    }
  }

  revalidatePath("/admin/leads")
  revalidatePath("/admin/clients", "layout")
  revalidatePath("/admin/marketing/audiences")
  const count = `${updated.length} account${updated.length === 1 ? "" : "s"}`
  return { ok: true, message: `Updated the type on ${count}.`, updated }
}

export async function fetchClientDirectoryPage(force = false): Promise<
  | {
      ok: true
      clients: ClientDirectoryRow[]
      staffOptions: StaffOption[]
      races: AdminRaceOption[]
    }
  | { ok: false; message: string }
> {
  const gate = await requireAdminAction()
  if (!gate.ok) return gate
  if (force) {
    const { forgetTtl } = await import("@/lib/server/ttl-cache")
    forgetTtl("client-directory-rows")
  }
  try {
    const [{ getClientDirectoryRows, getSalesStaffOptions }, { getAdminRaceOptions }] = await Promise.all([
      import("@/lib/crm/leads"),
      import("@/lib/admin/queries"),
    ])
    const [clients, staffOptions, races] = await Promise.all([
      getClientDirectoryRows(),
      getSalesStaffOptions(),
      getAdminRaceOptions(),
    ])
    return { ok: true, clients, staffOptions, races }
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Accounts could not be loaded.",
    }
  }
}
