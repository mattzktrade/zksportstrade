import { createAdminClient } from "@/lib/supabase/admin"
import { syncOpportunityOutcomeForOrder } from "@/lib/integrations/salesforce/opportunity-lifecycle"
import { syncOrderToSalesforce } from "@/lib/integrations/salesforce/orders"
import { syncPackageToSalesforce } from "@/lib/integrations/salesforce/products"
import { isSalesforceConfigured } from "@/lib/integrations/salesforce/config"
import { getSalesforceConnectionStatus } from "@/lib/integrations/salesforce/settings-store"
import { createXeroInvoiceForOrder } from "@/lib/integrations/xero/invoices"
import { isXeroConfigured } from "@/lib/integrations/xero/config"
import { isXeroProcessBudgetExhausted } from "@/lib/integrations/xero/client"
import {
  getXeroConnectionStatus,
  getXeroRateLimitCooldownUntilMs,
  isXeroRateLimitCooldownActive,
} from "@/lib/integrations/xero/settings-store"
import {
  isXeroRateLimitError,
  sleep,
  XERO_MAX_INLINE_WAIT_MS,
  XERO_RATE_LIMIT_USER_MESSAGE,
} from "@/lib/integrations/xero/rate-limit"
import { syncPackageCatalogToWix } from "@/lib/integrations/wix/catalog-sync"
import { createWixProductForPackage } from "@/lib/integrations/wix/create-product"
import { isNativePlatformMode } from "@/lib/platform/runtime-mode"
import {
  INVOICE_CREATE_EVENT,
  INVOICE_CREATE_PER_BATCH,
  OUTBOX_BATCH_SIZE,
  isInvoiceCreateEvent,
  mergePrioritizedOutboxBatch,
  sortOutboxJobsForProcessing,
} from "@/lib/integrations/outbox-priority"

const MAX_ATTEMPTS = 8
const BATCH_SIZE = OUTBOX_BATCH_SIZE
const STALE_PROCESSING_MS = 10 * 60 * 1000
const INVOICE_STALE_PROCESSING_MS = 2 * 60 * 1000
const OUTBOX_SELECT = "id, event_type, payload, attempts, created_at"

type OutboxRow = {
  id: string
  event_type: string
  payload: Record<string, unknown>
  attempts: number
  created_at?: string
}

export type ProcessOutboxOptions = {
  /** When set (Retry Xero / new deal), process this order's invoice before the rest of the queue. */
  preferOrderId?: string
}

export type OutboxFailure = {
  event_type: string
  package_id?: string
  order_id?: string
  error: string
}

export type ProcessOutboxResult = {
  processed: number
  completed: number
  failed: number
  /** Jobs auto-completed because the target row was deleted (e.g. manual Supabase cleanup). */
  orphaned: number
  skipped: boolean
  message?: string
  failures?: OutboxFailure[]
}

/** Thrown when the outbox target no longer exists — job is completed, not retried. */
export class OutboxOrphanedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "OutboxOrphanedError"
  }
}

async function recoverStaleProcessingJobs(
  admin: NonNullable<ReturnType<typeof createAdminClient>>,
): Promise<void> {
  const { data } = await admin
    .from("integration_outbox")
    .select("id, event_type, payload, attempts, last_error, processed_at")
    .eq("status", "processing")
    .order("processed_at", { ascending: true, nullsFirst: true })
    .limit(BATCH_SIZE)

  for (const row of data ?? []) {
    const staleMs = isInvoiceCreateEvent(row.event_type)
      ? INVOICE_STALE_PROCESSING_MS
      : STALE_PROCESSING_MS
    const processedAt = row.processed_at ? Date.parse(String(row.processed_at)) : NaN
    if (Number.isFinite(processedAt) && Date.now() - processedAt < staleMs) continue

    const attempts = Number(row.attempts ?? 0)
    const message =
      typeof row.last_error === "string" && row.last_error.trim()
        ? row.last_error.slice(0, 2000)
        : "Sync job timed out while processing."
    const terminal = attempts >= MAX_ATTEMPTS && !isXeroRateLimitError(message)

    await admin
      .from("integration_outbox")
      .update({
        status: terminal ? "failed" : "pending",
        last_error: message,
        processed_at: terminal ? new Date().toISOString() : null,
      })
      .eq("id", row.id)
      .eq("status", "processing")

    const payload = row.payload as Record<string, unknown> | null
    const packageId = typeof payload?.package_id === "string" ? payload.package_id : null
    if (terminal && packageId && row.event_type === "product.upsert") {
      await admin
        .from("packages")
        .update({
          integration_sync_status: "failed",
          integration_sync_error: message.slice(0, 500),
        })
        .eq("id", packageId)
    }
  }
}

