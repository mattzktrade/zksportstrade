"use client"

import { useMemo, useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Search, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { deleteMarketingNewsletter } from "@/app/(admin)/admin/marketing/actions"
import { StatusPill } from "@/components/admin/admin-page-kit"
import { pageSearchProps } from "@/lib/browser/laptop-qol"
import type { MarketingNewsletterListRow } from "@/lib/crm/marketing-newsletters-store"
import { newsletterSendControl, newsletterStatusLabel } from "@/lib/crm/marketing-newsletter-status"
import { NewsletterSendButton, useLiveNewsletterProgress } from "./send-control"
import { cn } from "@/lib/utils"

const STATUS_OPTIONS = [
  { value: "", label: "All statuses" },
  { value: "draft", label: "Draft" },
  { value: "scheduled", label: "Scheduled" },
  { value: "sending", label: "Sending" },
  { value: "paused", label: "Paused" },
  { value: "sent", label: "Sent" },
  { value: "cancelled", label: "Cancelled" },
] as const

function statusTone(status: string): "green" | "amber" | "red" | "blue" | "gray" {
  switch (status) {
    case "sent":
      return "green"
    case "scheduled":
    case "sending":
      return "blue"
    case "cancelled":
      return "red"
    case "paused":
    case "draft":
      return "amber"
    default:
      return "gray"
  }
}

function matchesQuery(row: MarketingNewsletterListRow, query: string): boolean {
  if (!query) return true
  const haystack = [row.name, row.subject, row.audienceName ?? "", row.status].join(" ").toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((token) => haystack.includes(token))
}

export function NewslettersClient({ rows: serverRows }: { rows: MarketingNewsletterListRow[] }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [query, setQuery] = useState("")
  const [statusFilter, setStatusFilter] = useState("")
  const [audienceFilter, setAudienceFilter] = useState("")
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const live = useLiveNewsletterProgress(
    serverRows.filter((row) => newsletterSendControl(row.status) === "stop").map((row) => row.id),
  )
  const rows = useMemo(
    () =>
      serverRows.map((row) => {
        const progress = newsletterSendControl(row.status) === "stop" ? live.get(row.id) : undefined
        return progress
          ? { ...row, sent: progress.sent, pending: progress.pending, failed: progress.failed, clicks: progress.clicks }
          : row
      }),
    [serverRows, live],
  )

  const audiences = useMemo(() => {
    const map = new Map<string, string>()
    for (const row of rows) {
      if (row.audienceId && row.audienceName) map.set(row.audienceId, row.audienceName)
    }
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]))
  }, [rows])

  const filtered = useMemo(() => {
    return rows.filter((row) => {
      if (statusFilter && row.status !== statusFilter) return false
      if (audienceFilter === "__none__" && row.audienceId) return false
      if (audienceFilter && audienceFilter !== "__none__" && row.audienceId !== audienceFilter) return false
      return matchesQuery(row, query.trim())
    })
  }, [rows, statusFilter, audienceFilter, query])

  function onDelete(row: MarketingNewsletterListRow) {
    const sentNote =
      row.sent > 0
        ? ` This was sent to ${row.sent} ${row.sent === 1 ? "person" : "people"}; send history will be removed.`
        : ""
    if (!window.confirm(`Delete “${row.name}”?${sentNote}`)) return
    setDeletingId(row.id)
    start(async () => {
      const result = await deleteMarketingNewsletter({ id: row.id })
      setDeletingId(null)
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      toast.success(result.message)
      router.refresh()
    })
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative min-w-0 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            {...pageSearchProps}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search name, subject or audience…"
            className="h-9 w-full rounded-md border bg-white pl-9 pr-3 text-[12px] outline-none focus:border-primary/50"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          className="h-9 rounded-md border bg-white px-3 text-[12px]"
        >
          {STATUS_OPTIONS.map((option) => (
            <option key={option.value || "all"} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <select
          value={audienceFilter}
          onChange={(event) => setAudienceFilter(event.target.value)}
          className="h-9 min-w-0 rounded-md border bg-white px-3 text-[12px] sm:max-w-[240px]"
        >
          <option value="">All audiences</option>
          <option value="__none__">No audience</option>
          {audiences.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <p className="text-[11px] text-muted-foreground sm:ml-auto">
          {filtered.length === rows.length
            ? `${rows.length} ${rows.length === 1 ? "newsletter" : "newsletters"}`
            : `${filtered.length} of ${rows.length}`}
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full min-w-[720px] text-[12px]">
          <thead className="text-[11px] text-muted-foreground">
            <tr>
              <th className="p-3 text-left font-medium">Name</th>
              <th className="p-3 text-left font-medium">Audience</th>
              <th className="p-3 text-left font-medium">Status</th>
              <th className="p-3 text-right font-medium">Sent</th>
              <th className="p-3 text-right font-medium">Clicks</th>
              <th className="p-3 text-right font-medium">Enquiries</th>
              <th className="p-3 text-right font-medium">Bookings</th>
              <th className="p-3 text-right font-medium">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((row) => {
              const busy = pending && deletingId === row.id
              return (
                <tr key={row.id} className="border-t">
                  <td className="p-3">
                    <Link
                      href={`/admin/marketing/newsletters/${row.id}`}
                      className="font-medium hover:underline"
                    >
                      {row.name}
                    </Link>
                    <p className="text-[11px] text-muted-foreground">{row.subject || "No subject"}</p>
                  </td>
                  <td className="p-3">{row.audienceName ?? "—"}</td>
                  <td className="p-3">
                    <StatusPill tone={statusTone(row.status)}>{newsletterStatusLabel(row.status)}</StatusPill>
                  </td>
                  <td className="p-3 text-right tabular-nums">
                    {row.pending > 0 ? `${row.sent} / ${row.sent + row.pending + row.failed}` : row.sent}
                  </td>
                  <td className="p-3 text-right tabular-nums">{row.clicks}</td>
                  <td className="p-3 text-right tabular-nums">{row.enquiries}</td>
                  <td className="p-3 text-right tabular-nums">{row.bookings}</td>
                  <td className="whitespace-nowrap p-3 text-right">
                    <span className="mr-1 inline-block align-middle">
                      <NewsletterSendButton
                        newsletterId={row.id}
                        name={row.name}
                        status={row.status}
                        size="sm"
                      />
                    </span>
                    <button
                      type="button"
                      disabled={busy || newsletterSendControl(row.status) === "stop"}
                      title={newsletterSendControl(row.status) === "stop" ? "Stop sending before deleting" : "Delete newsletter"}
                      onClick={() => onDelete(row)}
                      className={cn(
                        "inline-flex h-8 w-8 items-center justify-center rounded-md border border-transparent text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:opacity-40",
                      )}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span className="sr-only">Delete {row.name}</span>
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {rows.length === 0 ? (
          <p className="p-6 text-center text-[13px] text-muted-foreground">No drafts yet.</p>
        ) : filtered.length === 0 ? (
          <p className="p-6 text-center text-[13px] text-muted-foreground">No newsletters match your search.</p>
        ) : null}
      </div>
    </div>
  )
}
