import { packageIdsForInventoryChannelSync } from "@/lib/integrations/inventory-sync-packages"
import { drainOutboxNow, scheduleOutboxDrain } from "@/lib/integrations/schedule-drain"
import { createAdminClient } from "@/lib/supabase/admin"
import type { OrderChannel } from "@/lib/integrations/types"
import { isPrepaidCheckoutChannel } from "@/lib/orders/channel"
import { attachDealForCommittedOrder } from "@/lib/crm/attach-portal-deal"
import { isInvoiceIssuable, loadOrderInvoices } from "@/lib/invoices/order-invoices"

type OutboxRowInput = {
  event_type: string
  idempotency_key: string
  payload: Record<string, unknown>
}

/**
 * Insert or re-queue an outbox row without clobbering a job that is already processing/completed.
 * Prevents duplicate Xero invoice jobs when checkout and cron overlap.
 */
async function enqueueOutboxOnce(
  row: OutboxRowInput,
  options?: { requeue?: boolean },
): Promise<{ ok: true } | { ok: false; message: string }> {
  const admin = createAdminClient()
  if (!admin) return { ok: false, message: "Service role not configured." }

  const { data: existing, error: readErr } = await admin
    .from("integration_outbox")
    .select("id, status")
    .eq("idempotency_key", row.idempotency_key)
    .maybeSingle()

  if (readErr) return { ok: false, message: readErr.message }

  if (!existing) {
    const { error } = await admin.from("integration_outbox").insert({
      ...row,
      status: "pending",
      attempts: 0,
      last_error: null,
      processed_at: null,
      created_at: new Date().toISOString(),
    })
    if (error) return { ok: false, message: error.message }
    return { ok: true }
  }

  const requeueExisting = Boolean(options?.requeue) && existing.status !== "pending"
  if (
    !requeueExisting &&
    (existing.status === "processing" || existing.status === "completed" || existing.status === "pending")
  ) {
    return { ok: true }
  }

  if (existing.status === "failed" || requeueExisting) {
    const { error } = await admin
      .from("integration_outbox")
      .update({
        event_type: row.event_type,
        payload: row.payload,
        status: "pending",
        attempts: 0,
        last_error: null,
        processed_at: null,
      })
      .eq("id", existing.id)
    if (error) return { ok: false, message: error.message }
  }

  return { ok: true }
}

/**
 * Catalog is not pushed to an external store. Kept so existing callers still resolve.
 */
export async function enqueuePackageInventorySyncServer(
  packageId: string,
  _options?: { trigger?: string; scheduleDrain?: boolean },
): Promise<{ ok: true } | { ok: false; message: string }> {
  const id = packageId.trim()
  if (!id) return { ok: false, message: "Package id is missing." }
  return { ok: true }
}

/** Service-role path for cron / background jobs (linked inventory siblings included). */
export async function enqueuePackageInventoryChannelSyncServer(
  packageId: string,
  _options?: { trigger?: string; scheduleDrain?: boolean },
): Promise<{ ok: true } | { ok: false; message: string }> {
  const admin = createAdminClient()
  if (!admin) return { ok: false, message: "Service role not configured." }

  const packageIds = await packageIdsForInventoryChannelSync(admin, packageId)
  if (packageIds.length === 0) {
    return { ok: false, message: "Package id is missing." }
  }

  try {
    const { reconcileLinkedGroupsForPackageIds } = await import(
      "@/lib/inventory/linked-group-inventory"
    )
    await reconcileLinkedGroupsForPackageIds(admin, packageIds)
  } catch (error) {
    console.warn(
      "[inventory] native linked-group reconcile failed:",
      error instanceof Error ? error.message : error,
    )
  }

  return { ok: true }
}

async function enqueuePackageInventorySyncForOrder(
  orderId: string,
): Promise<string | null> {
  const admin = createAdminClient()
  if (!admin) return null

  const { data: order } = await admin
    .from("orders")
    .select("package_id")
    .eq("id", orderId.trim())
    .maybeSingle()
  const packageId = order?.package_id?.trim()
  if (!packageId) return null

  const enq = await enqueuePackageInventoryChannelSyncServer(packageId, {
    trigger: `order:${orderId.trim()}`,
    scheduleDrain: false,
  })
  if (!enq.ok) console.warn("[integrations] Package inventory sync not queued:", enq.message)
  return packageId
}

export async function enqueueOrderPlacedServer(
  orderId: string,
  channel: OrderChannel,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const id = orderId.trim()
  if (!id) return { ok: false, message: "Order id is missing." }

  const admin = createAdminClient()
  if (!admin) {
    return { ok: false, message: "SUPABASE_SERVICE_ROLE_KEY is not configured; order sync was not queued." }
  }

  const { error } = await admin
    .from("orders")
    .update({
      channel,
      salesforce_sync_status: "skipped",
      salesforce_sync_error: null,
    })
    .eq("id", id)
  return error ? { ok: false, message: error.message } : { ok: true }
}

