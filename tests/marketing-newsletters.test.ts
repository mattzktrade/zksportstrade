import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { readFileSync } from "node:fs"
import { describe, it } from "node:test"
import {
  NEWSLETTER_ASSET,
  applyMergeTags,
  emptyNewsletterBody,
  isTrackableHttpUrl,
  newsletterAssets,
  renderNewsletterHtml,
  resolveNewsletterHeroUrl,
  withUtm,
} from "../lib/crm/marketing-newsletter-html"
import {
  NEWSLETTER_SEND_GAP_MS,
  NEWSLETTER_TICK_BUDGET,
  NEWSLETTER_TICK_DEADLINE_MS,
  newsletterSendOutcome,
  splitTickBudget,
} from "../lib/crm/marketing-newsletter-process"
import { CRON_TICK_BUDGET_MS, MIN_NEWSLETTER_WINDOW_MS, newsletterDeadlineMs } from "../lib/integrations/cron-budget"
import {
  isDeliveredRecipientStatus,
  newsletterProgressPercent,
  newsletterSendControl,
} from "../lib/crm/marketing-newsletter-status"
import { isRetryableResendError } from "../lib/email/send-marketing-newsletter"
import {
  emailFromUnsubscribeToken,
  marketingUnsubscribeToken,
  marketingUnsubscribeUrl,
} from "../lib/crm/marketing-unsubscribe"

