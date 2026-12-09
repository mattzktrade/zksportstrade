"use client"

import { Fragment, useMemo, useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { ChevronDown, ChevronRight, Loader2 } from "lucide-react"
import { setAgentPaddockDirectBooking } from "@/app/(admin)/actions"
import { adminPackagePath } from "@/lib/admin/package-link"
import type { AdminAgentWithStats } from "@/lib/admin/queries"
import { AdminInvoiceStatusSelect } from "@/components/admin-invoice-status-select"
import { formatMoney } from "@/lib/format/money"
import { usePersistedAdminFilters } from "@/lib/admin/use-persisted-admin-filters"
import { pageSearchProps } from "@/lib/browser/laptop-qol"

function agentLabel(agent: AdminAgentWithStats): string {
  return agent.company_name?.trim() || agent.full_name?.trim() || agent.email
}

function confirmLevelChange(agent: AdminAgentWithStats, nextAuthorised: boolean): boolean {
  const name = agentLabel(agent)
  if (nextAuthorised) {
    return window.confirm(
      `Promote ${name} to Authorised?\n\nThey will skip Paddock Club request booking and create a real booking immediately, like other packages. Only promote official authorised F1 Paddock Club agents.`,
    )
  }
  return window.confirm(
    `Move ${name} back to Standard?\n\nThey will need to request Paddock Club bookings again. Other packages stay instant.`,
  )
}

function AgentLevelSelect({
  agent,
  busy,
  onChange,
}: {
  agent: AdminAgentWithStats
  busy: boolean
  onChange: (nextAuthorised: boolean) => void
}) {
  const authorised = agent.paddock_direct_booking === true
  return (
    <span className="inline-flex items-center gap-2">
      <select
        value={authorised ? "authorised" : "standard"}
        disabled={busy}
        aria-label={`Account level for ${agentLabel(agent)}`}
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => {
          event.stopPropagation()
          onChange(event.target.value === "authorised")
        }}
        className="max-w-[140px] rounded-lg border border-border bg-background px-2 py-1.5 text-xs font-medium text-foreground disabled:opacity-50"
      >
        <option value="standard">Standard</option>
        <option value="authorised">Authorised</option>
      </select>
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" /> : null}
    </span>
  )
}

