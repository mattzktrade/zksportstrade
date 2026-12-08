import { createAdminClient } from "@/lib/supabase/admin"
import { DEFAULT_AUDIENCE_FILTER, type MarketingAudienceFilter } from "@/lib/crm/marketing-audience"
import { addIsoDays } from "@/lib/crm/marketing-calendar"
import { NEWSLETTER_ASSET, emptyNewsletterBody, type NewsletterBody } from "@/lib/crm/marketing-newsletter-html"
import { raceSeriesKey } from "@/lib/crm/race-series"

/** The Abu Dhabi seed groups cover that one race, not every Abu Dhabi year. */
export function abuDhabiSeedFilters(raceId: string): {
  attended: MarketingAudienceFilter
  enquired: MarketingAudienceFilter
} {
  return {
    attended: { ...DEFAULT_AUDIENCE_FILTER, raceIds: [raceId], seriesKeys: [], relationship: "attended_or_booked" },
    enquired: { ...DEFAULT_AUDIENCE_FILTER, raceIds: [raceId], seriesKeys: [], relationship: "enquired" },
  }
}

export function seasonBookedSeedFilter(raceIds: string[]): MarketingAudienceFilter {
  return { ...DEFAULT_AUDIENCE_FILTER, raceIds, seriesKeys: [], relationship: "booked" }
}

function seasonFinaleBody(): NewsletterBody {
  const body = emptyNewsletterBody()
  body.previewText =
    "The season finale — thank you for joining us with ZK. We are taking 2027 enquiries now."
  body.blocks = [
    {
      type: "hero",
      kicker: "The Season Finale",
      headline: "We hope you enjoyed the season with us",
      imageUrl: NEWSLETTER_ASSET.heroSeasonFinale,
      titleBelow: true,
    },
    {
      type: "body",
      text: "Hi {{first_name}},\n\nThank you for joining us with ZK this season. We hope every event delivered what you came for.\n\nNow that the season has come to a close, we are taking enquiries for 2027 and for other major sporting events.\n\nIf there is a race, match or event on your mind, reply to this email and let us know. Our team will help you find the right fit.",
    },
    {
      type: "cta",
      label: "Reply to the team →",
      href: "mailto:sales@zk-sports.com?subject=2027%20enquiries",
      note: "Tell us which events interest you for next season.",
      noteAccent: true,
    },
  ]
  return body
}

function attendedBody(): NewsletterBody {
  const body = emptyNewsletterBody()
  body.previewText = "We hope you enjoyed Abu Dhabi. Share your feedback and explore early-bird rates for 2027."
  body.blocks = [
    {
      type: "hero",
      kicker: "Abu Dhabi Grand Prix",
      headline: "Thank you for joining us",
      imageUrl: NEWSLETTER_ASSET.hero,
    },
    {
      type: "body",
      text: "Hi {{first_name}},\n\nThank you for joining us at the Abu Dhabi Grand Prix. We hope the weekend delivered what you came for and that you had a great time with ZK.\n\nWe'd love to hear your feedback — good or bad — as it genuinely helps us continue to improve and look after you even better next time.",
    },
    {
      type: "features",
      items: [
        {
          icon: "feedback",
          title: "YOUR FEEDBACK",
          text: "Tell us what you thought about the weekend.",
        },
        {
          icon: "calendar",
          title: "ABU DHABI 2027",
          text: "Looking to come back next year? We can offer early bird rates.",
        },
        {
          icon: "flag",
          title: "OTHER EVENTS",
          text: "Interested in another race or sporting event? Let us know and we'll help you find the right fit.",
        },
      ],
    },
    {
      type: "cta",
      label: "Reply to the team →",
      href: "mailto:sales@zk-sports.com?subject=Abu%20Dhabi%20Grand%20Prix%20%E2%80%93%20Feedback%20and%202027",
      note: "Whether it's Abu Dhabi again, another F1 race, or a different major event, just reply to this email and we'll take care of the rest.",
    },
  ]
  return body
}