describe("newsletter render", () => {
  it("renders the supplied ZK thank-you template with hosted assets", () => {
    assert.equal(applyMergeTags("Hi {{first_name}}", { firstName: "Oliver Kent" }), "Hi Oliver")
    for (const file of [
      "public/images/newsletter/header.png",
      "public/images/newsletter/hero.jpg",
      "public/images/newsletter/feedback.png",
      "public/images/newsletter/calendar.png",
      "public/images/newsletter/flag.png",
      "public/images/newsletter/mail.png",
      "public/images/newsletter/web.png",
      "public/images/newsletter/whatsapp.png",
    ]) {
      assert.equal(existsSync(file), true, `missing ${file}`)
    }

    const body = emptyNewsletterBody()
    const rendered = renderNewsletterHtml({
      body,
      merge: { firstName: "Sam", event: "Abu Dhabi" },
      origin: "https://zk-sports.trade",
      token: "tok",
      campaign: "ad-attended",
      unsubscribeUrl: "https://zk-sports.trade/unsubscribe/marketing?t=x",
    })

    assert.match(rendered.html, /Hi Sam/)
    assert.match(rendered.html, /Thank you for joining us at the Abu Dhabi Grand Prix/)
    assert.match(rendered.html, /max-width:640px/)
    assert.match(rendered.html, /border-bottom:4px solid #f50000/)
    assert.match(rendered.html, /newsletter\/header\.png/)
    assert.match(rendered.html, /newsletter\/hero\.jpg/)
    assert.match(rendered.html, /newsletter\/feedback\.png/)
    assert.match(rendered.html, /newsletter\/calendar\.png/)
    assert.match(rendered.html, /newsletter\/flag\.png/)
    assert.match(rendered.html, /YOUR FEEDBACK/)
    assert.match(rendered.html, /ABU DHABI 2027/)
    assert.match(rendered.html, /OTHER EVENTS/)
    assert.match(rendered.html, /#ed0000/)
    assert.match(rendered.html, /Reply to the team/)
    assert.match(rendered.html, /mailto:sales@zk-sports\.com\?subject=/)
    assert.match(rendered.html, /take care of the rest/)
    assert.match(rendered.html, /logo-footer\.png/)
    assert.match(rendered.html, /ZK Sports International FZ LLC/)
    assert.match(rendered.html, /DQuarters DMC5/)
    assert.match(rendered.html, /TRN 100373853900003/)
    assert.match(rendered.html, /newsletter\/mail\.png/)
    assert.match(rendered.html, /newsletter\/whatsapp\.png/)
    assert.match(rendered.html, /\+971 55 808 9074/)
    assert.match(rendered.html, /Unsubscribe/)
    assert.match(rendered.html, /\/api\/marketing\/t\/o\/tok/)
    assert.match(rendered.html, /@media only screen and \(max-width: 480px\)/)
    assert.doesNotMatch(rendered.html, /Georgia|Times New Roman/)
    assert.equal(NEWSLETTER_ASSET.hero.includes("/newsletter/hero.jpg"), true)
  })

  it("renders the enquired newsletter with editable title below the photo hero", () => {
    const rendered = renderNewsletterHtml({
      body: {
        previewText: "Plan ahead for 2027",
        blocks: [
          {
            type: "hero",
            kicker: "Abu Dhabi 2027",
            headline: "We'd love to welcome you next season",
            imageUrl: NEWSLETTER_ASSET.heroEnquired,
            titleBelow: true,
          },
          {
            type: "body",
            text: "Hi {{first_name}},\n\nThank you again for your interest in the Abu Dhabi Grand Prix this year.",
          },
          {
            type: "features",
            items: [
              { icon: "feedback", title: "YOUR FEEDBACK", text: "Tell us what you thought." },
              { icon: "calendar", title: "ABU DHABI 2027", text: "Early discounted rates." },
              { icon: "flag", title: "OTHER EVENTS", text: "Another race or event." },
            ],
          },
          {
            type: "cta",
            label: "Enquire for Abu Dhabi 2027 →",
            href: "mailto:sales@zk-sports.com?subject=Abu%20Dhabi%202027%20enquiry",
            note: "Whether it's Abu Dhabi again, another F1 race, or a different major event, just reply to this email and we'll take care of the rest.",
          },
        ],
      },
      merge: { firstName: "Sam" },
      origin: "https://zk-sports.trade",
      token: null,
      campaign: "ad-enquired",
      unsubscribeUrl: "https://zk-sports.trade/unsub",
    })
    assert.match(rendered.html, /hero-enquired\.jpg/)
    assert.match(rendered.html, /We&#39;d love to welcome you next season|We'd love to welcome you next season/)
    assert.match(rendered.html, /Thank you again for your interest/)
    assert.match(rendered.html, /YOUR FEEDBACK/)
    assert.match(rendered.html, /Enquire for Abu Dhabi 2027/)
    assert.match(rendered.html, /take care of the rest/)
  })

  it("wraps http CTAs and leaves mailto alone", () => {
    const rendered = renderNewsletterHtml({
      body: {
        blocks: [
          { type: "cta", label: "Book", href: "https://zk-sports.com/abu-dhabi" },
          { type: "cta", label: "Reply", href: "mailto:sales@zk-sports.com" },
        ],
      },
      merge: {},
      origin: "https://zk-sports.trade",
      token: "tok",
      campaign: "ad",
      unsubscribeUrl: "https://zk-sports.trade/unsub",
    })
    assert.match(rendered.html, /\/api\/marketing\/t\/c\/tok\?u=/)
    assert.match(rendered.html, /mailto:sales@zk-sports.com/)
    assert.equal(isTrackableHttpUrl("mailto:sales@zk-sports.com"), false)
    assert.match(withUtm("https://zk-sports.com/x", "ad"), /utm_campaign=ad/)
  })

  it("keeps a staff-chosen catalog hero instead of swapping the thank-you artwork", () => {
    const assets = newsletterAssets("https://zk-sports.trade")
    const catalog =
      "https://static.wixstatic.com/media/abc123~mv2.jpg/v1/fill/w_800,h_500,al_c,q_80,usm_0.66_1.00_0.01,enc_avif,quality_auto/adgp-race-track.jpg"
    const resolved = resolveNewsletterHeroUrl(catalog, assets)
    assert.match(resolved, /wixstatic\.com/)
    assert.match(resolved, /abc123~mv2\.jpg/)
    assert.doesNotMatch(resolved, /\/newsletter\/hero\.jpg/)

    const rendered = renderNewsletterHtml({
      body: {
        blocks: [
          {
            type: "hero",
            kicker: "The Season Finale",
            headline: "We hope you enjoyed the season with us",
            imageUrl: catalog,
            titleBelow: true,
          },
          { type: "body", text: "Hi {{first_name}}," },
        ],
      },
      merge: { firstName: "Sam" },
      origin: "https://zk-sports.trade",
      token: null,
      campaign: "season",
      unsubscribeUrl: "https://zk-sports.trade/unsub",
    })
    assert.match(rendered.html, /wixstatic\.com/)
    assert.doesNotMatch(rendered.html, /newsletter\/hero\.jpg/)
    assert.match(rendered.html, /We hope you enjoyed the season with us/)
  })

  it("keeps kicker and headline on the photo when staff paste a new thank-you hero URL", () => {
    const catalog =
      "https://static.wixstatic.com/media/abc123~mv2.jpg/v1/fill/w_800,h_500,al_c,q_80,usm_0.66_1.00_0.01,enc_avif,quality_auto/adgp-race-track.jpg"
    const rendered = renderNewsletterHtml({
      body: {
        blocks: [
          {
            type: "hero",
            kicker: "Abu Dhabi Grand Prix",
            headline: "Thank you for joining us",
            imageUrl: catalog,
          },
          { type: "body", text: "Hi {{first_name}}," },
        ],
      },
      merge: { firstName: "Sam" },
      origin: "https://zk-sports.trade",
      token: null,
      campaign: "ad-attended",
      unsubscribeUrl: "https://zk-sports.trade/unsub",
    })
    assert.match(rendered.html, /background-image:url\('/)
    assert.match(rendered.html, /wixstatic\.com/)
    assert.match(rendered.html, /Thank you for joining us/)
    assert.match(rendered.html, /ABU DHABI GRAND PRIX|Abu Dhabi Grand Prix/)
    assert.doesNotMatch(rendered.html, /newsletter\/hero\.jpg/)
    assert.match(rendered.html, /v:rect/)
  })

  it("renders the Option B dark template without classic chrome", () => {
    for (const file of [
      "public/images/newsletter/hero-b-season.jpg",
      "public/images/newsletter/hero-b-attended.jpg",
      "public/images/newsletter/hero-b-enquired.jpg",
    ]) {
      assert.equal(existsSync(file), true, `missing ${file}`)
    }

    const rendered = renderNewsletterHtml({
      body: {
        theme: "dark",
        previewText: "What a season",
        blocks: [
          {
            type: "hero",
            kicker: "The 2026 Season Finale",
            headline: "What a season",
            imageUrl: NEWSLETTER_ASSET.heroBSeason,
          },
          {
            type: "body",
            text: "Hi {{first_name}},\n\nThank you for joining us this season. It was a pleasure to host you.",
          },
          {
            type: "cta",
            label: "Reply to the team →",
            href: "mailto:sales@zk-sports.com?subject=2027%20enquiries",
            style: "bar",
          },
        ],
      },
      merge: { firstName: "Sam" },
      origin: "https://zk-sports.trade",
      token: "tok",
      campaign: "season-b",
      unsubscribeUrl: "https://zk-sports.trade/unsubscribe/marketing?t=x",
    })
    assert.match(rendered.html, /Hi Sam/)
    assert.match(rendered.html, /Thank you for joining us this season/)
    assert.match(rendered.html, /background-color:#eeeeee/)
    assert.match(rendered.html, /max-width:640px;background:#080808/)
    assert.match(rendered.html, /#F90202/)
    assert.match(rendered.html, /hero-b-season\.jpg/)
    assert.match(rendered.html, /What a season/)
    assert.match(rendered.html, /Reply to the team/)
    assert.match(rendered.html, /font-style:italic/)
    assert.match(rendered.html, /background-color:#F90202/)
    assert.match(rendered.html, /ZK Sports International FZ LLC/)
    assert.match(rendered.html, /Unsubscribe/)
    assert.match(rendered.html, /\/api\/marketing\/t\/o\/tok/)
    assert.doesNotMatch(rendered.html, /YOUR FEEDBACK/)
    assert.doesNotMatch(rendered.html, /logo-footer\.png/)
    assert.doesNotMatch(rendered.html, /newsletter\/header\.png/)
    assert.doesNotMatch(rendered.html, /newsletter\/mail\.png/)
  })

  it("renders the Option B still-interested draft with a filled enquire button", () => {
    const rendered = renderNewsletterHtml({
      body: {
        theme: "dark",
        blocks: [
          {
            type: "hero",
            kicker: "Abu Dhabi Grand Prix",
            headline: "See you in 2027?",
            imageUrl: NEWSLETTER_ASSET.heroBEnquired,
          },
          {
            type: "body",
            text: "Hi {{first_name}},\n\nThanks for your interest in Abu Dhabi.",
          },
          {
            type: "cta",
            label: "ENQUIRE FOR ABU DHABI 2027 →",
            href: "mailto:sales@zk-sports.com?subject=Abu%20Dhabi%202027%20enquiry",
            style: "text",
          },
        ],
      },
      merge: { firstName: "Sam" },
      origin: "https://zk-sports.trade",
      token: null,
      campaign: "enquired-b",
      unsubscribeUrl: "https://zk-sports.trade/unsub",
    })
    assert.match(rendered.html, /hero-b-enquired\.jpg/)
    assert.match(rendered.html, /ENQUIRE FOR ABU DHABI 2027/)
    assert.match(rendered.html, /font-style:italic/)
    assert.match(rendered.html, /background-color:#F90202/)
    assert.match(rendered.html, /color:#ffffff/)
    assert.match(rendered.html, /Thanks for your interest in Abu Dhabi/)
    assert.doesNotMatch(rendered.html, /YOUR FEEDBACK/)
    assert.doesNotMatch(rendered.html, /logo-footer\.png/)
  })
})

describe("abu dhabi drafts", () => {
  it("seeds the designed thank-you, enquired, and season-finale copy with no invented price figures", () => {
    const seeds = readFileSync("lib/crm/marketing-seeds.ts", "utf8")
    assert.match(seeds, /Thank you for joining us/)
    assert.match(seeds, /YOUR FEEDBACK/)
    assert.match(seeds, /ABU DHABI 2027/)
    assert.match(seeds, /OTHER EVENTS/)
    assert.match(seeds, /early bird rates/)
    assert.match(seeds, /Reply to the team/)
    assert.match(seeds, /Thank you again for your interest/)
    assert.match(seeds, /Enquire for Abu Dhabi 2027/)
    assert.match(seeds, /early discounted rates/)
    assert.match(seeds, /The Season Finale/)
    assert.match(seeds, /We hope you enjoyed the season with us/)
    assert.match(seeds, /taking enquiries for 2027/)
    assert.match(seeds, /season-2026-booked/)
    assert.match(seeds, /heroSeasonFinale|hero-season-finale/)
    assert.match(seeds, /NEWSLETTER_ASSET/)
    assert.match(seeds, /attended_commercial/)
    assert.match(seeds, /enquired_missed/)
    assert.doesNotMatch(seeds, /AED|USD|\$\d|%\s*off/i)
    assert.match(seeds, /season-2026-finale-2027-b/)
    assert.match(seeds, /abu-dhabi-2027-early-hold-b/)
    assert.match(seeds, /abu-dhabi-2027-still-want-in-b/)
    assert.match(seeds, /Option B/)
    assert.match(seeds, /theme: "dark"/)
    assert.match(seeds, /heroBSeason|hero-b-season/)
    assert.match(seeds, /heroBAttended|hero-b-attended/)
    assert.match(seeds, /heroBEnquired|hero-b-enquired/)
    assert.match(seeds, /ENQUIRE FOR ABU DHABI 2027/)
    assert.match(seeds, /What a season/)
    assert.match(seeds, /Thanks for your interest in Abu Dhabi/)
  })
})

describe("send path", () => {
  it("sends from the integration cron at any time of day, paced and claimed", () => {
    const cron = readFileSync("lib/integrations/run-integration-cron.ts", "utf8")
    assert.match(cron, /processMarketingNewsletters/)
    const process = readFileSync("lib/crm/marketing-newsletter-process.ts", "utf8")
    assert.doesNotMatch(process, /isNewsletterSendWindow/)
    assert.match(process, /marketingUnsubscribeUrl\(origin, row\.email\)/)
    assert.match(process, /\.update\(\{ status: "sending", claimed_at/)
    assert.match(process, /\.eq\("status", "queued"\)\s*\.select\("id"\)/)
    assert.match(process, /idempotencyKey: `newsletter-\$\{row\.id\}`/)
    assert.match(process, /\.eq\("status", "sending"\)\s*\.lt\("claimed_at"/)
    assert.equal(NEWSLETTER_SEND_GAP_MS >= 500, true)
    assert.equal(NEWSLETTER_TICK_DEADLINE_MS < 60_000, true)
    const send = readFileSync("lib/email/send-marketing-newsletter.ts", "utf8")
    assert.match(send, /List-Unsubscribe/)
    assert.match(send, /List-Unsubscribe-Post/)
  })

  it("puts rate-limited and quota sends back in the queue instead of failing them", () => {
    assert.equal(newsletterSendOutcome({ ok: true, id: "x" }), "sent")
    assert.equal(
      newsletterSendOutcome({
        ok: false,
        error: "Too many requests",
        retryable: isRetryableResendError({ name: "rate_limit_exceeded", message: "Too many requests" }),
      }),
      "requeue",
    )
    assert.equal(isRetryableResendError({ name: "validation_error", message: "You have reached your daily quota" }), true)
    assert.equal(isRetryableResendError({ name: "validation_error", message: "Invalid `to` field" }), false)
    assert.equal(newsletterSendOutcome({ ok: false, skipped: "email_not_configured" }), "requeue")
    assert.equal(newsletterSendOutcome({ ok: false, skipped: "no_email" }), "skipped")
    assert.equal(newsletterSendOutcome({ ok: false, error: "Invalid `to` field", retryable: false }), "failed")
  })

  it("shares each cron tick across every newsletter that is sending", () => {
    assert.equal(splitTickBudget(NEWSLETTER_TICK_BUDGET, 0), 0)
    assert.equal(splitTickBudget(70, 1), 70)
    assert.equal(splitTickBudget(70, 6), 12)
    assert.equal(splitTickBudget(5, 10), 1)
  })

  it("skips people already queued for another newsletter unless the cap is ignored", () => {
    const process = readFileSync("lib/crm/marketing-newsletter-process.ts", "utf8")
    assert.match(process, /\.in\("status", \["queued", "sending"\]\)\s*\.neq\("newsletter_id"/)
    assert.match(process, /input\.ignoreFrequencyCap\s*\?\s*new Set<string>\(\)/)
  })

  it("offers one Start, Stop or Resume control per newsletter", () => {
    assert.equal(newsletterSendControl("draft"), "start")
    assert.equal(newsletterSendControl("sending"), "stop")
    assert.equal(newsletterSendControl("scheduled"), "stop")
    assert.equal(newsletterSendControl("paused"), "resume")
    assert.equal(newsletterSendControl("sent"), "none")
    assert.equal(newsletterProgressPercent(0, 0), 0)
    assert.equal(newsletterProgressPercent(25, 75), 25)
    assert.equal(newsletterProgressPercent(99, 0, 1), 100)
    const migration = readFileSync("supabase/migrations/20261208110000_marketing_newsletter_start_stop.sql", "utf8")
    assert.match(migration, /'paused'/)
    assert.match(migration, /'queued', 'sending', 'sent'/)
    const editor = readFileSync("app/(admin)/admin/marketing/newsletters/[id]/editor-client.tsx", "utf8")
    assert.doesNotMatch(editor, /Schedule next Dubai morning|sendMarketingNewsletterNow/)
    assert.match(editor, /NewsletterSendButton/)
    const list = readFileSync("app/(admin)/admin/marketing/newsletters/newsletters-client.tsx", "utf8")
    assert.match(list, /NewsletterSendButton/)
    assert.match(list, /value: "paused"/)
  })
})

describe("results tracking", () => {
  it("counts a click as an open and keeps unsubscribes counted as sent", () => {
    const click = readFileSync("app/api/marketing/t/c/[token]/route.ts", "utf8")
    assert.match(click, /opened_at: data\.opened_at \?\? now/)
    const unsub = readFileSync("lib/crm/marketing-unsub-store.ts", "utf8")
    assert.doesNotMatch(unsub, /status: "unsubscribed"/)
    assert.match(unsub, /\.eq\("status", "queued"\)/)
    assert.equal(isDeliveredRecipientStatus("sent"), true)
    assert.equal(isDeliveredRecipientStatus("unsubscribed"), true)
    assert.equal(isDeliveredRecipientStatus("queued"), false)
  })

  it("counts stats in SQL instead of downloading every recipient row", () => {
    for (const file of ["lib/crm/marketing-newsletters-store.ts", "lib/crm/marketing-calendar-store.ts"]) {
      const source = readFileSync(file, "utf8")
      assert.match(source, /loadNewsletterStatsMap\(admin, /, file)
      assert.doesNotMatch(source, /fetchAllRows<\{ newsletter_id: string; status: string/, file)
    }
    const stats = readFileSync("lib/crm/marketing-newsletter-stats.ts", "utf8")
    assert.match(stats, /rpc\("marketing_newsletter_stats"/)
    // Fallback (migration not applied yet) still reads past 1,000 rows.
    assert.match(stats, /fetchAllRows<\{ newsletter_id: string; status: string/)
    const migration = readFileSync("supabase/migrations/20261208120000_marketing_newsletter_stats.sql", "utf8")
    assert.match(migration, /status in \('sent', 'unsubscribed'\)/)
    assert.match(migration, /status in \('queued', 'sending'\)/)
    assert.match(migration, /grant execute on function public\.marketing_newsletter_stats\(uuid\[\]\) to service_role/)
  })

  it("polls send progress without re-rendering the whole page", () => {
    const control = readFileSync("app/(admin)/admin/marketing/newsletters/send-control.tsx", "utf8")
    assert.match(control, /getNewsletterSendProgress/)
    assert.doesNotMatch(control, /setInterval\(\(\) => router\.refresh\(\)/)
  })

  it("keeps the newsletter window inside the one-minute cron tick", () => {
    assert.equal(newsletterDeadlineMs(0), NEWSLETTER_TICK_DEADLINE_MS)
    assert.equal(newsletterDeadlineMs(CRON_TICK_BUDGET_MS - 12_000), 12_000)
    assert.equal(newsletterDeadlineMs(CRON_TICK_BUDGET_MS + 30_000), MIN_NEWSLETTER_WINDOW_MS)
    assert.equal(CRON_TICK_BUDGET_MS < 60_000, true)
  })

  it("does not seed or write from marketing page loads", () => {
    for (const page of ["newsletters/page.tsx", "newsletters/[id]/page.tsx", "calendar/page.tsx", "audiences/page.tsx"]) {
      const source = readFileSync(`app/(admin)/admin/marketing/${page}`, "utf8")
      assert.doesNotMatch(source, /ensureAbuDhabiMarketingSeeds/, page)
    }
    assert.match(readFileSync("lib/integrations/run-integration-cron.ts", "utf8"), /ensureAbuDhabiMarketingSeeds\(\)/)
  })
})

describe("unsubscribe tokens", () => {
  it("round-trips a contact email", () => {
    const token = marketingUnsubscribeToken("Sam@Example.com")
    assert.equal(emailFromUnsubscribeToken(token), "sam@example.com")
    assert.equal(emailFromUnsubscribeToken("nope"), null)
  })

  it("puts a signed token on test and live unsubscribe links", () => {
    const url = marketingUnsubscribeUrl("https://zk-sports.trade", "Matt@zk-sports.com")
    assert.match(url, /^https:\/\/zk-sports\.trade\/api\/marketing\/unsubscribe\?t=/)
    const token = new URL(url).searchParams.get("t")
    assert.equal(emailFromUnsubscribeToken(token), "matt@zk-sports.com")
    const testSend = readFileSync("app/(admin)/admin/marketing/actions.ts", "utf8")
    assert.match(testSend, /marketingUnsubscribeUrl\(origin, to\)/)
    assert.doesNotMatch(testSend, /unsubscribeUrl: `\$\{origin\}\/unsubscribe\/marketing`/)
  })
})