export function AgentsAdminClient({
  rows,
  initialQuery = "",
}: {
  rows: AdminAgentWithStats[]
  initialQuery?: string
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [activeId, setActiveId] = useState<string | null>(null)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [filters, setFilters] = usePersistedAdminFilters(
    "zk-admin-agents-filters-v2",
    { query: "", authorisedOnly: false },
    { override: initialQuery.trim() ? { query: initialQuery } : null },
  )
  const needle = filters.query.trim().toLowerCase()
  const filtered = useMemo(() => {
    return rows.filter((a) => {
      if (filters.authorisedOnly && a.paddock_direct_booking !== true) return false
      if (!needle) return true
      const blob = `${a.email} ${a.full_name} ${a.company_name} ${a.mobile ?? ""} ${a.orderSearchBlob}`.toLowerCase()
      return blob.includes(needle)
    })
  }, [filters.authorisedOnly, needle, rows])

  function changeLevel(agent: AdminAgentWithStats, nextAuthorised: boolean) {
    if (Boolean(agent.paddock_direct_booking) === nextAuthorised) return
    if (!confirmLevelChange(agent, nextAuthorised)) return
    setActiveId(agent.id)
    start(async () => {
      const res = await setAgentPaddockDirectBooking(agent.id, nextAuthorised)
      setActiveId(null)
      if (!res.ok) {
        toast.error(res.message)
        return
      }
      toast.success(res.message ?? "Agent level updated.")
      router.refresh()
    })
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 items-center">
        <input
          type="search"
          {...pageSearchProps}
          value={filters.query}
          onChange={(event) => setFilters((current) => ({ ...current, query: event.target.value }))}
          placeholder="Search name, company, email, order ref, or package"
          className="flex-1 min-w-[200px] max-w-md px-4 py-2 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
        />
        <label className="inline-flex items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={filters.authorisedOnly}
            onChange={(event) =>
              setFilters((current) => ({ ...current, authorisedOnly: event.target.checked }))
            }
            className="rounded border-border"
          />
          Authorised only
        </label>
        {needle || filters.authorisedOnly ? (
          <button
            type="button"
            onClick={() => setFilters({ query: "", authorisedOnly: false })}
            className="text-sm text-muted-foreground hover:text-foreground"
          >
            Clear
          </button>
        ) : null}
      </div>

      {filtered.length === 0 ? (
        <p className="text-sm text-muted-foreground">No agents match that search.</p>
      ) : (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
      <div className="hidden overflow-x-auto md:block">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <th className="p-3 font-medium w-10" aria-label="Expand" />
            <th className="p-3 font-medium">Company</th>
            <th className="p-3 font-medium">Contact</th>
            <th className="p-3 font-medium">Mobile</th>
            <th className="p-3 font-medium">Email</th>
            <th className="p-3 font-medium">Level</th>
            <th className="p-3 font-medium text-right tabular-nums">Orders</th>
            <th className="p-3 font-medium text-right tabular-nums">Unpaid inv.</th>
            <th className="p-3 font-medium min-w-[140px]">Net sales</th>
            <th className="p-3 font-medium whitespace-nowrap">Joined</th>
          </tr>
        </thead>
        <tbody>
          {filtered.map((a) => {
            const open = expandedId === a.id
            return (
              <Fragment key={a.id}>
                <tr className="border-b border-border last:border-0 hover:bg-muted/20">
                  <td className="p-2 align-middle">
                    <button
                      type="button"
                      onClick={() => setExpandedId(open ? null : a.id)}
                      className="p-1.5 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                      aria-expanded={open}
                      aria-label={open ? "Collapse order detail" : "Expand order detail"}
                    >
                      {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                    </button>
                  </td>
                  <td className="p-3 font-medium text-foreground">{a.company_name || "—"}</td>
                  <td className="p-3 text-muted-foreground">{a.full_name || "—"}</td>
                  <td className="p-3 text-muted-foreground whitespace-nowrap">{a.mobile?.trim() || "—"}</td>
                  <td className="p-3 text-muted-foreground">{a.email}</td>
                  <td className="p-3">
                    <AgentLevelSelect
                      agent={a}
                      busy={pending && activeId === a.id}
                      onChange={(next) => changeLevel(a, next)}
                    />
                  </td>
                  <td className="p-3 text-right tabular-nums font-medium text-foreground">{a.orderCount}</td>
                  <td className="p-3 text-right tabular-nums">
                    {a.outstandingInvoiceCount > 0 ? (
                      <span className="font-semibold text-amber-800 dark:text-amber-200">{a.outstandingInvoiceCount}</span>
                    ) : (
                      <span className="text-muted-foreground">0</span>
                    )}
                  </td>
                  <td className="p-3 text-foreground text-xs sm:text-sm leading-snug">{a.revenueSummary}</td>
                  <td className="p-3 text-muted-foreground whitespace-nowrap">
                    {a.created_at ? new Date(a.created_at).toLocaleDateString() : "—"}
                  </td>
                </tr>
                {open && (
                  <tr key={`${a.id}-detail`} className="border-b border-border bg-muted/25">
                    <td colSpan={10} className="p-0">
                      <div className="px-4 py-4 sm:px-6 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-muted-foreground">
                          <p>
                            <span className="font-medium text-foreground">Recent orders</span> (up to 40, newest
                            first). Net sales exclude cancelled orders.                             Unpaid counts bookings that are not yet{" "}
                            <span className="font-medium">paid</span> (confirmed or awaiting payment).
                            Agents see the same payment status on My Bookings.
                          </p>
                          <Link href="/admin/orders" className="text-primary font-medium hover:underline shrink-0">
                            View all orders
                          </Link>
                        </div>
                        {a.recentOrders.length === 0 ? (
                          <p className="text-sm text-muted-foreground py-2">No orders for this agent yet.</p>
                        ) : (
                          <div className="overflow-x-auto rounded-lg border border-border bg-card">
                            <table className="w-full text-xs sm:text-sm">
                              <thead>
                                <tr className="border-b border-border bg-muted/50 text-left text-[10px] uppercase tracking-wide text-muted-foreground">
                                  <th className="px-3 py-2 font-medium">Reference</th>
                                  <th className="px-3 py-2 font-medium">Date</th>
                                  <th className="px-3 py-2 font-medium">Package</th>
                                  <th className="px-3 py-2 font-medium text-right">Total</th>
                                  <th className="px-3 py-2 font-medium">Payment</th>
                                </tr>
                              </thead>
                              <tbody>
                                {a.recentOrders.map((o) => (
                                  <tr key={o.orderId} className="border-b border-border last:border-0">
                                    <td className="px-3 py-2 font-mono text-[11px] sm:text-xs">{o.reference}</td>
                                    <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">
                                      {new Date(o.createdAt).toLocaleString()}
                                    </td>
                                    <td className="px-3 py-2">
                                      <Link
                                        href={adminPackagePath(o.packageId, "orders")}
                                        className="font-medium text-foreground hover:text-primary hover:underline"
                                      >
                                        {o.packageName}
                                      </Link>
                                      <p className="text-[11px] text-muted-foreground">{o.circuit}</p>
                                    </td>
                                    <td className="px-3 py-2 text-right tabular-nums font-medium">
                                      {formatMoney(o.currency, o.totalAmount)}
                                    </td>
                                    <td className="px-3 py-2">
                                      <AdminInvoiceStatusSelect
                                        key={`${o.invoiceId ?? ""}-${o.invoiceStatus ?? ""}`}
                                        invoiceId={o.invoiceId}
                                        initialStatus={o.invoiceStatus}
                                      />
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
      </div>
      <div className="divide-y divide-border md:hidden">
        {filtered.map((a) => {
          const open = expandedId === a.id
          return (
            <div key={a.id} className="p-4 space-y-2">
              <button
                type="button"
                onClick={() => setExpandedId(open ? null : a.id)}
                className="flex w-full items-start justify-between gap-3 text-left"
              >
                <div className="min-w-0">
                  <p className="font-medium text-foreground">{a.company_name || "—"}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{a.full_name || a.email}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">{a.email}</p>
                </div>
                <div className="shrink-0 text-right text-xs">
                  <p className="font-semibold">{a.orderCount} orders</p>
                  {a.outstandingInvoiceCount > 0 ? (
                    <p className="mt-0.5 font-semibold text-amber-800">{a.outstandingInvoiceCount} unpaid</p>
                  ) : null}
                </div>
              </button>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">{a.revenueSummary}</p>
                <AgentLevelSelect
                  agent={a}
                  busy={pending && activeId === a.id}
                  onChange={(next) => changeLevel(a, next)}
                />
              </div>
              {open ? (
                <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
                  {a.recentOrders.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No orders for this agent yet.</p>
                  ) : (
                    a.recentOrders.slice(0, 8).map((o) => (
                      <div key={o.orderId} className="flex items-start justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="font-mono font-medium">{o.reference}</p>
                          <p className="text-muted-foreground">{o.packageName}</p>
                        </div>
                        <p className="shrink-0 font-medium">{formatMoney(o.currency, o.totalAmount)}</p>
                      </div>
                    ))
                  )}
                  <Link href="/admin/orders" className="inline-block text-xs font-medium text-primary">View all orders</Link>
                </div>
              ) : null}
            </div>
          )
        })}
      </div>
    </div>
      )}
    </div>
  )
}
