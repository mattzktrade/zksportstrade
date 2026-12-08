import { firstNameFrom } from "@/lib/crm/marketing-audience"
import { BOOKING_SELLER } from "@/lib/booking-forms/template"
import { toDisplayImageUrl } from "@/lib/images/display-image-url"

export const ZK_RED = "#f50000"
export const ZK_BLACK = "#080808"
export const ZK_INK = "#101010"
export const ZK_MUTED = "#6b7280"

const PUBLIC_ASSET_ORIGIN = "https://zk-sports.trade"

export function newsletterAssets(origin: string = PUBLIC_ASSET_ORIGIN) {
  const base = `${origin.replace(/\/$/, "")}/images/newsletter`
  return {
    header: `${base}/header.png`,
    logoFooter: `${base}/logo-footer.png`,
    hero: `${base}/hero.jpg`,
    heroEnquired: `${base}/hero-enquired.jpg`,
    heroSeasonFinale: `${base}/hero-season-finale.jpg`,
    heroBSeason: `${base}/hero-b-season.jpg`,
    heroBAttended: `${base}/hero-b-attended.jpg`,
    heroBEnquired: `${base}/hero-b-enquired.jpg`,
    feedback: `${base}/feedback.png`,
    calendar: `${base}/calendar.png`,
    flag: `${base}/flag.png`,
    mail: `${base}/mail.png`,
    web: `${base}/web.png`,
    whatsapp: `${base}/whatsapp.png`,
  } as const
}

/** Public assets used in outbound marketing HTML. */
export const NEWSLETTER_ASSET = {
  ...newsletterAssets(PUBLIC_ASSET_ORIGIN),
  logoWhite: `${PUBLIC_ASSET_ORIGIN}/images/ZK%20white%20logo.png`,
  abuDhabiHero: `${PUBLIC_ASSET_ORIGIN}/images/newsletter/hero.jpg`,
  abuDhabiLounge: `${PUBLIC_ASSET_ORIGIN}/images/newsletter/hero-enquired.jpg`,
  abuDhabiNight: `${PUBLIC_ASSET_ORIGIN}/images/newsletter/hero.jpg`,
  abuDhabiCircuit: `${PUBLIC_ASSET_ORIGIN}/images/circuits/abudhabi.jpg`,
  iconFeedback: `${PUBLIC_ASSET_ORIGIN}/images/newsletter/feedback.png`,
  iconCalendar: `${PUBLIC_ASSET_ORIGIN}/images/newsletter/calendar.png`,
  iconFlag: `${PUBLIC_ASSET_ORIGIN}/images/newsletter/flag.png`,
  iconMail: `${PUBLIC_ASSET_ORIGIN}/images/newsletter/mail.png`,
  iconWeb: `${PUBLIC_ASSET_ORIGIN}/images/newsletter/web.png`,
  iconPhone: `${PUBLIC_ASSET_ORIGIN}/images/newsletter/whatsapp.png`,
} as const

const NEWSLETTER_WHATSAPP = "+971 55 808 9074"
const NEWSLETTER_WHATSAPP_LINK = "https://wa.me/971558089074"
const NEWSLETTER_WEB = "https://zk-sports.com"
const NEWSLETTER_EMAIL = "sales@zk-sports.com"
const DEFAULT_CTA_HREF =
  "mailto:sales@zk-sports.com?subject=Abu%20Dhabi%20Grand%20Prix%20%E2%80%93%20Feedback%20and%202027"

export type NewsletterHeroBlock = {
  type: "hero"
  imageUrl?: string
  headline: string
  kicker?: string
  /** Render kicker + headline under the image (enquired / season-finale). Omit to sit them on the photo. */
  titleBelow?: boolean
}
export type NewsletterBodyBlock = { type: "body"; text: string }
export type NewsletterCtaBlock = {
  type: "cta"
  label: string
  href: string
  note?: string
  /** Red italic note with feedback icon (enquired layout). */
  noteAccent?: boolean
  /** Option B: filled red bar (default) or red italic text link. */
  style?: "bar" | "text"
}
export type NewsletterOfferBlock = { type: "offer"; text: string }
export type NewsletterFeatureItem = { icon?: "feedback" | "calendar" | "flag"; title: string; text: string }
export type NewsletterFeaturesBlock = { type: "features"; items: NewsletterFeatureItem[] }
export type NewsletterEventsBlock = {
  type: "events"
  items: Array<{ name: string; dates?: string; imageUrl?: string; href?: string }>
}