function seasonFinaleBodyB(): NewsletterBody {
  return {
    theme: "dark",
    previewText:
      "Thank you for joining us this season. We are taking enquiries for next season's Formula 1 races and major sporting events.",
    blocks: [
      {
        type: "hero",
        kicker: "The 2026 Season Finale",
        headline: "What a season",
        imageUrl: NEWSLETTER_ASSET.heroBSeason,
      },
      {
        type: "body",
        text: "Hi {{first_name}},\n\nThank you for joining us this season. It was a pleasure to host you.\nWe're taking enquiries for next season's Formula 1 races and major sporting events. Tell us what's on your list and we'll help you find the right hospitality.",
      },
      {
        type: "cta",
        label: "Reply to the team →",
        href: "mailto:sales@zk-sports.com?subject=2027%20enquiries",
        style: "bar",
      },
    ],
  }
}

function attendedBodyB(): NewsletterBody {
  return {
    theme: "dark",
    previewText: "Thank you for spending race weekend with us in Abu Dhabi. We'd love your feedback — and early-bird rates for 2027.",
    blocks: [
      {
        type: "hero",
        kicker: "Abu Dhabi Grand Prix 2026",
        headline: "Thank you for joining us",
        imageUrl: NEWSLETTER_ASSET.heroBAttended,
      },
      {
        type: "body",
        text: "Hi {{first_name}},\n\nThank you for spending race weekend with us in Abu Dhabi.\nWe'd love to hear what you enjoyed and what we could do better.\n\nThinking about Abu Dhabi 2027? Ask us about early-bird rates or tell us which other event you have in mind.",
      },
      {
        type: "cta",
        label: "Reply to the team →",
        href: "mailto:sales@zk-sports.com?subject=Abu%20Dhabi%20Grand%20Prix%20%E2%80%93%20Feedback%20and%202027",
        style: "bar",
      },
    ],
  }
}

function enquiredBodyB(): NewsletterBody {
  return {
    theme: "dark",
    previewText: "Thanks for your interest in Abu Dhabi. Enquiries are open for 2027 and early-bird rates are available.",
    blocks: [
      {
        type: "hero",
        kicker: "Abu Dhabi Grand Prix",
        headline: "See you in 2027?",
        imageUrl: NEWSLETTER_ASSET.heroBEnquired,
      },
      {
        type: "body",
        text: "Hi {{first_name}},\n\nThanks for your interest in Abu Dhabi. We'd love to help you plan your 2027 race weekend. Enquiries are open and early-bird rates are available. If you have another Formula 1 race or major sporting event in mind, we can help with that too.",
      },
      {
        type: "cta",
        label: "ENQUIRE FOR ABU DHABI 2027 →",
        href: "mailto:sales@zk-sports.com?subject=Abu%20Dhabi%202027%20enquiry",
        style: "text",
      },
    ],
  }
}

function enquiredBody(): NewsletterBody {
  const body = emptyNewsletterBody()
  body.previewText =
    "Thank you for your interest in Abu Dhabi — we are taking enquiries for 2027 and can help with early discounted rates."
  body.blocks = [
    {
      type: "hero",
      kicker: "Abu Dhabi 2027",
      headline: "We'd love to welcome you next season",
      imageUrl: NEWSLETTER_ASSET.heroEnquired,
      titleBelow: true,
    },
    {
      type: "body",
      text: "Hi {{first_name}},\n\nThank you again for your interest in the Abu Dhabi Grand Prix this year.\n\nAlthough you did not end up booking with us this time, we would love to help you plan ahead for next season.\n\nWe are now taking enquiries for Abu Dhabi 2027 and can offer early discounted rates, as well as help with any other Formula 1 races or major sporting events you may be considering.\n\nIf Abu Dhabi is still on your list — or there is another event on your mind — simply reply to this email and let us know. Our team will be happy to help.",
    },
    {
      type: "features",
      items: [
        {
          icon: "feedback",
          title: "YOUR FEEDBACK",
          text: "Tell us what you thought about looking at Abu Dhabi with us.",
        },
        {
          icon: "calendar",
          title: "ABU DHABI 2027",
          text: "Looking to come next year? We can offer early discounted rates.",
        },
        {
          icon: "flag",
          title: "OTHER EVENTS",
          text: "Interested in another race or sporting event? Let us know and we'll help you find the right fit.",
        },
      ],
    },
    {
      type: "cta",
      label: "Enquire for Abu Dhabi 2027 →",
      href: "mailto:sales@zk-sports.com?subject=Abu%20Dhabi%202027%20enquiry",
      note: "Whether it's Abu Dhabi again, another F1 race, or a different major event, just reply to this email and we'll take care of the rest.",
    },
  ]
  return body
}

