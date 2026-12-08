"use client"

import { useEffect, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Pause, Play, Send } from "lucide-react"
import { toast } from "sonner"
import type { NewsletterSendProgress } from "@/lib/crm/marketing-newsletter-stats"
import {
  getNewsletterSendProgress,
  resumeMarketingNewsletterSending,
  startMarketingNewsletterSending,
  stopMarketingNewsletterSending,
} from "@/app/(admin)/admin/marketing/actions"
import { newsletterSendControl } from "@/lib/crm/marketing-newsletter-status"
import { cn } from "@/lib/utils"

const REFRESH_MS = 10_000

/**
 * Poll send counts while newsletters are sending so progress moves on its own.
 * Only re-renders the page once a send stops or finishes.
 */
export function useLiveNewsletterProgress(sendingIds: string[]): Map<string, NewsletterSendProgress> {
  const router = useRouter()
  const [live, setLive] = useState<Map<string, NewsletterSendProgress>>(() => new Map())
  const key = [...sendingIds].sort().join(",")
  useEffect(() => {
    if (!key) return
    const ids = key.split(",")
    let cancelled = false
    let inFlight = false
    const timer = window.setInterval(async () => {
      if (inFlight || document.hidden) return
      inFlight = true
      try {
        const rows = await getNewsletterSendProgress({ newsletterIds: ids })
        if (cancelled) return
        setLive(new Map(rows.map((row) => [row.id, row])))
        if (rows.some((row) => newsletterSendControl(row.status) !== "stop")) router.refresh()
      } catch {
        /* next tick retries */
      } finally {
        inFlight = false
      }
    }, REFRESH_MS)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [key, router])
  return live
}

export function NewsletterSendButton({
  newsletterId,
  name,
  status,
  ignoreFrequencyCap,
  confirmText,
  beforeStart,
  size = "md",
}: {
  newsletterId: string
  name: string
  status: string
  ignoreFrequencyCap?: boolean
  /** Shown in the browser confirm before starting. */
  confirmText?: string
  /** Runs before Start (for example, save the draft). Return false to cancel. */
  beforeStart?: () => Promise<boolean>
  size?: "sm" | "md"
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const control = newsletterSendControl(status)
  if (control === "none") return null

  const base =
    size === "sm"
      ? "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-semibold disabled:opacity-50"
      : "inline-flex h-10 items-center gap-2 rounded-md px-4 text-[13px] font-semibold disabled:opacity-50"
  const icon = size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4"

  function run(action: () => Promise<{ ok: boolean; message: string }>) {
    start(async () => {
      const result = await action()
      result.ok ? toast.success(result.message) : toast.error(result.message)
      router.refresh()
    })
  }

  if (control === "stop") {
    return (
      <button
        type="button"
        disabled={pending}
        className={cn(base, "border border-slate-300 bg-white text-slate-900 hover:bg-slate-50")}
        onClick={() => run(() => stopMarketingNewsletterSending({ newsletterId }))}
      >
        <Pause className={icon} />
        {pending ? "Stopping…" : "Stop sending"}
      </button>
    )
  }

  if (control === "resume") {
    return (
      <button
        type="button"
        disabled={pending}
        className={cn(base, "bg-primary text-white hover:bg-primary/90")}
        onClick={() => run(() => resumeMarketingNewsletterSending({ newsletterId }))}
      >
        <Play className={icon} />
        {pending ? "Resuming…" : "Resume sending"}
      </button>
    )
  }

  return (
    <button
      type="button"
      disabled={pending}
      className={cn(base, "bg-primary text-white hover:bg-primary/90")}
      onClick={() => {
        const text = confirmText ?? `Start sending “${name}” to its audience now? You can stop at any time.`
        if (!window.confirm(text)) return
        run(async () => {
          if (beforeStart && !(await beforeStart())) {
            return { ok: false, message: "Save failed — nothing was sent." }
          }
          return startMarketingNewsletterSending({ newsletterId, ignoreFrequencyCap })
        })
      }}
    >
      <Send className={icon} />
      {pending ? "Starting…" : "Start sending"}
    </button>
  )
}
