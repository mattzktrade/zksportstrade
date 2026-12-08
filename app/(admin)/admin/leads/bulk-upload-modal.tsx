"use client"

import { useRef, useState, useTransition } from "react"
import { Download, Upload, X } from "lucide-react"
import { toast } from "sonner"
import {
  applyAccountBulkUpload,
  previewAccountBulkUpload,
} from "@/app/(admin)/admin/leads/bulk-upload-actions"
import { AccountKindPills } from "@/components/admin/account-kind-pills"
import { StatusPill } from "@/components/admin/admin-page-kit"
import type { AdminRaceOption } from "@/lib/admin/queries"
import type { BulkImportPlan, BulkRowPlan } from "@/lib/crm/account-bulk-match"
import {
  ACCOUNT_BULK_MAX_ROWS,
  ACCOUNT_BULK_TEMPLATE_CSV,
} from "@/lib/crm/account-bulk-upload"
import type { AccountKind } from "@/lib/crm/account-kinds"
import {
  ACCOUNT_SOURCE_LABELS,
  type AccountSource,
  type StaffOption,
} from "@/lib/crm/lead-types"
import { PHONE_COUNTRIES } from "@/lib/crm/phone-normalise"

function downloadFile(contents: string, fileName: string) {
  const blob = new Blob([`\uFEFF${contents}`], { type: "text/csv;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

const OUTCOME_LABELS: Record<BulkRowPlan["outcome"], { label: string; tone: "green" | "blue" | "amber" | "red" }> = {
  create: { label: "New", tone: "green" },
  company: { label: "Company contact", tone: "green" },
  match: { label: "Already in CRM", tone: "blue" },
  merge: { label: "Duplicate in sheet", tone: "amber" },
  error: { label: "Not imported", tone: "red" },
}

const PHONE_COUNTRY_OPTIONS = [...PHONE_COUNTRIES]
  .filter((country, index, list) => list.findIndex((other) => other.code === country.code) === index)
  .sort((a, b) => (a.code === "AE" ? -1 : b.code === "AE" ? 1 : a.name.localeCompare(b.name)))

function rowDetail(row: BulkRowPlan): string {
  const warnings = row.warnings.filter((warning) => !warning.startsWith("No company name"))
  return [row.outcome === "create" ? "" : row.message, ...warnings].filter(Boolean).join(" ")
}

export function AccountBulkUploadModal({
  staffOptions,
  races,
  onClose,
  onImported,
}: {
  staffOptions: StaffOption[]
  races: AdminRaceOption[]
  onClose: () => void
  onImported: () => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const applyLock = useRef(false)
  const [pending, startTransition] = useTransition()
  const [file, setFile] = useState<File | null>(null)
  const [source, setSource] = useState<AccountSource>("marketing")
  const [accountTypes, setAccountTypes] = useState<AccountKind[]>([])
  const [ownerId, setOwnerId] = useState("")
  const [phoneCountry, setPhoneCountry] = useState("AE")
  const [raceId, setRaceId] = useState("")
  const [markClient, setMarkClient] = useState(false)
  const [note, setNote] = useState("")
  const [preview, setPreview] = useState<{
    counts: BulkImportPlan["counts"]
    sample: BulkRowPlan[]
    reportCsv: string
  } | null>(null)
  const [importReport, setImportReport] = useState<{ message: string; reportCsv: string } | null>(null)

  function formData(chosen: File, overrides: { phoneCountry?: string; source?: AccountSource; ownerId?: string; accountTypes?: AccountKind[] } = {}) {
    const data = new FormData()
    data.append("file", chosen)
    data.append("source", overrides.source ?? source)
    data.append("accountTypes", JSON.stringify(overrides.accountTypes ?? accountTypes))
    data.append("ownerProfileId", overrides.ownerId ?? ownerId)
    data.append("phoneCountry", overrides.phoneCountry ?? phoneCountry)
    data.append("raceId", raceId)
    data.append("markClient", markClient ? "1" : "0")
    data.append("note", note)
    return data
  }

  function runPreview(chosen: File | null, overrides: Parameters<typeof formData>[1] = {}) {
    if (!chosen) return
    setPreview(null)
    setImportReport(null)
    startTransition(async () => {
      const result = await previewAccountBulkUpload(formData(chosen, overrides))
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      setPreview(result)
      if (result.counts.errors === result.counts.total) toast.error("There are no valid rows in that file.")
    })
  }

  function chooseFile(chosen: File) {
    const name = chosen.name.toLowerCase()
    if (!name.endsWith(".csv") && !name.endsWith(".xlsx") && !name.endsWith(".xlsm") && !name.endsWith(".txt")) {
      toast.error("Upload an Excel workbook (.xlsx) or a CSV export.")
      return
    }
    setFile(chosen)
    runPreview(chosen)
  }

  function apply() {
    if (applyLock.current || !file || !preview) return
    if (preview.counts.errors === preview.counts.total) return
    applyLock.current = true
    startTransition(async () => {
      try {
        const result = await applyAccountBulkUpload(formData(file))
        if (!result.ok) {
          toast.error(result.message)
          return
        }
        if (result.failed) toast.warning(result.message)
        else toast.success(result.message)
        setImportReport({ message: result.message, reportCsv: result.reportCsv })
        setPreview(null)
        onImported()
      } finally {
        applyLock.current = false
      }
    })
  }

  const reportName = `${(file?.name ?? "accounts").replace(/\.[^.]+$/, "")}`
  const importable = preview ? preview.counts.total - preview.counts.errors : 0

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4"
      data-escape-close=""
      onClick={onClose}
    >
      <div
        className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between px-6 pt-6">
          <div>
            <h2 className="text-lg font-semibold">Bulk upload accounts</h2>
            <p className="text-sm text-slate-500">
              Import a campaign or event list as companies and contacts. People already in the CRM
              are matched by email, then phone, and updated instead of duplicated. Repeat the
              company name on each contact row to group them onto one company.
            </p>
          </div>
          <button type="button" onClick={onClose}>
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-6 py-5">
          <div className="space-y-5">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => downloadFile(ACCOUNT_BULK_TEMPLATE_CSV, "account-bulk-upload-template.csv")}
                className="flex h-10 items-center gap-1.5 rounded-md border px-4 text-sm font-medium"
              >
                <Download className="h-4 w-4" /> Download template
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="flex h-10 items-center gap-1.5 rounded-md border border-primary px-4 text-sm font-medium text-primary"
              >
                <Upload className="h-4 w-4" /> {file?.name || "Choose Excel or CSV"}
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xlsm,.csv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="hidden"
                onChange={(e) => {
                  const chosen = e.target.files?.[0]
                  if (chosen) chooseFile(chosen)
                  e.target.value = ""
                }}
              />
            </div>
            <p className="text-xs text-slate-500">
              Columns: account name, contact name (or first + last, or Name), email, phone, job
              title, account type, source, owner, notes, city, country. Rows without a company name
              are saved as a direct client using the contact name. Phones are saved with their
              country code only when the number proves it; anything uncertain is kept exactly as
              typed and flagged. Up to {ACCOUNT_BULK_MAX_ROWS.toLocaleString()} rows.
            </p>

            <div>
              <p className="mb-1 text-sm font-medium">Default type</p>
              <p className="mb-2 text-xs text-slate-500">
                Used when a row does not specify a type. Direct clients without a company name are
                always saved as Direct client.
              </p>
              <AccountKindPills
                compact
                value={accountTypes}
                onChange={(next) => {
                  setAccountTypes(next)
                  runPreview(file, { accountTypes: next })
                }}
              />
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              <label className="text-sm">
                <span className="mb-1 block font-medium">Default source</span>
                <select
                  value={source}
                  onChange={(e) => {
                    const next = e.target.value as AccountSource
                    setSource(next)
                    runPreview(file, { source: next })
                  }}
                  className="h-11 w-full rounded-md border bg-white px-3"
                >
                  {Object.entries(ACCOUNT_SOURCE_LABELS).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm">
                <span className="mb-1 block font-medium">Default owner</span>
                <select
                  value={ownerId}
                  onChange={(e) => {
                    setOwnerId(e.target.value)
                    runPreview(file, { ownerId: e.target.value })
                  }}
                  className="h-11 w-full rounded-md border bg-white px-3"
                >
                  <option value="">Unassigned — needs allocating</option>
                  {staffOptions.map((owner) => (
                    <option key={owner.id} value={owner.id}>
                      {owner.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm">
                <span className="mb-1 block font-medium">Default phone country</span>
                <select
                  value={phoneCountry}
                  onChange={(e) => {
                    setPhoneCountry(e.target.value)
                    runPreview(file, { phoneCountry: e.target.value })
                  }}
                  className="h-11 w-full rounded-md border bg-white px-3"
                >
                  <option value="">None — flag every local number</option>
                  {PHONE_COUNTRY_OPTIONS.map((country) => (
                    <option key={country.code} value={country.code}>
                      {country.name} (+{country.dial})
                    </option>
                  ))}
                </select>
                <span className="mt-1 block text-xs text-slate-500">
                  Only used for mobiles with no country code on rows with no Country.
                </span>
              </label>
            </div>

            <div className="grid gap-4 rounded-lg border border-[#eceef1] p-4 md:grid-cols-2">
              <label className="text-sm">
                <span className="mb-1 block font-medium">Tag event interest</span>
                <select
                  value={raceId}
                  onChange={(e) => setRaceId(e.target.value)}
                  className="h-11 w-full rounded-md border bg-white px-3"
                >
                  <option value="">No event tag</option>
                  {races.map((race) => (
                    <option key={race.id} value={race.id}>
                      {race.short_name || race.name} {race.season}
                    </option>
                  ))}
                </select>
                <span className="mt-1 block text-xs text-slate-500">
                  Added to every new and matched account.
                </span>
              </label>
              <label className="text-sm">
                <span className="mb-1 block font-medium">Note on every account</span>
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={500}
                  placeholder="e.g. Abu Dhabi GP 2026, racing simulator"
                  className="h-11 w-full rounded-md border bg-white px-3"
                />
              </label>
              <label className="flex items-start gap-2 text-sm md:col-span-2">
                <input
                  type="checkbox"
                  checked={markClient}
                  onChange={(e) => setMarkClient(e.target.checked)}
                  className="mt-0.5 h-4 w-4"
                />
                <span>
                  <span className="font-medium">Mark as client</span>
                  <span className="block text-xs text-slate-500">
                    For people who attended with us. Sets status to Client by hand so booking sync
                    does not move them back to Lead. Accounts already Client are left alone.
                  </span>
                </span>
              </label>
            </div>

            {importReport ? (
              <div className="flex flex-wrap items-center gap-3 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm">
                <span className="flex-1">{importReport.message}</span>
                <button
                  type="button"
                  onClick={() => downloadFile(importReport.reportCsv, `${reportName}-import-report.csv`)}
                  className="flex h-9 items-center gap-1.5 rounded-md border bg-white px-3 text-xs font-medium"
                >
                  <Download className="h-4 w-4" /> Download import report
                </button>
              </div>
            ) : null}

            {preview ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill tone="blue">{preview.counts.total} rows</StatusPill>
                  <StatusPill tone="green">{preview.counts.newAccounts} new accounts</StatusPill>
                  {preview.counts.matchedExisting ? (
                    <StatusPill tone="blue">{preview.counts.matchedExisting} already in CRM</StatusPill>
                  ) : null}
                  {preview.counts.mergedInFile ? (
                    <StatusPill tone="amber">{preview.counts.mergedInFile} duplicates in sheet</StatusPill>
                  ) : null}
                  {preview.counts.phonesToCheck ? (
                    <StatusPill tone="amber">{preview.counts.phonesToCheck} phones to check</StatusPill>
                  ) : null}
                  {preview.counts.errors ? (
                    <StatusPill tone="red">{preview.counts.errors} not importable</StatusPill>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => downloadFile(preview.reportCsv, `${reportName}-preview.csv`)}
                    className="ml-auto flex items-center gap-1 text-xs font-medium text-primary"
                  >
                    <Download className="h-3.5 w-3.5" /> Download full preview
                  </button>
                  <button
                    type="button"
                    onClick={() => runPreview(file)}
                    className="text-xs font-medium text-primary"
                  >
                    Refresh preview
                  </button>
                </div>
                <div className="overflow-x-auto rounded-lg border border-[#eceef1]">
                  <table className="w-full min-w-[900px] text-left text-[9px]">
                    <thead className="bg-[#fafbfc] text-[8px] uppercase tracking-wide text-[#92969e]">
                      <tr>
                        <th className="px-3 py-2 font-medium">Row</th>
                        <th className="px-3 py-2 font-medium">Account</th>
                        <th className="px-3 py-2 font-medium">Email</th>
                        <th className="px-3 py-2 font-medium">Phone saved as</th>
                        <th className="px-3 py-2 font-medium">Outcome</th>
                        <th className="px-3 py-2 font-medium">Detail</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {preview.sample.map((row) => {
                        const outcome = OUTCOME_LABELS[row.outcome]
                        return (
                          <tr key={row.rowNumber} className={row.outcome === "error" ? "bg-red-50/60" : ""}>
                            <td className="px-3 py-2 text-slate-400">{row.rowNumber}</td>
                            <td className="px-3 py-2 font-medium">{row.accountName || row.contactName || "—"}</td>
                            <td className="px-3 py-2">{row.email || "—"}</td>
                            <td className={`px-3 py-2 ${row.phoneStatus === "check" ? "text-amber-700" : ""}`}>
                              {row.phone || "—"}
                              {row.phoneStatus === "check" ? " (check)" : ""}
                            </td>
                            <td className="px-3 py-2">
                              <StatusPill tone={outcome.tone}>{outcome.label}</StatusPill>
                            </td>
                            <td className="px-3 py-2 text-slate-600">{rowDetail(row) || "Ready"}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                {preview.counts.total > preview.sample.length ? (
                  <p className="text-xs text-slate-500">
                    Showing the first {preview.sample.length} rows. Download the full preview to check
                    every row. The whole file is imported.
                  </p>
                ) : null}
              </div>
            ) : pending && file ? (
              <p className="text-sm text-slate-500">Checking the file against the CRM…</p>
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 justify-end gap-2 border-t border-[#eceef1] px-6 py-4">
          <button type="button" onClick={onClose} className="h-10 rounded-md border px-4 text-sm">
            {importReport ? "Close" : "Cancel"}
          </button>
          <button
            type="button"
            disabled={pending || !preview || importable === 0}
            onClick={apply}
            className="h-10 rounded-md bg-primary px-5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {pending ? "Working…" : preview ? `Import ${importable} row${importable === 1 ? "" : "s"}` : "Import"}
          </button>
        </div>
      </div>
    </div>
  )
}