let seeded: Promise<void> | null = null

/**
 * Creates the starter groups, newsletters and calendar beats if they are missing.
 * Never overwrites anything staff have edited. Runs at most once per server process.
 */
export function ensureAbuDhabiMarketingSeeds(): Promise<void> {
  if (!seeded) {
    seeded = seedAbuDhabiMarketing().catch((error) => {
      seeded = null
      console.warn("[marketing] seeds skipped:", error instanceof Error ? error.message : error)
    })
  }
  return seeded
}

async function seedAbuDhabiMarketing(): Promise<void> {
  const admin = createAdminClient()
  if (!admin) return
  const db = admin
  const { data: races } = await db.from("races").select("id, name, event_date, season")
  const abu =
    (races ?? []).find((row) => raceSeriesKey(String(row.id)) === "abu-dhabi" && Number(row.season) === 2026) ??
    (races ?? []).find((row) => raceSeriesKey(String(row.id)) === "abu-dhabi")
  if (!abu) return
  const eventDate = abu.event_date ? String(abu.event_date).slice(0, 10) : "2026-12-06"
  const raceId = String(abu.id)

  async function upsertAudience(slug: string, name: string, description: string, filter: MarketingAudienceFilter) {
    const { data: existing } = await db.from("marketing_audiences").select("id").eq("slug", slug).maybeSingle()
    if (existing?.id) return String(existing.id)
    const { data } = await db
      .from("marketing_audiences")
      .insert({ slug, name, description, filter, frozen: false })
      .select("id")
      .single()
    return data ? String(data.id) : null
  }

  async function upsertNewsletter(input: {
    slug: string
    name: string
    subject: string
    audienceId: string | null
    body: NewsletterBody
  }) {
    const payload = {
      slug: input.slug,
      name: input.name,
      subject: input.subject,
      preview_text: input.body.previewText ?? "",
      body: input.body,
      audience_id: input.audienceId,
      status: "draft",
      updated_at: new Date().toISOString(),
    }
    const { data: existing } = await db.from("marketing_newsletters").select("id").eq("slug", input.slug).maybeSingle()
    if (existing?.id) return String(existing.id)
    const { data } = await db.from("marketing_newsletters").insert(payload).select("id").single()
    return data ? String(data.id) : null
  }

  async function upsertCalendar(input: {
    beatKind: string
    sendOn: string
    purpose: string
    audienceId: string | null
    newsletterId: string | null
    status: string
  }) {
    const { data: existing } = await db
      .from("marketing_calendar_items")
      .select("id")
      .eq("beat_kind", input.beatKind)
      .eq("race_id", raceId)
      .maybeSingle()
    if (existing?.id) return
    await db.from("marketing_calendar_items").insert({
      beat_kind: input.beatKind,
      race_id: raceId,
      series_key: "abu-dhabi",
      send_on: input.sendOn,
      status: input.status,
      purpose: input.purpose,
      audience_id: input.audienceId,
      newsletter_id: input.newsletterId,
    })
  }

  const abuFilters = abuDhabiSeedFilters(raceId)
  const attendedAudienceId = await upsertAudience(
    "abu-dhabi-2026-attended",
    "Abu Dhabi 2026 — booked / attended",
    "Direct clients who booked or checked in for Abu Dhabi 2026. Marketing commercial follow-up only — Jenny still sends the thank-you from Operations.",
    abuFilters.attended,
  )
  const enquiredAudienceId = await upsertAudience(
    "abu-dhabi-2026-enquired",
    "Abu Dhabi 2026 — enquired, did not book",
    "Direct clients who enquired about or were marked interested in Abu Dhabi 2026 and did not book. Not a thank-you list.",
    abuFilters.enquired,
  )

  const attendedLetterId = await upsertNewsletter({
    slug: "abu-dhabi-2027-early-hold",
    name: "Abu Dhabi thank you / 2027",
    subject: "Thank you for joining us at Abu Dhabi",
    audienceId: attendedAudienceId,
    body: attendedBody(),
  })
  const enquiredLetterId = await upsertNewsletter({
    slug: "abu-dhabi-2027-still-want-in",
    name: "Abu Dhabi still interested?",
    subject: "Still interested in Abu Dhabi?",
    audienceId: enquiredAudienceId,
    body: enquiredBody(),
  })

  await upsertCalendar({
    beatKind: "ops_thank_you",
    sendOn: eventDate,
    purpose: "Jenny’s thank-you — send from Operations, not as a newsletter",
    audienceId: null,
    newsletterId: null,
    status: "suggested",
  })
  await upsertCalendar({
    beatKind: "enquired_missed",
    sendOn: addIsoDays(eventDate, 3),
    purpose: "Enquired, did not book — 2027 and other races",
    audienceId: enquiredAudienceId,
    newsletterId: enquiredLetterId,
    status: "draft",
  })
  await upsertCalendar({
    beatKind: "attended_commercial",
    sendOn: addIsoDays(eventDate, 14),
    purpose: "Booked guests — thank you, feedback and 2027 early bird",
    audienceId: attendedAudienceId,
    newsletterId: attendedLetterId,
    status: "draft",
  })

  const raceIds2026 = (races ?? [])
    .filter((row) => Number(row.season) === 2026)
    .map((row) => String(row.id))
  const seasonBookedFilter = seasonBookedSeedFilter(raceIds2026)
  const seasonAudienceId = await upsertAudience(
    "season-2026-booked",
    "2026 season — booked clients",
    "Direct clients who booked with ZK for any 2026 event. End-of-season / 2027 enquiry follow-up.",
    seasonBookedFilter,
  )
  const seasonLetterId = await upsertNewsletter({
    slug: "season-2026-finale-2027",
    name: "Season finale / 2027 enquiries",
    subject: "We hope you enjoyed the season with us",
    audienceId: seasonAudienceId,
    body: seasonFinaleBody(),
  })

  const seasonSendOn = addIsoDays(eventDate, 5)
  const { data: existingSeasonCal } = await db
    .from("marketing_calendar_items")
    .select("id")
    .eq("beat_kind", "custom")
    .is("race_id", null)
    .eq("newsletter_id", seasonLetterId)
    .maybeSingle()
  if (!existingSeasonCal?.id && seasonLetterId) {
    const { data: byPurpose } = await db
      .from("marketing_calendar_items")
      .select("id")
      .eq("beat_kind", "custom")
      .is("race_id", null)
      .ilike("purpose", "%End of 2026 season%")
      .maybeSingle()
    if (!byPurpose?.id) {
      await db.from("marketing_calendar_items").insert({
        beat_kind: "custom",
        race_id: null,
        series_key: null,
        send_on: seasonSendOn,
        status: "draft",
        purpose: "End of 2026 season — thank booked clients and open 2027 enquiries",
        audience_id: seasonAudienceId,
        newsletter_id: seasonLetterId,
      })
    }
  }

  await upsertNewsletter({
    slug: "season-2026-finale-2027-b",
    name: "Season finale / 2027 enquiries (Option B)",
    subject: "We hope you enjoyed the season with us",
    audienceId: null,
    body: seasonFinaleBodyB(),
  })
  await upsertNewsletter({
    slug: "abu-dhabi-2027-early-hold-b",
    name: "Abu Dhabi thank you / 2027 (Option B)",
    subject: "Thank you for joining us at Abu Dhabi",
    audienceId: null,
    body: attendedBodyB(),
  })
  await upsertNewsletter({
    slug: "abu-dhabi-2027-still-want-in-b",
    name: "Abu Dhabi still interested? (Option B)",
    subject: "Still interested in Abu Dhabi?",
    audienceId: null,
    body: enquiredBodyB(),
  })
}