export async function enqueueInvoiceCreateServer(
  orderId: string,
  options?: {
    retry?: boolean
    skipEmail?: boolean
    preserveDealStage?: boolean
    allowPrepaid?: boolean
    markCrmPaid?: boolean
  },
): Promise<{ ok: true } | { ok: false; message: string }> {
  const id = orderId.trim()
  if (!id) return { ok: false, message: "Order id is missing." }

  const admin = createAdminClient()
  if (!admin) {
    return { ok: false, message: "SUPABASE_SERVICE_ROLE_KEY is not configured; Xero sync was not queued." }
  }

  const invoices = await loadOrderInvoices(admin, id)
  const issuable = invoices.filter((invoice) => isInvoiceIssuable(invoice))
  const targets = issuable.length ? issuable : invoices.slice(0, 1)
  const targetIds = targets.map((invoice) => invoice.id).filter(Boolean)
  if (targetIds.length) {
    await admin
      .from("invoices")
      .update({ xero_sync_status: "pending", xero_sync_error: null })
      .in("id", targetIds)
  } else {
    await admin
      .from("invoices")
      .update({ xero_sync_status: "pending", xero_sync_error: null })
      .eq("order_id", id)
      .is("xero_invoice_id", null)
  }

  const requeue = Boolean(options?.retry)
  const createFlags = {
    ...(options?.skipEmail ? { skip_email: true } : {}),
    ...(options?.preserveDealStage ? { preserve_deal_stage: true } : {}),
    ...(options?.allowPrepaid ? { allow_prepaid: true } : {}),
    ...(options?.markCrmPaid ? { mark_crm_paid: true } : {}),
  }

  if (!targets.length) {
    return enqueueOutboxOnce(
      {
        event_type: "invoice.create",
        idempotency_key: `invoice.create:${id}`,
        payload: { order_id: id, triggered_at: new Date().toISOString(), ...createFlags },
      },
      { requeue },
    )
  }

  for (const invoice of targets) {
    const split = Number(invoice.installment_count ?? 1) > 1
    const enq = await enqueueOutboxOnce(
      {
        event_type: "invoice.create",
        idempotency_key: split ? `invoice.create:${id}:${invoice.id}` : `invoice.create:${id}`,
        payload: {
          order_id: id,
          ...(split ? { invoice_id: invoice.id } : {}),
          triggered_at: new Date().toISOString(),
          ...createFlags,
        },
      },
      { requeue },
    )
    if (!enq.ok) return enq
  }
  return { ok: true }
}

export async function enqueueInvoiceReplaceServer(
  orderId: string,
  replaceKey: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const id = orderId.trim()
  const key = replaceKey.trim()
  if (!id) return { ok: false, message: "Order id is missing." }
  if (!key) return { ok: false, message: "Replace key is missing." }

  const admin = createAdminClient()
  if (!admin) {
    return { ok: false, message: "SUPABASE_SERVICE_ROLE_KEY is not configured; Xero sync was not queued." }
  }

  await admin
    .from("invoices")
    .update({ xero_sync_status: "pending", xero_sync_error: null })
    .eq("order_id", id)

  const enq = await enqueueOutboxOnce({
    event_type: "invoice.create",
    idempotency_key: `invoice.replace:${id}:${key}`,
    payload: {
      order_id: id,
      replace_key: key,
      triggered_at: new Date().toISOString(),
    },
  })
  if (!enq.ok) return enq
  return { ok: true }
}

export async function enqueueOpportunityOutcomeServer(
  orderId: string,
  outcome: "won" | "lost",
): Promise<{ ok: true } | { ok: false; message: string }> {
  const id = orderId.trim()
  if (!id) return { ok: false, message: "Order id is missing." }

  const admin = createAdminClient()
  if (!admin) return { ok: false, message: "Service role not configured." }

  const { error } = await admin
    .from("orders")
    .update({
      salesforce_sync_status: "skipped",
      salesforce_sync_error: null,
    })
    .eq("id", id)
  if (error) return { ok: false, message: error.message }

  const packageId = await enqueuePackageInventorySyncForOrder(id)
  scheduleOutboxDrain({ orderId: id, packageId: packageId ?? undefined, maxRounds: 15 })
  return { ok: true }
}

/** Attach the CRM deal and queue Xero invoice creation for a new order. */
export async function enqueueOrderIntegrationsServer(
  orderId: string,
  channel: OrderChannel,
  options?: { background?: boolean },
): Promise<{ ok: true; warnings: string[] } | { ok: false; message: string }> {
  const warnings: string[] = []
  if (!isPrepaidCheckoutChannel(channel)) {
    const attached = await attachDealForCommittedOrder(orderId)
    if (!attached.ok) warnings.push(`Deal link: ${attached.message}`)
  }
  const placed = await enqueueOrderPlacedServer(orderId, channel)
  if (!placed.ok) warnings.push(`Order: ${placed.message}`)

  if (isPrepaidCheckoutChannel(channel)) {
    // Customer paid on the website or ADGP — no unpaid Xero invoice or invoice email to the buyer.
    if (!placed.ok) {
      return { ok: false, message: warnings.join(" ") }
    }
  } else {
    const xero = await enqueueInvoiceCreateServer(orderId)
    if (!xero.ok) warnings.push(`Xero: ${xero.message}`)
    if (!placed.ok && !xero.ok) {
      return { ok: false, message: warnings.join(" ") }
    }
  }

  const packageId = await enqueuePackageInventorySyncForOrder(orderId)

  const drainOptions = { orderId, packageId: packageId ?? undefined, maxRounds: 20 as const }

  if (options?.background) {
    scheduleOutboxDrain(drainOptions)
    return { ok: true, warnings }
  }

  try {
    const drain = await drainOutboxNow(drainOptions)
    if (drain.failed > 0) {
      warnings.push(
        `Sync queue: ${drain.failed} job(s) failed — retry from Admin → Integrations if needed.`,
      )
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : "drain failed"
    warnings.push(`Sync queue: ${msg}`)
    scheduleOutboxDrain(drainOptions)
  }
  return { ok: true, warnings }
}