async function requeueRateLimitedInvoiceJobs(
  admin: NonNullable<ReturnType<typeof createAdminClient>>,
): Promise<void> {
  const { data } = await admin
    .from("integration_outbox")
    .select("id, last_error, payload")
    .eq("event_type", "invoice.create")
    .eq("status", "failed")
    .limit(50)

  for (const row of data ?? []) {
    if (!isXeroRateLimitError(typeof row.last_error === "string" ? row.last_error : "")) continue
    const payload = row.payload as Record<string, unknown> | null
    const orderId = typeof payload?.order_id === "string" ? payload.order_id : null
    if (orderId) {
      const invoiceId = typeof payload?.invoice_id === "string" ? payload.invoice_id : null
      const invoiceQuery = admin.from("invoices").select("xero_invoice_id")
      const { data: invoice } = invoiceId
        ? await invoiceQuery.eq("id", invoiceId).maybeSingle()
        : await invoiceQuery.eq("order_id", orderId).limit(1).maybeSingle()
      if (invoice?.xero_invoice_id) {
        await admin
          .from("integration_outbox")
          .update({
            status: "completed",
            last_error: null,
            processed_at: new Date().toISOString(),
          })
          .eq("id", row.id)
          .eq("status", "failed")
        continue
      }
      const pendingUpdate = admin
        .from("invoices")
        .update({
          xero_sync_status: "pending",
          xero_sync_error: null,
        })
      if (invoiceId) await pendingUpdate.eq("id", invoiceId)
      else await pendingUpdate.eq("order_id", orderId)
    }
    await admin
      .from("integration_outbox")
      .update({
        status: "pending",
        attempts: 0,
        last_error: null,
        processed_at: null,
      })
      .eq("id", row.id)
      .eq("status", "failed")
  }
}

function applySalesforceApiCooldownFilter(rows: OutboxRow[], apiCooldown: boolean): OutboxRow[] {
  if (!apiCooldown) return rows
  return rows.filter(
    (row) =>
      row.event_type !== "product.upsert" &&
      row.event_type !== "inventory.snapshot" &&
      row.event_type !== "order.placed" &&
      row.event_type !== "order.outcome",
  )
}

async function loadPendingOutboxBatch(
  admin: NonNullable<ReturnType<typeof createAdminClient>>,
  input: {
    xeroCooldown: boolean
    apiCooldown: boolean
    preferOrderId?: string
    pauseInvoices: boolean
  },
): Promise<{ rows: OutboxRow[]; error: string | null }> {
  const skipInvoices = input.xeroCooldown || input.pauseInvoices

  if (input.preferOrderId) {
    const { data, error } = await admin
      .from("integration_outbox")
      .select(OUTBOX_SELECT)
      .eq("status", "pending")
      .filter("payload->>order_id", "eq", input.preferOrderId)
      .order("created_at", { ascending: true })
      .limit(BATCH_SIZE)
    if (error) return { rows: [], error: error.message }
    const sorted = sortOutboxJobsForProcessing((data ?? []) as OutboxRow[])
    const rows = skipInvoices ? sorted.filter((row) => !isInvoiceCreateEvent(row.event_type)) : sorted
    return { rows: applySalesforceApiCooldownFilter(rows, input.apiCooldown), error: null }
  }

  let invoices: OutboxRow[] = []
  if (!skipInvoices) {
    const { data, error } = await admin
      .from("integration_outbox")
      .select(OUTBOX_SELECT)
      .eq("status", "pending")
      .eq("event_type", INVOICE_CREATE_EVENT)
      .order("created_at", { ascending: true })
      .limit(INVOICE_CREATE_PER_BATCH)
    if (error) return { rows: [], error: error.message }
    invoices = (data ?? []) as OutboxRow[]
  }

  const { data: otherRows, error: otherError } = await admin
    .from("integration_outbox")
    .select(OUTBOX_SELECT)
    .eq("status", "pending")
    .neq("event_type", INVOICE_CREATE_EVENT)
    .order("created_at", { ascending: true })
    .limit(BATCH_SIZE)
  if (otherError) return { rows: [], error: otherError.message }

  const merged = mergePrioritizedOutboxBatch({
    invoices,
    others: applySalesforceApiCooldownFilter((otherRows ?? []) as OutboxRow[], input.apiCooldown),
    limit: BATCH_SIZE,
    invoiceLimit: INVOICE_CREATE_PER_BATCH,
  })
  return { rows: merged, error: null }
}