export type NewsletterBlock =
  | NewsletterHeroBlock
  | NewsletterBodyBlock
  | NewsletterCtaBlock
  | NewsletterOfferBlock
  | NewsletterFeaturesBlock
  | NewsletterEventsBlock

export type NewsletterBody = {
  previewText?: string
  /** Option B mockups — black layout. Default / omitted is the classic white template. */
  theme?: "classic" | "dark"
  blocks: NewsletterBlock[]
}

export type NewsletterMerge = {
  firstName?: string | null
  event?: string | null
  packageName?: string | null
}

export function applyMergeTags(text: string, merge: NewsletterMerge): string {
  return text
    .replaceAll("{{first_name}}", firstNameFrom(merge.firstName))
    .replaceAll("{{event}}", (merge.event ?? "").trim() || "the event")
    .replaceAll("{{package}}", (merge.packageName ?? "").trim())
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
}

export function isTrackableHttpUrl(href: string): boolean {
  try {
    const url = new URL(href)
    return url.protocol === "http:" || url.protocol === "https:"
  } catch {
    return false
  }
}

export function withUtm(href: string, campaign: string): string {
  if (!isTrackableHttpUrl(href)) return href
  const url = new URL(href)
  if (!url.searchParams.get("utm_source")) url.searchParams.set("utm_source", "zk_crm")
  if (!url.searchParams.get("utm_medium")) url.searchParams.set("utm_medium", "email")
  if (!url.searchParams.get("utm_campaign")) url.searchParams.set("utm_campaign", campaign)
  return url.toString()
}

export function clickWrapUrl(origin: string, token: string, href: string, campaign: string): string {
  const target = withUtm(href, campaign)
  return `${origin.replace(/\/$/, "")}/api/marketing/t/c/${encodeURIComponent(token)}?u=${encodeURIComponent(target)}`
}

export function openPixelUrl(origin: string, token: string): string {
  return `${origin.replace(/\/$/, "")}/api/marketing/t/o/${encodeURIComponent(token)}`
}

/**
 * Hosted newsletter files stay on this origin so local preview works.
 * Any other URL — catalog, Wix, etc. — is shown as pasted, not swapped for the thank-you hero.
 */
export function resolveNewsletterHeroUrl(
  imageUrl: string | undefined,
  assets: ReturnType<typeof newsletterAssets>,
): string {
  const raw = imageUrl?.trim()
  if (!raw) return assets.hero
  if (/hero-b-season\.jpg/i.test(raw)) return assets.heroBSeason
  if (/hero-b-attended\.jpg/i.test(raw)) return assets.heroBAttended
  if (/hero-b-enquired\.jpg/i.test(raw)) return assets.heroBEnquired
  if (/hero-enquired\.jpg/i.test(raw)) return assets.heroEnquired
  if (/hero-season-finale\.jpg/i.test(raw)) return assets.heroSeasonFinale
  if (/\/images\/newsletter\/hero\.jpg(?:\?|$)/i.test(raw)) return assets.hero
  if (/^https?:\/\//i.test(raw)) return toDisplayImageUrl(raw, { variant: "hero" })
  return raw
}

/** Original thank-you JPEG already has kicker + headline in the pixels. */
export function isBakedHeadlineHero(imageUrl: string | undefined): boolean {
  const raw = imageUrl?.trim() ?? ""
  if (!raw) return true
  return /\/newsletter\/hero\.jpg(?:\?|$)/i.test(raw)
}

const HERO_OVERLAY_HEIGHT = 288

function heroOverlayHtml(input: { heroUrl: string; kicker: string; headline: string }): string {
  const src = escapeHtml(input.heroUrl)
  const kicker = input.kicker
    ? [
        `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 12px;">`,
        `<tr>`,
        `<td valign="middle" width="3" style="width:3px;padding:0;background-color:#f50000;font-size:0;line-height:0;">`,
        `<div style="width:3px;height:12px;background-color:#f50000;line-height:12px;font-size:12px;">&nbsp;</div>`,
        `</td>`,
        `<td style="padding:0 0 0 10px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:16px;font-weight:bold;letter-spacing:0.14em;text-transform:uppercase;color:#ffffff;">`,
        escapeHtml(input.kicker),
        `</td>`,
        `</tr></table>`,
      ].join("")
    : ""
  const headline = input.headline
    ? `<p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:36px;line-height:40px;font-weight:bold;color:#ffffff;text-shadow:0 1px 10px rgba(0,0,0,0.55);">${escapeHtml(input.headline)}</p>`
    : ""
  const rule =
    kicker || headline
      ? `<div style="width:48px;height:4px;margin-top:14px;background-color:#f50000;line-height:4px;font-size:4px;">&nbsp;</div>`
      : ""

  return [
    `<tr>`,
    `<td class="hero-stage" background="${src}" bgcolor="#171717" width="640" height="${HERO_OVERLAY_HEIGHT}" valign="bottom" style="width:100%;max-width:640px;height:${HERO_OVERLAY_HEIGHT}px;background-color:#171717;background-image:url('${src}');background-repeat:no-repeat;background-position:center center;background-size:cover;">`,
    `<!--[if gte mso 9]>`,
    `<v:rect xmlns:v="urn:schemas-microsoft-com:vml" fill="true" stroke="false" style="width:640px;height:${HERO_OVERLAY_HEIGHT}px;">`,
    `<v:fill type="frame" src="${src}" color="#171717" />`,
    `<v:textbox inset="0,0,0,0">`,
    `<![endif]-->`,
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;height:${HERO_OVERLAY_HEIGHT}px;">`,
    `<tr>`,
    `<td class="hero-stage-pad" valign="bottom" style="padding:0 40px 32px;height:${HERO_OVERLAY_HEIGHT}px;">`,
    `<table class="hero-copy" role="presentation" width="360" cellspacing="0" cellpadding="0" border="0" style="width:360px;max-width:360px;">`,
    `<tr><td>`,
    kicker,
    headline,
    rule,
    `</td></tr></table>`,
    `</td>`,
    `</tr>`,
    `</table>`,
    `<!--[if gte mso 9]>`,
    `</v:textbox>`,
    `</v:rect>`,
    `<![endif]-->`,
    `</td>`,
    `</tr>`,
  ].join("")
}

function featureIcon(
  assets: ReturnType<typeof newsletterAssets>,
  icon?: NewsletterFeatureItem["icon"],
): { src: string; width: number; height: number } {
  if (icon === "calendar") return { src: assets.calendar, width: 51, height: 49 }
  if (icon === "flag") return { src: assets.flag, width: 62, height: 49 }
  return { src: assets.feedback, width: 58, height: 49 }
}

function bodyParagraphsHtml(text: string): string {
  const parts = text
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean)
  return parts
    .map((part, index) => {
      const html = escapeHtml(part).replaceAll("\n", "<br/>")
      const margin = index === parts.length - 1 ? "0" : "0 0 17px"
      return `<p style="margin:${margin};">${html}</p>`
    })
    .join("")
}

