import { createHmac } from "crypto"
import { safeEqualStrings } from "@/lib/crypto/timing-safe"

function secret(): string {
  return (
    process.env.MARKETING_UNSUBSCRIBE_SECRET?.trim() ||
    process.env.RESEND_API_KEY?.trim() ||
    "zk-marketing-unsub-dev"
  )
}

export function normalizeMarketingEmail(email: string | null | undefined): string {
  return (email ?? "").trim().toLowerCase()
}

export function marketingUnsubscribeToken(email: string): string {
  const normalized = normalizeMarketingEmail(email)
  const payload = Buffer.from(normalized, "utf8").toString("base64url")
  const mac = createHmac("sha256", secret()).update(normalized).digest("base64url")
  return `${payload}.${mac}`
}

export function marketingUnsubscribeUrl(origin: string, email: string): string {
  const base = origin.replace(/\/$/, "")
  return `${base}/api/marketing/unsubscribe?t=${encodeURIComponent(marketingUnsubscribeToken(email))}`
}

export function emailFromUnsubscribeToken(token: string | null | undefined): string | null {
  const raw = (token ?? "").trim()
  const dot = raw.indexOf(".")
  if (dot <= 0) return null
  const payload = raw.slice(0, dot)
  const mac = raw.slice(dot + 1)
  let email = ""
  try {
    email = Buffer.from(payload, "base64url").toString("utf8")
  } catch {
    return null
  }
  const normalized = normalizeMarketingEmail(email)
  if (!normalized.includes("@")) return null
  const expected = createHmac("sha256", secret()).update(normalized).digest("base64url")
  if (!safeEqualStrings(mac, expected)) return null
  return normalized
}