async function maybeWaitForShortXeroCooldown(preferOrderId?: string): Promise<boolean> {
  let xeroCooldown = false
  try {
    xeroCooldown = await isXeroRateLimitCooldownActive()
  } catch {
    return false
  }
  if (!xeroCooldown || !preferOrderId) return xeroCooldown

  try {
    const until = await getXeroRateLimitCooldownUntilMs()
    const waitMs = until ? until - Date.now() : 0
    if (waitMs > 0 && waitMs <= XERO_MAX_INLINE_WAIT_MS) {
      await sleep(waitMs)
      return await isXeroRateLimitCooldownActive()
    }
  } catch {
    return xeroCooldown
  }
  return xeroCooldown
}

async function assertOrderExistsForOutbox(orderId: string): Promise<void> {
  const admin = createAdminClient()
  if (!admin) throw new Error("Service role not configured.")
  const { data, error } = await admin.from("orders").select("id").eq("id", orderId).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) {
    throw new OutboxOrphanedError(`Order ${orderId} no longer exists — skipping sync job.`)
  }
}

async function assertPackageExistsForOutbox(packageId: string): Promise<void> {
  const admin = createAdminClient()
  if (!admin) throw new Error("Service role not configured.")
  const { data, error } = await admin.from("packages").select("id").eq("id", packageId).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) {
    throw new OutboxOrphanedError(`Package ${packageId} no longer exists — skipping sync job.`)
  }
}