function defaultFeatures(): NewsletterFeatureItem[] {
  return [
    { icon: "feedback", title: "YOUR FEEDBACK", text: "Tell us what you thought about the weekend." },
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
  ]
}

function designedBodyCopy(): string {
  return "Hi {{first_name}},\n\nThank you for joining us at the Abu Dhabi Grand Prix. We hope the weekend delivered what you came for and that you had a great time with ZK.\n\nWe'd love to hear your feedback — good or bad — as it genuinely helps us continue to improve and look after you even better next time."
}

/** Older attended drafts still carry long pre-design copy — swap them for the designed thank-you body. */
function resolveBodyCopy(text: string | undefined): string {
  const raw = text?.trim()
  if (!raw) return designedBodyCopy()
  if (/hold your Yas Marina|Singapore, Monaco, or something further afield/i.test(raw)) {
    return designedBodyCopy()
  }
  return raw
}

export function isDarkNewsletter(body: NewsletterBody): boolean {
  return body.theme === "dark"
}

const DARK_RED = "#F90202"

function darkBodyParagraphsHtml(text: string): string {
  const parts = text
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean)
  return parts
    .map((part, index) => {
      const html = escapeHtml(part).replaceAll("\n", "<br/>")
      const isGreeting = index === 0 && /^Hi\b/i.test(part)
      if (isGreeting) {
        return `<p class="greeting" style="margin:0 0 18px;font-family:Arial,Helvetica,sans-serif;font-size:28px;line-height:34px;font-style:italic;font-weight:bold;color:#ffffff;">${html}</p>`
      }
      const margin = index === parts.length - 1 ? "0" : "0 0 16px"
      return `<p style="margin:${margin};font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:24px;color:#ffffff;">${html}</p>`
    })
    .join("")
}

