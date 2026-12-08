"use client"

import { useEffect, useMemo, useRef, useState, useTransition } from "react"
import { toast } from "sonner"
import { saveMarketingNewsletter, sendNewsletterTest } from "@/app/(admin)/admin/marketing/actions"
import {
  NewsletterSendButton,
  useLiveNewsletterProgress,
} from "@/app/(admin)/admin/marketing/newsletters/send-control"
import {
  newsletterProgressPercent,
  newsletterSendControl,
  newsletterStatusLabel,
} from "@/lib/crm/marketing-newsletter-status"
import {
  isBakedHeadlineHero,
  isDarkNewsletter,
  renderNewsletterHtml,
  type NewsletterBody,
} from "@/lib/crm/marketing-newsletter-html"
import type { MarketingAudienceRow } from "@/lib/crm/marketing-audiences-store"
import type { MarketingNewsletterDetail } from "@/lib/crm/marketing-newsletters-store"
import { cn } from "@/lib/utils"

export function NewsletterEditorClient({
  newsletter,
  audiences,
}: {
  newsletter: MarketingNewsletterDetail
  audiences: MarketingAudienceRow[]
}) {
  const [pending, start] = useTransition()
  const [name, setName] = useState(newsletter.name)
  const [subject, setSubject] = useState(newsletter.subject)
  const [previewText, setPreviewText] = useState(newsletter.previewText)
  const [audienceId, setAudienceId] = useState(newsletter.audienceId ?? "")
  const [body, setBody] = useState<NewsletterBody>(newsletter.body)
  const [mobile, setMobile] = useState(false)
  const [ignoreCap, setIgnoreCap] = useState(newsletter.ignoreFrequencyCap)
  // Preview HTML must be built on the client only — SSR uses a different origin and
  // srcDoc iframes cannot load relative images without a matching base href.
  const [previewOrigin, setPreviewOrigin] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<"saved" | "saving" | "unsaved">("saved")
  const draftRef = useRef({ name, subject, previewText, audienceId, body })
  draftRef.current = { name, subject, previewText, audienceId, body }
  const lastSavedRef = useRef(
    JSON.stringify({
      name: newsletter.name,
      subject: newsletter.subject,
      previewText: newsletter.previewText,
      audienceId: newsletter.audienceId ?? "",
      body: newsletter.body,
    }),
  )
  const skipFirstSave = useRef(true)

  useEffect(() => {
    setPreviewOrigin(window.location.origin)
  }, [])

  function draftSnapshot() {
    const draft = draftRef.current
    return JSON.stringify({
      name: draft.name,
      subject: draft.subject,
      previewText: draft.previewText,
      audienceId: draft.audienceId,
      body: draft.body,
    })
  }

  async function persistDraft(quiet: boolean) {
    const snap = draftSnapshot()
    if (snap === lastSavedRef.current) {
      setSaveState("saved")
      return { ok: true, message: "Draft saved." }
    }
    setSaveState("saving")
    const draft = draftRef.current
    const result = await saveMarketingNewsletter({
      id: newsletter.id,
      name: draft.name,
      subject: draft.subject,
      previewText: draft.previewText,
      audienceId: draft.audienceId || null,
      body: draft.body,
      quiet,
    })
    if (result.ok) {
      lastSavedRef.current = snap
      setSaveState(draftSnapshot() === snap ? "saved" : "unsaved")
    } else {
      setSaveState("unsaved")
    }
    return result
  }

  useEffect(() => {
    if (skipFirstSave.current) {
      skipFirstSave.current = false
      return
    }
    if (draftSnapshot() === lastSavedRef.current) {
      setSaveState("saved")
      return
    }
    setSaveState("unsaved")
    const timer = window.setTimeout(() => {
      void persistDraft(true).then((result) => {
        if (!result.ok) toast.error(result.message)
      })
    }, 700)
    return () => window.clearTimeout(timer)
  }, [name, subject, previewText, audienceId, body, newsletter.id])

  useEffect(() => {
    const flush = () => {
      if (draftSnapshot() === lastSavedRef.current) return
      void persistDraft(true)
    }
    const onLeave = (event: BeforeUnloadEvent) => {
      if (draftSnapshot() === lastSavedRef.current) return
      flush()
      event.preventDefault()
      event.returnValue = ""
    }
    const onHide = () => {
      if (document.visibilityState === "hidden") flush()
    }
    window.addEventListener("beforeunload", onLeave)
    window.addEventListener("pagehide", flush)
    document.addEventListener("visibilitychange", onHide)
    return () => {
      window.removeEventListener("beforeunload", onLeave)
      window.removeEventListener("pagehide", flush)
      document.removeEventListener("visibilitychange", onHide)
    }
  }, [])

  const previewHtml = useMemo(() => {
    if (!previewOrigin) return ""
    const rendered = renderNewsletterHtml({
      body: { ...body, previewText },
      merge: { firstName: "Sam", event: "Abu Dhabi" },
      origin: previewOrigin,
      token: null,
      campaign: "preview",
      unsubscribeUrl: `${previewOrigin}/unsubscribe/marketing`,
    })
    // srcDoc documents resolve relative URLs against about:srcdoc — force our site as base.
    return rendered.html.replace(
      "<head>",
      `<head><base href="${previewOrigin}/">`,
    )
  }, [body, previewText, previewOrigin])

  const hero = body.blocks.find((block) => block.type === "hero")
  const copy = body.blocks.find((block) => block.type === "body")
  const cta = body.blocks.find((block) => block.type === "cta")
  const offer = body.blocks.find((block) => block.type === "offer")
  const events = body.blocks.find((block) => block.type === "events")
  const extraEvents = events && events.type === "events" ? events.items : []
  const dark = isDarkNewsletter(body)

  function patch<T extends NewsletterBody["blocks"][number]["type"]>(type: T, next: Partial<Extract<NewsletterBody["blocks"][number], { type: T }>>) {
    setBody((current) => ({
      ...current,
      blocks: current.blocks.map((block) => (block.type === type ? { ...block, ...next } : block)),
    }))
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-3 rounded-xl border border-border bg-card p-4">
        <label className="block text-[11px] text-muted-foreground">
          Internal name
          <input value={name} onChange={(event) => setName(event.target.value)} className="mt-1 h-8 w-full rounded-md border px-2 text-[12px]" />
        </label>
        <label className="block text-[11px] text-muted-foreground">
          Subject
          <input value={subject} onChange={(event) => setSubject(event.target.value)} className="mt-1 h-8 w-full rounded-md border px-2 text-[12px]" />
        </label>
        <label className="block text-[11px] text-muted-foreground">
          Preview text
          <input value={previewText} onChange={(event) => setPreviewText(event.target.value)} className="mt-1 h-8 w-full rounded-md border px-2 text-[12px]" />
        </label>
        <label className="block text-[11px] text-muted-foreground">
          Audience
          <select value={audienceId} onChange={(event) => setAudienceId(event.target.value)} className="mt-1 h-8 w-full rounded-md border px-2 text-[12px]">
            <option value="">Choose a group</option>
            {audiences.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </select>
        </label>
        {dark ? (
          <p className="text-[11px] text-muted-foreground">
            Option B layout — headline and kicker are in the hero image. Edit the body and button below.
          </p>
        ) : (
          <>
            <label className="block text-[11px] text-muted-foreground">
              Kicker
              <input
                value={hero && hero.type === "hero" ? hero.kicker ?? "" : ""}
                onChange={(event) => patch("hero", { kicker: event.target.value })}
                className="mt-1 h-8 w-full rounded-md border px-2 text-[12px]"
                placeholder="Abu Dhabi Grand Prix 2027"
              />
            </label>
            <label className="block text-[11px] text-muted-foreground">
              Headline
              <input
                value={hero && hero.type === "hero" ? hero.headline : ""}
                onChange={(event) => patch("hero", { headline: event.target.value })}
                className="mt-1 h-8 w-full rounded-md border px-2 text-[12px]"
              />
            </label>
            {hero && hero.type === "hero" && !hero.titleBelow && isBakedHeadlineHero(hero.imageUrl) ? (
              <p className="text-[11px] text-amber-700">
                This photo has the headline in the artwork. Paste a new Hero image URL and the kicker and headline will sit on the new picture in the same place.
              </p>
            ) : hero && hero.type === "hero" && !hero.titleBelow ? (
              <p className="text-[11px] text-muted-foreground">
                Kicker and headline stay on the photo. Change the URL to swap the picture.
              </p>
            ) : null}
          </>
        )}
        <label className="block text-[11px] text-muted-foreground">
          Hero image URL
          <input
            value={hero && hero.type === "hero" ? hero.imageUrl ?? "" : ""}
            onChange={(event) => patch("hero", { imageUrl: event.target.value })}
            onBlur={() => {
              void persistDraft(true).then((result) => {
                if (!result.ok) toast.error(result.message)
              })
            }}
            className="mt-1 h-8 w-full rounded-md border px-2 text-[12px]"
            placeholder="Catalog photo URL"
          />
        </label>
        <label className="block text-[11px] text-muted-foreground">
          Body
          <textarea
            value={copy && copy.type === "body" ? copy.text : ""}
            onChange={(event) => patch("body", { text: event.target.value })}
            rows={8}
            className="mt-1 w-full rounded-md border px-2 py-1.5 text-[12px]"
          />
        </label>
        <label className="block text-[11px] text-muted-foreground">
          Button label
          <input
            value={cta && cta.type === "cta" ? cta.label : ""}
            onChange={(event) => patch("cta", { label: event.target.value })}
            className="mt-1 h-8 w-full rounded-md border px-2 text-[12px]"
          />
        </label>
        <label className="block text-[11px] text-muted-foreground">
          Button link
          <input
            value={cta && cta.type === "cta" ? cta.href : ""}
            onChange={(event) => patch("cta", { href: event.target.value })}
            className="mt-1 h-8 w-full rounded-md border px-2 text-[12px]"
            placeholder="mailto:sales@zk-sports.com"
          />
        </label>
        {dark ? null : (
          <>
            <label className="block text-[11px] text-muted-foreground">
              Button note (italic line under CTA)
              <textarea
                value={cta && cta.type === "cta" ? cta.note ?? "" : ""}
                onChange={(event) => patch("cta", { note: event.target.value })}
                rows={2}
                className="mt-1 w-full rounded-md border px-2 py-1.5 text-[12px]"
                placeholder="Whether it's Abu Dhabi again…"
              />
            </label>
            <label className="block text-[11px] text-muted-foreground">
              Early-bird / offer (leave blank to omit)
              <textarea
                value={offer && offer.type === "offer" ? offer.text : ""}
                onChange={(event) => patch("offer", { text: event.target.value })}
                rows={3}
                className="mt-1 w-full rounded-md border px-2 py-1.5 text-[12px]"
              />
            </label>
            <p className="text-[11px] font-medium text-foreground">Other catalog events (optional)</p>
          </>
        )}
        {dark
          ? null
          : [0, 1].map((index) => {
          const item = extraEvents[index] ?? { name: "", dates: "", href: "" }
          return (
            <div key={index} className="grid gap-2 sm:grid-cols-3">
              <input
                value={item.name}
                placeholder="Event name"
                className="h-8 rounded-md border px-2 text-[12px]"
                onChange={(event) => {
                  const next = [...extraEvents]
                  next[index] = { ...item, name: event.target.value }
                  setBody((current) => {
                    const without = current.blocks.filter((block) => block.type !== "events")
                    const items = next.filter((row) => row.name.trim())
                    return {
                      ...current,
                      blocks: items.length ? [...without, { type: "events", items }] : without,
                    }
                  })
                }}
              />
              <input
                value={item.dates ?? ""}
                placeholder="Dates"
                className="h-8 rounded-md border px-2 text-[12px]"
                onChange={(event) => {
                  const next = [...extraEvents]
                  next[index] = { ...item, dates: event.target.value }
                  setBody((current) => {
                    const without = current.blocks.filter((block) => block.type !== "events")
                    const items = next.filter((row) => row.name.trim())
                    return {
                      ...current,
                      blocks: items.length ? [...without, { type: "events", items }] : without,
                    }
                  })
                }}
              />
              <input
                value={item.href ?? ""}
                placeholder="Link or mailto"
                className="h-8 rounded-md border px-2 text-[12px]"
                onChange={(event) => {
                  const next = [...extraEvents]
                  next[index] = { ...item, href: event.target.value }
                  setBody((current) => {
                    const without = current.blocks.filter((block) => block.type !== "events")
                    const items = next.filter((row) => row.name.trim())
                    return {
                      ...current,
                      blocks: items.length ? [...without, { type: "events", items }] : without,
                    }
                  })
                }}
              />
            </div>
          )
        })}
        <p className="text-[11px] text-muted-foreground">Placeholders: {"{{first_name}} {{event}} {{package}}"}</p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={pending}
            className="h-9 rounded-md border px-3 text-[12px] font-semibold"
            onClick={() =>
              start(async () => {
                const result = await persistDraft(false)
                result.ok ? toast.success(result.message) : toast.error(result.message)
              })
            }
          >
            Save draft
          </button>
          <button
            type="button"
            disabled={pending}
            className="h-9 rounded-md border px-3 text-[12px] font-semibold"
            onClick={() =>
              start(async () => {
                const saved = await persistDraft(false)
                if (!saved.ok) {
                  toast.error(saved.message)
                  return
                }
                const result = await sendNewsletterTest({ newsletterId: newsletter.id })
                result.ok ? toast.success(result.message) : toast.error(result.message)
              })
            }
          >
            Send test to me
          </button>
          <span className="text-[11px] text-muted-foreground">
            {saveState === "saving" ? "Saving…" : saveState === "unsaved" ? "Unsaved" : "Saved"}
          </span>
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex gap-2">
          <button type="button" onClick={() => setMobile(false)} className={cn("rounded-md border px-3 py-1.5 text-[12px]", !mobile && "bg-slate-900 text-white")}>
            Desktop
          </button>
          <button type="button" onClick={() => setMobile(true)} className={cn("rounded-md border px-3 py-1.5 text-[12px]", mobile && "bg-slate-900 text-white")}>
            Mobile
          </button>
        </div>
        <div className="overflow-auto rounded-xl border bg-[#f4f4f4] p-3">
          {previewOrigin ? (
            <iframe
              title="Preview"
              className={cn("mx-auto", dark ? "bg-[#eeeeee]" : "bg-white")}
              style={{ width: mobile ? 360 : dark ? 720 : 640, height: dark ? 980 : 720, border: 0 }}
              srcDoc={previewHtml}
            />
          ) : (
            <div
              className="mx-auto flex items-center justify-center bg-white text-[12px] text-muted-foreground"
              style={{ width: mobile ? 360 : 640, height: 720 }}
            >
              Loading preview…
            </div>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2 rounded-xl border p-3 text-[12px] sm:grid-cols-4">
          <Stat label="Sent" value={newsletter.sent} />
          <Stat label="Clicks" value={newsletter.clicks} />
          <Stat label="Enquiries" value={newsletter.enquiries} />
          <Stat label="Bookings" value={newsletter.bookings} />
          <Stat label="Opens" value={newsletter.opens} muted />
          <Stat label="Unsubs" value={newsletter.unsubscribes} />
          <Stat label="Skipped" value={newsletter.skipped} />
          <Stat label="Failed" value={newsletter.failed} />
        </div>
        {newsletter.attributedRevenue > 0 ? (
          <p className="text-[12px] font-medium">Attributed revenue: {newsletter.attributedRevenue.toLocaleString()}</p>
        ) : null}
        {newsletter.attributedDealIds.length > 0 ? (
          <p className="text-[11px] text-muted-foreground">
            Deals:{" "}
            {newsletter.attributedDealIds.slice(0, 6).map((id, index) => (
              <span key={id}>
                {index ? ", " : ""}
                <a className="underline" href={`/admin/deals?deal=${id}`}>
                  {id.slice(0, 8)}
                </a>
              </span>
            ))}
          </p>
        ) : null}
        <p className="text-[11px] text-muted-foreground">Opens are inflated by Apple Mail. Judge the send on bookings, then enquiries, then clicks.</p>
        {newsletter.sampleNames.length > 0 ? (
          <p className="text-[11px] text-muted-foreground">Sample: {newsletter.sampleNames.slice(0, 6).join(", ")}</p>
        ) : null}
        <SendStatusCard
          newsletter={newsletter}
          ignoreCap={ignoreCap}
          onIgnoreCapChange={setIgnoreCap}
          beforeStart={async () => {
            const saved = await persistDraft(false)
            if (!saved.ok) toast.error(saved.message)
            return saved.ok
          }}
        />
      </div>
    </div>
  )
}

function SendStatusCard({
  newsletter: serverNewsletter,
  ignoreCap,
  onIgnoreCapChange,
  beforeStart,
}: {
  newsletter: MarketingNewsletterDetail
  ignoreCap: boolean
  onIgnoreCapChange: (value: boolean) => void
  beforeStart: () => Promise<boolean>
}) {
  const control = newsletterSendControl(serverNewsletter.status)
  const live = useLiveNewsletterProgress(control === "stop" ? [serverNewsletter.id] : [])
  const progress = control === "stop" ? live.get(serverNewsletter.id) : undefined
  const newsletter = progress
    ? {
        ...serverNewsletter,
        sent: progress.sent,
        pending: progress.pending,
        failed: progress.failed,
        clicks: progress.clicks,
      }
    : serverNewsletter
  const total = newsletter.sent + newsletter.pending + newsletter.failed
  const percent = newsletterProgressPercent(newsletter.sent, newsletter.pending, newsletter.failed)
  const people = (count: number) => `${count} ${count === 1 ? "person" : "people"}`

  return (
    <div className="space-y-3 rounded-xl border p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] font-semibold">{newsletterStatusLabel(newsletter.status)}</p>
        {control !== "start" && total > 0 ? (
          <p className="text-[12px] tabular-nums text-muted-foreground">
            {newsletter.sent} of {total} sent
          </p>
        ) : null}
      </div>

      {control === "start" ? (
        <>
          <p className="text-[12px] text-muted-foreground">
            Sends to {people(newsletter.audienceCount)} from sales@zk-sports.com, starting straight away. Replies go to
            sales@ — log them as enquiries.
          </p>
          <label className="flex items-center gap-2 text-[12px]">
            <input type="checkbox" checked={ignoreCap} onChange={(event) => onIgnoreCapChange(event.target.checked)} />
            Ignore 14-day frequency cap
          </label>
        </>
      ) : null}

      {control !== "start" && total > 0 ? (
        <div className="h-2 overflow-hidden rounded-full bg-slate-100">
          <div
            className={cn("h-full rounded-full", control === "resume" ? "bg-amber-500" : "bg-primary")}
            style={{ width: `${percent}%` }}
          />
        </div>
      ) : null}

      {control === "stop" ? (
        <p className="text-[12px] text-muted-foreground">
          Sending in the background, about 60 a minute. {people(newsletter.pending)} left. This page updates every 10
          seconds.
        </p>
      ) : null}
      {control === "resume" ? (
        <p className="text-[12px] text-muted-foreground">
          Stopped. {people(newsletter.pending)} not yet emailed. Resume carries on from where it stopped.
        </p>
      ) : null}
      {control === "none" ? (
        <p className="text-[12px] text-muted-foreground">
          Sent to {people(newsletter.sent)}
          {newsletter.sentAt ? ` on ${new Date(newsletter.sentAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}` : ""}.
        </p>
      ) : null}

      <NewsletterSendButton
        newsletterId={newsletter.id}
        name={newsletter.name}
        status={newsletter.status}
        ignoreFrequencyCap={ignoreCap}
        confirmText={`Start sending to ${people(newsletter.audienceCount)} now? You can stop at any time.`}
        beforeStart={beforeStart}
      />
    </div>
  )
}

function Stat({ label, value, muted }: { label: string; value: number; muted?: boolean }) {
  return (
    <div>
      <p className="text-[10px] text-muted-foreground">{label}</p>
      <p className={cn("text-[18px] font-semibold tabular-nums", muted && "text-slate-400")}>{value}</p>
    </div>
  )
}