export async function processIntegrationOutbox(
  options: ProcessOutboxOptions = {},
): Promise<ProcessOutboxResult> {
  const admin = createAdminClient()
  if (!admin) {
    return { processed: 0, completed: 0, failed: 0, orphaned: 0, skipped: true, message: "Service role not configured." }
  }

  await recoverStaleProcessingJobs(admin)
  await requeueRateLimitedInvoiceJobs(admin)

  // When Salesforce daily API limit was hit recently, defer SF outbox jobs so retries
  // do not keep burning the remaining quota (and re-writing TotalRequests errors).
  let apiCooldown = false
  if (!isNativePlatformMode()) {
    try {
      const { getIntegrationSetting } = await import(
        "@/lib/integrations/salesforce/settings-store"
      )
      const until = await getIntegrationSetting("salesforce_api_limit_cooldown_until")
      if (until) {
        const t = new Date(until).getTime()
        apiCooldown = Number.isFinite(t) && t > Date.now()
      }
    } catch {
      apiCooldown = false
    }
  }

  let xeroCooldown = await maybeWaitForShortXeroCooldown(options.preferOrderId)
  let pauseInvoices = xeroCooldown || isXeroProcessBudgetExhausted()

  const { rows, error } = await loadPendingOutboxBatch(admin, {
    xeroCooldown,
    apiCooldown,
    preferOrderId: options.preferOrderId,
    pauseInvoices,
  })

  if (error) {
    return { processed: 0, completed: 0, failed: 0, orphaned: 0, skipped: true, message: error }
  }

  const pending = rows
  if (pending.length === 0) {
    return {
      processed: 0,
      completed: 0,
      failed: 0,
      orphaned: 0,
      skipped: apiCooldown || xeroCooldown || pauseInvoices,
      message: xeroCooldown
        ? "Xero rate limit cooldown — deferred invoice sync jobs."
        : pauseInvoices
          ? "Xero call budget — deferred remaining invoice sync jobs."
          : apiCooldown
            ? "Salesforce API limit cooldown — deferred Salesforce sync queue jobs."
            : undefined,
    }
  }

  let completed = 0
  let failed = 0
  let orphaned = 0
  const failures: OutboxFailure[] = []

  for (const row of pending) {
    if (isInvoiceCreateEvent(row.event_type)) {
      if (xeroCooldown || pauseInvoices || isXeroProcessBudgetExhausted()) {
        pauseInvoices = true
        continue
      }
    }

    const { data: claimed } = await admin
      .from("integration_outbox")
      .update({ status: "processing", attempts: row.attempts + 1, processed_at: new Date().toISOString() })
      .eq("id", row.id)
      .eq("status", "pending")
      .select("id")
      .maybeSingle()

    if (!claimed) continue

    try {
      await handleOutboxEvent(row)
      await admin
        .from("integration_outbox")
        .update({ status: "completed", processed_at: new Date().toISOString(), last_error: null })
        .eq("id", row.id)
      completed++
      if (isInvoiceCreateEvent(row.event_type) && isXeroProcessBudgetExhausted()) {
        pauseInvoices = true
      }
    } catch (e) {
      if (e instanceof OutboxOrphanedError) {
        await admin
          .from("integration_outbox")
          .update({
            status: "completed",
            processed_at: new Date().toISOString(),
            last_error: e.message.slice(0, 2000),
          })
          .eq("id", row.id)
        orphaned++
        continue
      }

      const msg = e instanceof Error ? e.message : String(e)
      const rateLimited = isInvoiceCreateEvent(row.event_type) && isXeroRateLimitError(e)
      if (rateLimited) {
        xeroCooldown = true
        pauseInvoices = true
      }
      failed++
      failures.push({
        event_type: row.event_type,
        package_id:
          typeof row.payload.package_id === "string" ? row.payload.package_id : undefined,
        order_id: typeof row.payload.order_id === "string" ? row.payload.order_id : undefined,
        error: msg.slice(0, 1500),
      })
      const attempts = row.attempts + 1
      const { isSalesforceApiLimitError, isSalesforceSupplierIdTypeError } = await import(
        "@/lib/integrations/salesforce/format-error"
      )
      // Do not retry API-limit or permanent Supplier Lookup mismatches — each retry burns quota.
      // Xero 429s stay pending (attempts not consumed) until the shared cooldown expires.
      const terminal =
        !rateLimited &&
        (attempts >= MAX_ATTEMPTS ||
          isSalesforceApiLimitError(e) ||
          isSalesforceSupplierIdTypeError(e))

      await admin
        .from("integration_outbox")
        .update({
          status: terminal ? "failed" : "pending",
          ...(rateLimited ? { attempts: row.attempts } : {}),
          last_error: msg.slice(0, 2000),
          processed_at: terminal ? new Date().toISOString() : null,
        })
        .eq("id", row.id)

      const packageId = typeof row.payload.package_id === "string" ? row.payload.package_id : null
      if (packageId && row.event_type === "product.upsert") {
        await admin
          .from("packages")
          .update({
            integration_sync_status: "failed",
            integration_sync_error: msg.slice(0, 500),
          })
          .eq("id", packageId)
      }

      const orderId = typeof row.payload.order_id === "string" ? row.payload.order_id : null
      if (orderId && row.event_type === "order.placed") {
        // Supplier Lookup mismatch: Opportunity may already exist — mark synced so Clear/cron
        // do not keep re-POSTing the same bad Supplier value.
        if (isSalesforceSupplierIdTypeError(e)) {
          await admin
            .from("orders")
            .update({
              salesforce_sync_status: "synced",
              salesforce_line_item_status: "synced",
              salesforce_sync_error: null,
            })
            .eq("id", orderId)
        } else {
          await admin
            .from("orders")
            .update({
              salesforce_sync_status: "failed",
              salesforce_sync_error: msg.slice(0, 1000),
            })
            .eq("id", orderId)
        }
      }
      if (orderId && row.event_type === "order.outcome") {
        await admin
          .from("orders")
          .update({ salesforce_sync_error: msg.slice(0, 1000) })
          .eq("id", orderId)
      }
      if (orderId && row.event_type === "invoice.create") {
        const invoiceId = typeof row.payload.invoice_id === "string" ? row.payload.invoice_id : null
        const failedUpdate = admin
          .from("invoices")
          .update({
            xero_sync_status: rateLimited ? "pending" : "failed",
            xero_sync_error: rateLimited ? XERO_RATE_LIMIT_USER_MESSAGE : msg.slice(0, 500),
          })
        if (invoiceId) await failedUpdate.eq("id", invoiceId)
        else await failedUpdate.eq("order_id", orderId)
      }
    }
  }

  return {
    processed: pending.length,
    completed,
    failed,
    orphaned,
    skipped: xeroCooldown || pauseInvoices,
    message: xeroCooldown
      ? "Xero rate limit cooldown — deferred remaining invoice sync jobs."
      : pauseInvoices
        ? "Xero call budget — deferred remaining invoice sync jobs."
        : undefined,
    failures,
  }
}

