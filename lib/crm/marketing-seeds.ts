import { createAdminClient } from "@/lib/supabase/admin"
import { DEFAULT_SENDABLE_FILTER, type MarketingAudienceFilter } from "@/lib/crm/marketing-audience"
import { addIsoDays } from "@/lib/crm/marketing-calendar"
import { NEWSLETTER_ASSET, emptyNewsletterBody, type NewsletterBody } from "@/lib/crm/marketing-newsletter-html"
import { raceSeriesKey } from "@/lib/crm/race-series"

const ATTENDED_FILTER: MarketingAudienceFilter = {
  ...DEFAULT_SENDABLE_FILTER,
  seriesKeys: ["abu-dhabi"],
  relationship: "attended_or_booked",
}

const ENQUIRED_FILTER: MarketingAudienceFilter = {
  ...DEFAULT_SENDABLE_FILTER,
  seriesKeys: ["abu-dhabi"],
  relationship: "enquired",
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

export async function ensureAbuDhabiMarketingSeeds(): Promise<void> {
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
    if (existing?.id) {
      await db
        .from("marketing_audiences")
        .update({ name, description, filter, updated_at: new Date().toISOString() })
        .eq("id", existing.id)
      return String(existing.id)
    }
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
    if (existing?.id) {
      await db
        .from("marketing_calendar_items")
        .update({
          purpose: input.purpose,
          audience_id: input.audienceId,
          newsletter_id: input.newsletterId,
          send_on: input.sendOn,
          updated_at: new Date().toISOString(),
        })
        .eq("id", existing.id)
      return
    }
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

  const attendedAudienceId = await upsertAudience(
    "abu-dhabi-2026-attended",
    "Abu Dhabi 2026 — booked / attended",
    "Direct clients who booked or scanned in for Abu Dhabi. Marketing commercial follow-up only — Jenny still sends the thank-you from Operations.",
    ATTENDED_FILTER,
  )
  const enquiredAudienceId = await upsertAudience(
    "abu-dhabi-2026-enquired",
    "Abu Dhabi 2026 — enquired, did not book",
    "People who showed interest in Abu Dhabi and did not book. Not a thank-you list.",
    ENQUIRED_FILTER,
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
  const seasonBookedFilter: MarketingAudienceFilter = {
    ...DEFAULT_SENDABLE_FILTER,
    raceIds: raceIds2026.length ? raceIds2026 : undefined,
    relationship: "booked",
  }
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
  if (existingSeasonCal?.id) {
    await db
      .from("marketing_calendar_items")
      .update({
        purpose: "End of 2026 season — thank booked clients and open 2027 enquiries",
        audience_id: seasonAudienceId,
        newsletter_id: seasonLetterId,
        send_on: seasonSendOn,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existingSeasonCal.id)
  } else if (seasonLetterId) {
    const { data: byPurpose } = await db
      .from("marketing_calendar_items")
      .select("id")
      .eq("beat_kind", "custom")
      .is("race_id", null)
      .ilike("purpose", "%End of 2026 season%")
      .maybeSingle()
    if (byPurpose?.id) {
      await db
        .from("marketing_calendar_items")
        .update({
          purpose: "End of 2026 season — thank booked clients and open 2027 enquiries",
          audience_id: seasonAudienceId,
          newsletter_id: seasonLetterId,
          send_on: seasonSendOn,
          updated_at: new Date().toISOString(),
        })
        .eq("id", byPurpose.id)
    } else {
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
}
