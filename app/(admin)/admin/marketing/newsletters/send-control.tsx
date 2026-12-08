"use client"

import { useEffect, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Pause, Play, Send } from "lucide-react"
import { toast } from "sonner"
import {
  resumeMarketingNewsletterSending,
  startMarketingNewsletterSending,
  stopMarketingNewsletterSending,
} from "@/app/(admin)/admin/marketing/actions"
import { newsletterSendControl } from "@/lib/crm/marketing-newsletter-status"
import { cn } from "@/lib/utils"

const REFRESH_MS = 10_000

/** Refresh server data while a send is running so progress moves on its own. */
export function useRefreshWhileSending(active: boolean) {
  const router = useRouter()
  useEffect(() => {
    if (!active) return
    const timer = window.setInterval(() => router.refresh(), REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [active, router])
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