async function handleOutboxEvent(row: OutboxRow): Promise<void> {
  switch (row.event_type) {
    case "product.upsert":
    case "inventory.snapshot": {
      const packageId = String(row.payload.package_id ?? "")
      if (!packageId) throw new Error("Outbox payload missing package_id.")
      await assertPackageExistsForOutbox(packageId)

      if (isNativePlatformMode()) {
        let wix = await syncPackageCatalogToWix(packageId)
        const admin = createAdminClient()
        if (wix.skipped.some((message) => message.includes("No Wix channel_listings"))) {
          const { data: pkg } = await admin
            ?.from("packages")
            .select("sell_on_wix, is_hidden")
            .eq("id", packageId)
            .maybeSingle() ?? { data: null }
          if (pkg?.sell_on_wix && !pkg.is_hidden) {
            await createWixProductForPackage(packageId)
            wix = { ok: true, updated: 1, skipped: [], errors: [] }
          }
        }
        if (wix.errors.length > 0) {
          throw new Error(`Wix catalog sync failed: ${wix.errors.join("; ")}`)
        }
        await admin
          ?.from("packages")
          .update({
            integration_sync_status: "synced",
            integration_synced_at: new Date().toISOString(),
            integration_sync_error: null,
          })
          .eq("id", packageId)
        return
      }

      if (row.event_type === "product.upsert" && row.payload.trigger === "salesforce.closed_won") {
        const admin = createAdminClient()
        await admin
          ?.from("packages")
          .update({ integration_sync_status: "synced", integration_sync_error: null })
          .eq("id", packageId)
          .eq("integration_sync_status", "pending")
        return
      }
      if (!isSalesforceConfigured()) throw new Error("Salesforce env vars not set.")
      const sf = await getSalesforceConnectionStatus()
      if (!sf.connected) throw new Error("Salesforce not connected.")
      await syncPackageToSalesforce(packageId)
      return
    }
    case "order.placed": {
      const orderId = String(row.payload.order_id ?? "")
      if (!orderId) throw new Error("Outbox payload missing order_id.")
      await assertOrderExistsForOutbox(orderId)

      if (isNativePlatformMode()) {
        const admin = createAdminClient()
        await admin
          ?.from("orders")
          .update({
            salesforce_sync_status: "skipped",
            salesforce_sync_error: null,
          })
          .eq("id", orderId)
        return
      }

      if (!isSalesforceConfigured()) throw new Error("Salesforce env vars not set.")
      const sf = await getSalesforceConnectionStatus()
      if (!sf.connected) throw new Error("Salesforce not connected.")
      await syncOrderToSalesforce(orderId)
      return
    }
    case "order.outcome": {
      const orderId = String(row.payload.order_id ?? "")
      if (!orderId) throw new Error("Outbox payload missing order_id.")
      await assertOrderExistsForOutbox(orderId)

      if (isNativePlatformMode()) {
        const admin = createAdminClient()
        await admin
          ?.from("orders")
          .update({
            salesforce_sync_status: "skipped",
            salesforce_sync_error: null,
          })
          .eq("id", orderId)
        return
      }

      if (!isSalesforceConfigured()) throw new Error("Salesforce env vars not set.")
      const sf = await getSalesforceConnectionStatus()
      if (!sf.connected) throw new Error("Salesforce not connected.")
      const outcome = row.payload.outcome === "lost" ? "lost" : "won"
      const result = await syncOpportunityOutcomeForOrder(orderId, outcome)
      if (!result.ok) {
        if (result.message.includes("not found") || result.message.includes("no Salesforce Opportunity")) {
          throw new OutboxOrphanedError(result.message)
        }
        throw new Error(result.message)
      }
      return
    }
    case "invoice.create": {
      if (!isXeroConfigured()) throw new Error("Xero env vars not set.")
      const xero = await getXeroConnectionStatus()
      if (!xero.connected) throw new Error("Xero not connected. Open Admin → Integrations → Xero → Connect.")
      const orderId = String(row.payload.order_id ?? "")
      if (!orderId) throw new Error("Outbox payload missing order_id.")
      await assertOrderExistsForOutbox(orderId)
      const replaceKey =
        typeof row.payload.replace_key === "string" && row.payload.replace_key
          ? row.payload.replace_key
          : undefined
      const invoiceId =
        typeof row.payload.invoice_id === "string" && row.payload.invoice_id
          ? row.payload.invoice_id
          : undefined
      await createXeroInvoiceForOrder(orderId, {
        ...(replaceKey ? { replaceKey } : {}),
        ...(invoiceId ? { invoiceId } : {}),
        ...(row.payload.skip_email === true ? { skipEmail: true } : {}),
        ...(row.payload.preserve_deal_stage === true ? { preserveDealStage: true } : {}),
        ...(row.payload.allow_prepaid === true ? { allowPrepaid: true } : {}),
        ...(row.payload.mark_crm_paid === true ? { markCrmPaid: true } : {}),
      })
      return
    }
    default:
      throw new Error(`Unknown outbox event type: ${row.event_type}`)
  }
}