function renderDarkNewsletterHtml(input: {
  body: NewsletterBody
  merge: NewsletterMerge
  origin: string
  token?: string | null
  campaign: string
  unsubscribeUrl: string
  assets: ReturnType<typeof newsletterAssets>
  wrap: (href: string) => string
}): { html: string; text: string } {
  const hero = input.body.blocks.find((b): b is NewsletterHeroBlock => b.type === "hero")
  const copy = input.body.blocks.find((b): b is NewsletterBodyBlock => b.type === "body")
  const cta = input.body.blocks.find((b): b is NewsletterCtaBlock => b.type === "cta")

  const preview = applyMergeTags(
    input.body.previewText?.trim() || "Thank you for joining us with ZK.",
    input.merge,
  )
  const heroUrl = hero?.imageUrl?.trim()
    ? resolveNewsletterHeroUrl(hero.imageUrl, input.assets)
    : input.assets.heroBAttended
  const heroKicker = hero?.kicker ? applyMergeTags(hero.kicker, input.merge) : ""
  const heroHeadline = hero?.headline ? applyMergeTags(hero.headline, input.merge) : ""
  const heroAlt = escapeHtml(
    [heroKicker, heroHeadline].filter(Boolean).join(" — ") || "ZK Sports & Entertainment",
  )
  const bodyText = applyMergeTags((copy?.text ?? "").trim() || "Hi {{first_name}},", input.merge)
  const ctaLabel = applyMergeTags(cta?.label?.trim() || "Reply to the team →", input.merge)
  const ctaHref = input.wrap(applyMergeTags(cta?.href?.trim() || DEFAULT_CTA_HREF, input.merge))
  const addressLines = BOOKING_SELLER.addressLines.join(", ")

  const textParts: string[] = [preview, "", heroKicker, heroHeadline, bodyText, "", `${ctaLabel}: ${ctaHref}`]

  const ctaHtml = [
    `<table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>`,
    `<td bgcolor="${DARK_RED}" style="background-color:${DARK_RED};">`,
    `<a class="cta" href="${escapeHtml(ctaHref)}" style="display:inline-block;padding:12px 20px;font-family:Arial,Helvetica,sans-serif;font-size:17px;line-height:21px;font-style:italic;font-weight:bold;letter-spacing:0.02em;color:#ffffff;text-decoration:none;">`,
    escapeHtml(ctaLabel),
    `</a></td></tr></table>`,
  ].join("")

  const html = `<!doctype html>
<html lang="en" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no,address=no,email=no,date=no,url=no">
<title>ZK Sports</title>
<!--[if mso]>
<xml>
<o:OfficeDocumentSettings>
<o:PixelsPerInch>96</o:PixelsPerInch>
</o:OfficeDocumentSettings>
</xml>
<![endif]-->
<style>
  body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
  table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; border-collapse: collapse; }
  img { border: 0; outline: none; text-decoration: none; -ms-interpolation-mode: bicubic; }
  a[x-apple-data-detectors] { color: inherit !important; text-decoration: none !important; }
  @media only screen and (max-width: 480px) {
    .body-pad { padding: 22px 22px 8px !important; }
    .cta-pad { padding: 18px 22px 16px !important; }
    .rule-pad { padding: 0 22px !important; }
    .footer-pad { padding: 20px 22px 28px !important; }
    .body-copy { font-size: 16px !important; line-height: 24px !important; }
    .greeting { font-size: 24px !important; line-height: 30px !important; }
    .cta { font-size: 16px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background-color:#eeeeee;font-family:Arial,Helvetica,sans-serif;">
<div style="display:none;font-size:1px;line-height:1px;color:#eeeeee;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">
  ${escapeHtml(preview)}
</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#eeeeee">
<tr>
<td align="center" bgcolor="#eeeeee" style="background-color:#eeeeee;">
<!--[if mso]>
<table role="presentation" width="640" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td>
<![endif]-->
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:640px;background:#080808;" bgcolor="#080808">
<tr>
<td bgcolor="#080808" style="padding:0;line-height:0;font-size:0;">
  <a href="${NEWSLETTER_WEB}" style="display:block;line-height:0;">
    <img src="${escapeHtml(heroUrl)}" width="640" alt="${heroAlt}" style="display:block;width:100%;max-width:640px;height:auto;border:0;outline:none;text-decoration:none;">
  </a>
</td>
</tr>
<tr>
<td class="body-pad body-copy" style="padding:28px 36px 8px;font-family:Arial,Helvetica,sans-serif;color:#ffffff;">
  ${darkBodyParagraphsHtml(bodyText)}
</td>
</tr>
<tr>
<td class="cta-pad" style="padding:20px 36px 18px;">
  ${ctaHtml}
</td>
</tr>
<tr>
<td class="rule-pad" style="padding:0 36px 4px;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
  <td style="height:2px;line-height:2px;font-size:2px;background-color:${DARK_RED};">&nbsp;</td>
  </tr></table>
</td>
</tr>
<tr>
<td class="footer-pad" style="padding:22px 36px 32px;color:#ffffff;font-family:Arial,Helvetica,sans-serif;">
  <p style="margin:0 0 10px;font-size:15px;line-height:20px;font-weight:bold;color:#ffffff;">ZK Sports &amp; Entertainment</p>
  <p style="margin:0 0 16px;font-size:12px;line-height:18px;color:#d4d4d4;">
    ${escapeHtml(BOOKING_SELLER.legalName)}<br>
    ${escapeHtml(addressLines)}<br>
    TRN ${escapeHtml(BOOKING_SELLER.trn)}
  </p>
  <p style="margin:0 0 16px;font-size:12px;line-height:18px;color:#ffffff;">
    <a href="mailto:${NEWSLETTER_EMAIL}" style="color:#ffffff;text-decoration:none;">${NEWSLETTER_EMAIL}</a>
    <span style="color:#777777;">&nbsp;|&nbsp;</span>
    <a href="${NEWSLETTER_WEB}" style="color:#ffffff;text-decoration:none;">zk-sports.com</a>
    <span style="color:#777777;">&nbsp;|&nbsp;</span>
    <a href="${NEWSLETTER_WHATSAPP_LINK}" style="color:#ffffff;text-decoration:none;">${NEWSLETTER_WHATSAPP}</a>
  </p>
  <p style="margin:0;font-size:12px;line-height:18px;">
    <a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#bdbdbd;text-decoration:underline;">Unsubscribe</a>
  </p>
</td>
</tr>
</table>
<!--[if mso]>
</td></tr></table>
<![endif]-->
</td>
</tr>
</table>
${
  input.token
    ? `<img src="${escapeHtml(openPixelUrl(input.origin, input.token))}" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px"/>`
    : ""
}
</body>
</html>`

  textParts.push("Unsubscribe: " + input.unsubscribeUrl)
  return { html, text: textParts.filter(Boolean).join("\n").trim() }
}

/**
 * Renders the designed ZK newsletter HTML (640px table layout).
 * Hero artwork carries the headline; body / features / CTA stay editable via NewsletterBody blocks.
 */
export function renderNewsletterHtml(input: {
  body: NewsletterBody
  merge: NewsletterMerge
  origin: string
  token?: string | null
  campaign: string
  unsubscribeUrl: string
}): { html: string; text: string } {
  const wrap = (href: string) => {
    if (!input.token || !isTrackableHttpUrl(href)) return href
    return clickWrapUrl(input.origin, input.token, href, input.campaign)
  }

  // Local preview uses the request origin so /images/newsletter/* loads.
  // Production sends use getServerSiteOrigin() → zk-sports.trade once deployed.
  const assetOrigin =
    /localhost|127\.0\.0\.1/i.test(input.origin) || !input.origin.startsWith("http")
      ? input.origin || PUBLIC_ASSET_ORIGIN
      : input.origin
  const assets = newsletterAssets(assetOrigin.startsWith("http") ? assetOrigin : PUBLIC_ASSET_ORIGIN)

  if (isDarkNewsletter(input.body)) {
    return renderDarkNewsletterHtml({ ...input, assets, wrap })
  }

  const hero = input.body.blocks.find((b): b is NewsletterHeroBlock => b.type === "hero")
  const copy = input.body.blocks.find((b): b is NewsletterBodyBlock => b.type === "body")
  const features = input.body.blocks.find((b): b is NewsletterFeaturesBlock => b.type === "features")
  const cta = input.body.blocks.find((b): b is NewsletterCtaBlock => b.type === "cta")
  const events = input.body.blocks.find((b): b is NewsletterEventsBlock => b.type === "events")
  // Designed template has no grey offer callout — omit even if an old draft still stores one.

  const preview = applyMergeTags(
    input.body.previewText?.trim() ||
      "We hope you enjoyed Abu Dhabi. Share your feedback and explore early-bird rates for 2027.",
    input.merge,
  )
  const heroUrl = resolveNewsletterHeroUrl(hero?.imageUrl, assets)
  const heroKicker = hero?.kicker ? applyMergeTags(hero.kicker, input.merge) : ""
  const heroHeadline = hero?.headline ? applyMergeTags(hero.headline, input.merge) : ""
  const showTitleBelow = Boolean(hero?.titleBelow && (heroKicker || heroHeadline))
  const showHeroOverlay =
    !showTitleBelow && !isBakedHeadlineHero(hero?.imageUrl) && Boolean(heroKicker || heroHeadline)
  const heroAlt = escapeHtml(
    [heroKicker, heroHeadline].filter(Boolean).join(" — ") || "Abu Dhabi Grand Prix — Thank you for joining us",
  )
  const bodyText = applyMergeTags(resolveBodyCopy(copy?.text), input.merge)
  const featureItems = (features?.items?.length ? features.items : [])
    .slice(0, 3)
    .map((item) => ({
      ...item,
      title: applyMergeTags(item.title, input.merge),
      text: applyMergeTags(item.text, input.merge),
    }))

  const ctaLabel = applyMergeTags(cta?.label?.trim() || "Reply to the team →", input.merge)
  const ctaHref = wrap(applyMergeTags(cta?.href?.trim() || DEFAULT_CTA_HREF, input.merge))
  const ctaNote = cta?.note?.trim()
    ? applyMergeTags(cta.note, input.merge)
    : features?.items?.length
      ? applyMergeTags(
          "Whether it's Abu Dhabi again, another F1 race, or a different major event, just reply to this email and we'll take care of the rest.",
          input.merge,
        )
      : ""
  const noteAccent = Boolean(cta?.noteAccent)

  const textParts: string[] = [preview, "", heroKicker, heroHeadline, bodyText, ""]
  for (const item of featureItems) textParts.push(`${item.title}: ${item.text}`)
  textParts.push(`${ctaLabel}: ${ctaHref}`, ctaNote)

  const titleBelowHtml = showTitleBelow
    ? [
        `<tr><td style="padding:0 0 18px;">`,
        heroKicker
          ? `<p style="margin:0 0 10px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:18px;font-weight:bold;letter-spacing:0.12em;text-transform:uppercase;color:#ed0000;">${escapeHtml(heroKicker)}</p>`
          : "",
        heroHeadline
          ? `<h1 style="margin:0 0 12px;font-family:Arial,Helvetica,sans-serif;font-size:28px;line-height:34px;font-weight:bold;color:#101010;">${escapeHtml(heroHeadline)}</h1>`
          : "",
        `<div style="width:40px;height:3px;background:#ed0000;line-height:3px;font-size:3px;">&nbsp;</div>`,
        `</td></tr>`,
      ].join("")
    : ""

  const featureCols = featureItems
    .map((item, index) => {
      const icon = featureIcon(assets, item.icon ?? (["feedback", "calendar", "flag"] as const)[index])
      const isLast = index === featureItems.length - 1
      const width = index === 1 ? "34%" : "33%"
      const padding = index === 0 ? "0 9px 0 0" : index === 1 ? "0 10px" : "0 0 0 9px"
      const border = isLast ? "" : "border-right:1px solid #d2d2d2;"
      const lastClass = isLast ? " last-feature" : ""
      return [
        `<td class="feature${lastClass}" width="${width}" valign="top" align="center" style="width:${width};padding:${padding};${border}">`,
        `<img src="${escapeHtml(icon.src)}" width="${icon.width}" height="${icon.height}" alt="" style="display:block;margin:0 auto 10px;">`,
        `<p style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:19px;font-weight:bold;color:#101010;margin:0 0 9px;">${escapeHtml(item.title.toUpperCase())}</p>`,
        `<p class="feature-copy" style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:19px;color:#101010;margin:0;">${escapeHtml(item.text)}</p>`,
        `</td>`,
      ].join("")
    })
    .join("")

  const featuresHtml = featureItems.length
    ? [
        `<tr><td style="padding:33px 0 32px;">`,
        `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="table-layout:fixed;"><tr>`,
        featureCols,
        `</tr></table></td></tr>`,
      ].join("")
    : ""

  const ctaNoteHtml = ctaNote
    ? noteAccent
      ? [
          `<tr><td align="center" style="padding-top:14px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:22px;font-style:italic;color:#ed0000;">`,
          `<img src="${escapeHtml(assets.feedback)}" alt="" width="18" height="15" style="display:inline-block;width:18px;height:auto;border:0;vertical-align:-2px;margin-right:7px;">`,
          escapeHtml(ctaNote),
          `</td></tr>`,
        ].join("")
      : `<tr><td align="center" style="padding-top:14px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:22px;font-style:italic;color:#171717;">${escapeHtml(ctaNote)}</td></tr>`
    : ""

  let eventsHtml = ""
  if (events?.items?.length) {
    const rows = events.items
      .map((item) => {
        const href = item.href ? wrap(item.href) : ""
        textParts.push([item.name, item.dates, href].filter(Boolean).join(" — "))
        return [
          `<tr><td style="padding:12px 0 0;font-family:Arial,Helvetica,sans-serif;">`,
          item.imageUrl
            ? `<img src="${escapeHtml(item.imageUrl)}" alt="" width="542" style="display:block;width:100%;max-width:542px;height:auto;border:0;margin:0 0 8px;">`
            : "",
          `<p style="margin:0 0 4px;font-size:16px;line-height:20px;font-weight:bold;color:#101010;">${escapeHtml(item.name)}</p>`,
          item.dates
            ? `<p style="margin:0 0 6px;font-size:13px;line-height:18px;color:#555555;">${escapeHtml(item.dates)}</p>`
            : "",
          href
            ? `<p style="margin:0;"><a href="${escapeHtml(href)}" style="color:#ed0000;font-size:13px;font-weight:bold;text-decoration:none;">Find out more →</a></p>`
            : "",
          `</td></tr>`,
        ].join("")
      })
      .join("")
    eventsHtml = `<tr><td style="padding-top:18px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">${rows}</table></td></tr>`
  }

  const addressLines = BOOKING_SELLER.addressLines.join(", ")

  const html = `<!doctype html>
<html lang="en" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no,address=no,email=no,date=no,url=no">
<title>ZK Sports</title>
<!--[if mso]>
<xml>
<o:OfficeDocumentSettings>
<o:PixelsPerInch>96</o:PixelsPerInch>
</o:OfficeDocumentSettings>
</xml>
<![endif]-->
<style>
  body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
  table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; border-collapse: collapse; }
  img { border: 0; outline: none; text-decoration: none; -ms-interpolation-mode: bicubic; }
  a[x-apple-data-detectors] { color: inherit !important; text-decoration: none !important; }
  @media only screen and (max-width: 480px) {
    .body-pad { padding: 24px 23px 26px !important; }
    .footer-pad { padding: 22px 23px 25px !important; }
    .body-copy { font-size: 16px !important; line-height: 24px !important; }
    .feature { display: block !important; width: 100% !important; border-right: 0 !important; border-bottom: 1px solid #dddddd; padding: 17px 0 !important; }
    .last-feature { border-bottom: 0 !important; }
    .feature-copy { font-size: 15px !important; line-height: 21px !important; }
    .contact { display: block !important; width: 100% !important; border-right: 0 !important; padding: 5px 0 !important; }
    .cta { font-size: 18px !important; }
    .hero-stage { height: 220px !important; }
    .hero-stage-pad { height: 220px !important; padding: 0 24px 24px !important; }
    .hero-copy { width: 100% !important; max-width: 100% !important; }
    .footer-logo { text-align: left !important; }
    .footer-logo a { display: block !important; }
    .footer-logo img { margin: 0 !important; max-width: 160px !important; width: 160px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background-color:#eeeeee;font-family:Arial,Helvetica,sans-serif;">
<div style="display:none;font-size:1px;line-height:1px;color:#eeeeee;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">
  ${escapeHtml(preview)}
</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#eeeeee">
<tr>
<td align="center">
<!--[if mso]>
<table role="presentation" width="640" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td>
<![endif]-->
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:640px;background:#ffffff;" bgcolor="#ffffff">
<tr>
<td bgcolor="#080808" style="padding:0;line-height:0;font-size:0;border-bottom:4px solid #f50000;">
  <a href="${NEWSLETTER_WEB}" style="display:block;line-height:0;">
    <img src="${escapeHtml(assets.header)}" width="640" alt="ZK Sports &amp; Entertainment" style="display:block;width:100%;max-width:640px;height:auto;border:0;">
  </a>
</td>
</tr>
${
  showHeroOverlay
    ? heroOverlayHtml({ heroUrl, kicker: heroKicker, headline: heroHeadline })
    : `<tr>
<td bgcolor="#171717" style="padding:0;line-height:0;font-size:0;">
  <img src="${escapeHtml(heroUrl)}" width="640" alt="${heroAlt}" style="display:block;width:100%;max-width:640px;height:auto;border:0;outline:none;text-decoration:none;">
</td>
</tr>`
}
<tr>
<td class="body-pad" style="padding:19px 49px 25px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
${titleBelowHtml}
<tr>
<td class="body-copy" style="font-family:Arial,Helvetica,sans-serif;font-size:18px;line-height:23px;color:#101010;${showTitleBelow ? "padding-top:18px;" : ""}">
  ${bodyParagraphsHtml(bodyText)}
</td>
</tr>
${featuresHtml}
<tr>
<td style="padding-top:${featureItems.length ? "0" : "28px"};">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
<td bgcolor="#ed0000" align="center" style="border-radius:9px;background-color:#ed0000;">
  <a class="cta" href="${escapeHtml(ctaHref)}" style="display:block;border:1px solid #ed0000;border-radius:9px;padding:14px 9px;font-family:Arial,Helvetica,sans-serif;font-size:21px;line-height:24px;font-weight:bold;text-decoration:none;color:#ffffff;mso-padding-alt:0;text-align:center;">
    <!--[if mso]>&nbsp;<![endif]-->
    ${escapeHtml(ctaLabel.replace(/\s*→\s*$/, "")).trim()}&nbsp; →
    <!--[if mso]>&nbsp;<![endif]-->
  </a>
</td>
</tr></table>
</td>
</tr>
${ctaNoteHtml}
${eventsHtml}
</table>
</td>
</tr>
<tr>
<td class="footer-pad" bgcolor="#080808" style="border-top:4px solid #f50000;padding:22px 46px 28px;color:#ffffff;font-family:Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 18px;">
  <tr>
  <td class="footer-logo" align="center" style="padding:0;line-height:0;font-size:0;text-align:center;">
    <a href="${NEWSLETTER_WEB}" style="display:inline-block;text-decoration:none;line-height:0;">
      <img src="${escapeHtml(assets.logoFooter)}" width="220" alt="ZK Sports &amp; Entertainment" style="display:block;width:220px;max-width:55%;height:auto;border:0;margin-left:auto;margin-right:auto;">
    </a>
  </td>
  </tr>
  </table>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
  <tr>
  <td class="contact" valign="middle" style="border-right:1px solid #777777;padding:0 10px 0 0;white-space:nowrap;">
    <a href="mailto:${NEWSLETTER_EMAIL}" style="font-size:13px;line-height:22px;color:#ffffff;text-decoration:none;">
      <img src="${escapeHtml(assets.mail)}" alt="" width="21" style="vertical-align:middle;margin-right:6px;">
      ${NEWSLETTER_EMAIL}
    </a>
  </td>
  <td class="contact" valign="middle" style="border-right:1px solid #777777;padding:0 10px;white-space:nowrap;">
    <a href="${NEWSLETTER_WEB}" style="font-size:13px;line-height:22px;color:#ffffff;text-decoration:none;">
      <img src="${escapeHtml(assets.web)}" alt="" width="21" style="vertical-align:middle;margin-right:6px;">
      zk-sports.com
    </a>
  </td>
  <td class="contact" valign="middle" style="padding-left:10px;white-space:nowrap;">
    <a href="${NEWSLETTER_WHATSAPP_LINK}" style="font-size:13px;line-height:22px;color:#ffffff;text-decoration:none;">
      <img src="${escapeHtml(assets.whatsapp)}" alt="" width="21" style="vertical-align:middle;margin-right:6px;">
      ${NEWSLETTER_WHATSAPP}
    </a>
  </td>
  </tr>
  </table>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:16px 0 14px;">
  <tr>
  <td style="border-top:1px solid #555555;font-size:0;line-height:0;height:1px;">&nbsp;</td>
  </tr>
  </table>
  <p style="font-size:13px;line-height:19px;margin:0;color:#e4e4e4;">
    ${escapeHtml(BOOKING_SELLER.legalName)}<br>
    ${escapeHtml(addressLines)}<br>
    TRN ${escapeHtml(BOOKING_SELLER.trn)}
  </p>
  <p style="margin:17px 0 0;font-size:12px;line-height:18px;">
    <a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#dddddd;text-decoration:underline;">Unsubscribe</a>
  </p>
</td>
</tr>
</table>
<!--[if mso]>
</td></tr></table>
<![endif]-->
</td>
</tr>
</table>
${
  input.token
    ? `<img src="${escapeHtml(openPixelUrl(input.origin, input.token))}" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px"/>`
    : ""
}
</body>
</html>`

  textParts.push("Unsubscribe: " + input.unsubscribeUrl)
  return { html, text: textParts.filter(Boolean).join("\n").trim() }
}

export function emptyNewsletterBody(): NewsletterBody {
  return {
    previewText: "We hope you enjoyed Abu Dhabi. Share your feedback and explore early-bird rates for 2027.",
    blocks: [
      {
        type: "hero",
        kicker: "Abu Dhabi Grand Prix",
        headline: "Thank you for joining us",
        imageUrl: NEWSLETTER_ASSET.hero,
      },
      {
        type: "body",
        text: designedBodyCopy(),
      },
      {
        type: "features",
        items: defaultFeatures(),
      },
      {
        type: "cta",
        label: "Reply to the team →",
        href: DEFAULT_CTA_HREF,
        note: "Whether it's Abu Dhabi again, another F1 race, or a different major event, just reply to this email and we'll take care of the rest.",
      },
    ],
  }
}
