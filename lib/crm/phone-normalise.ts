export type PhoneCountry = {
  code: string
  name: string
  dial: string
  aliases?: string[]
  /** National significant number (no trunk prefix) for any valid line. */
  national: RegExp
  /** Mobile numbers only — the only shape accepted when the row has no country. */
  mobile: RegExp
  /** Domestic trunk prefix people type before the national number (e.g. 0 in the UK). */
  trunk?: string
}

export const PHONE_COUNTRIES: PhoneCountry[] = [
  { code: "AE", name: "United Arab Emirates", dial: "971", aliases: ["UAE", "U.A.E", "Emirates", "Dubai", "Abu Dhabi"], national: /^(5[024568]\d{7}|[234679]\d{7})$/, mobile: /^5[024568]\d{7}$/, trunk: "0" },
  { code: "GB", name: "United Kingdom", dial: "44", aliases: ["UK", "U.K", "Great Britain", "Britain", "England", "Scotland", "Wales", "Northern Ireland"], national: /^(7\d{9}|[1-3]\d{8,9})$/, mobile: /^7\d{9}$/, trunk: "0" },
  { code: "US", name: "United States", dial: "1", aliases: ["USA", "U.S.A", "US", "U.S", "America", "United States of America"], national: /^[2-9]\d{2}[2-9]\d{6}$/, mobile: /^[2-9]\d{2}[2-9]\d{6}$/ },
  { code: "CA", name: "Canada", dial: "1", national: /^[2-9]\d{2}[2-9]\d{6}$/, mobile: /^[2-9]\d{2}[2-9]\d{6}$/ },
  { code: "SA", name: "Saudi Arabia", dial: "966", aliases: ["KSA", "Saudi"], national: /^(5\d{8}|1\d{7,8})$/, mobile: /^5\d{8}$/, trunk: "0" },
  { code: "QA", name: "Qatar", dial: "974", national: /^[3-7]\d{7}$/, mobile: /^[3567]\d{7}$/ },
  { code: "BH", name: "Bahrain", dial: "973", national: /^[136-9]\d{7}$/, mobile: /^[369]\d{7}$/ },
  { code: "KW", name: "Kuwait", dial: "965", national: /^[1-9]\d{7}$/, mobile: /^[569]\d{7}$/ },
  { code: "OM", name: "Oman", dial: "968", national: /^[279]\d{7}$/, mobile: /^[79]\d{7}$/ },
  { code: "JO", name: "Jordan", dial: "962", national: /^(7[789]\d{7}|[2-6]\d{7})$/, mobile: /^7[789]\d{7}$/, trunk: "0" },
  { code: "LB", name: "Lebanon", dial: "961", national: /^(3\d{6}|7[01689]\d{6}|[1-9]\d{6,7})$/, mobile: /^(3\d{6}|7[01689]\d{6})$/, trunk: "0" },
  { code: "EG", name: "Egypt", dial: "20", national: /^(1[0125]\d{8}|[2-9]\d{7,8})$/, mobile: /^1[0125]\d{8}$/, trunk: "0" },
  { code: "IN", name: "India", dial: "91", national: /^[6-9]\d{9}$/, mobile: /^[6-9]\d{9}$/, trunk: "0" },
  { code: "PK", name: "Pakistan", dial: "92", national: /^3\d{9}$/, mobile: /^3\d{9}$/, trunk: "0" },
  { code: "PH", name: "Philippines", dial: "63", national: /^(9\d{9}|[2-8]\d{7,8})$/, mobile: /^9\d{9}$/, trunk: "0" },
  { code: "SG", name: "Singapore", dial: "65", national: /^[3689]\d{7}$/, mobile: /^[89]\d{7}$/ },
  { code: "HK", name: "Hong Kong", dial: "852", national: /^[2-9]\d{7}$/, mobile: /^[4-9]\d{7}$/ },
  { code: "CN", name: "China", dial: "86", national: /^1[3-9]\d{9}$/, mobile: /^1[3-9]\d{9}$/, trunk: "0" },
  { code: "JP", name: "Japan", dial: "81", national: /^[1-9]\d{8,9}$/, mobile: /^[789]0\d{8}$/, trunk: "0" },
  { code: "KR", name: "South Korea", dial: "82", aliases: ["Korea"], national: /^1\d{8,9}$/, mobile: /^1\d{8,9}$/, trunk: "0" },
  { code: "AU", name: "Australia", dial: "61", national: /^[2-478]\d{8}$/, mobile: /^4\d{8}$/, trunk: "0" },
  { code: "NZ", name: "New Zealand", dial: "64", national: /^(2\d{7,9}|[3-9]\d{7})$/, mobile: /^2\d{7,9}$/, trunk: "0" },
  { code: "ZA", name: "South Africa", dial: "27", national: /^[1-8]\d{8}$/, mobile: /^[6-8]\d{8}$/, trunk: "0" },
  { code: "RU", name: "Russia", dial: "7", aliases: ["Russian Federation"], national: /^[3489]\d{9}$/, mobile: /^9\d{9}$/, trunk: "8" },
  { code: "KZ", name: "Kazakhstan", dial: "7", national: /^7\d{9}$/, mobile: /^7\d{9}$/, trunk: "8" },
  { code: "TR", name: "Turkey", dial: "90", aliases: ["Türkiye", "Turkiye"], national: /^[2-5]\d{9}$/, mobile: /^5\d{9}$/, trunk: "0" },
  { code: "FR", name: "France", dial: "33", national: /^[1-9]\d{8}$/, mobile: /^[67]\d{8}$/, trunk: "0" },
  { code: "MC", name: "Monaco", dial: "377", national: /^(4\d{7}|6\d{8}|9\d{7})$/, mobile: /^(4\d{7}|6\d{8})$/ },
  { code: "IT", name: "Italy", dial: "39", national: /^(3\d{8,9}|0\d{5,10})$/, mobile: /^3\d{8,9}$/ },
  { code: "ES", name: "Spain", dial: "34", national: /^[6-9]\d{8}$/, mobile: /^[67]\d{8}$/ },
  { code: "PT", name: "Portugal", dial: "351", national: /^[29]\d{8}$/, mobile: /^9\d{8}$/ },
  { code: "DE", name: "Germany", dial: "49", national: /^(1[5-7]\d{8,9}|[2-9]\d{5,10})$/, mobile: /^1[5-7]\d{8,9}$/, trunk: "0" },
  { code: "AT", name: "Austria", dial: "43", national: /^[1-9]\d{5,12}$/, mobile: /^6\d{8,12}$/, trunk: "0" },
  { code: "CH", name: "Switzerland", dial: "41", national: /^[1-9]\d{8}$/, mobile: /^7[5-9]\d{7}$/, trunk: "0" },
  { code: "NL", name: "Netherlands", dial: "31", aliases: ["Holland", "The Netherlands"], national: /^[1-9]\d{8}$/, mobile: /^6\d{8}$/, trunk: "0" },
  { code: "BE", name: "Belgium", dial: "32", national: /^(4\d{8}|[1-9]\d{7})$/, mobile: /^4\d{8}$/, trunk: "0" },
  { code: "IE", name: "Ireland", dial: "353", national: /^(8[3-9]\d{7}|[1-9]\d{6,8})$/, mobile: /^8[3-9]\d{7}$/, trunk: "0" },
  { code: "SE", name: "Sweden", dial: "46", national: /^[1-9]\d{6,9}$/, mobile: /^7\d{8}$/, trunk: "0" },
  { code: "NO", name: "Norway", dial: "47", national: /^[2-9]\d{7}$/, mobile: /^[49]\d{7}$/ },
  { code: "DK", name: "Denmark", dial: "45", national: /^[2-9]\d{7}$/, mobile: /^[2-9]\d{7}$/ },
  { code: "FI", name: "Finland", dial: "358", national: /^[1-9]\d{5,10}$/, mobile: /^(4\d{6,9}|50\d{4,8})$/, trunk: "0" },
  { code: "PL", name: "Poland", dial: "48", national: /^[1-9]\d{8}$/, mobile: /^[4-8]\d{8}$/ },
  { code: "HU", name: "Hungary", dial: "36", national: /^[1-9]\d{7,8}$/, mobile: /^[237]0\d{7}$/, trunk: "06" },
  { code: "GR", name: "Greece", dial: "30", national: /^[26]\d{9}$/, mobile: /^69\d{8}$/ },
  { code: "AZ", name: "Azerbaijan", dial: "994", national: /^[1-9]\d{8}$/, mobile: /^(5[015]|7[07]|99)\d{7}$/, trunk: "0" },
  { code: "BR", name: "Brazil", dial: "55", national: /^[1-9]{2}9?\d{8}$/, mobile: /^[1-9]{2}9\d{8}$/, trunk: "0" },
  { code: "MX", name: "Mexico", dial: "52", national: /^\d{10}$/, mobile: /^\d{10}$/ },
]

function countryKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z]/g, "")
}

const COUNTRY_BY_KEY = new Map<string, PhoneCountry>()
for (const country of PHONE_COUNTRIES) {
  COUNTRY_BY_KEY.set(countryKey(country.name), country)
  for (const alias of country.aliases ?? []) {
    if (!COUNTRY_BY_KEY.has(countryKey(alias))) COUNTRY_BY_KEY.set(countryKey(alias), country)
  }
}
for (const country of PHONE_COUNTRIES) {
  const isoKey = countryKey(country.code)
  if (!COUNTRY_BY_KEY.has(isoKey)) COUNTRY_BY_KEY.set(isoKey, country)
}

/** Country name, alias or ISO code to a phone country; null when unknown. */
export function resolvePhoneCountry(value: string | null | undefined): PhoneCountry | null {
  const raw = (value ?? "").trim()
  if (!raw) return null
  return COUNTRY_BY_KEY.get(countryKey(raw)) ?? null
}

export type PhoneStatus = "empty" | "certain" | "check"

export type NormalisedPhone = {
  /** What to save: E.164 when certain, otherwise the number exactly as typed. */
  value: string | null
  /** Original cell value, trimmed. */
  raw: string | null
  status: PhoneStatus
  country: PhoneCountry | null
  reason: string | null
}

function stripTrunk(national: string, country: PhoneCountry): string {
  if (country.trunk && national.startsWith(country.trunk)) return national.slice(country.trunk.length)
  return national
}

function matchInternational(digits: string): { country: PhoneCountry; national: string } | null {
  for (const length of [1, 2, 3]) {
    const dial = digits.slice(0, length)
    const rest = digits.slice(length)
    for (const country of PHONE_COUNTRIES) {
      if (country.dial !== dial) continue
      const national = country.code === "IT" ? rest : rest.replace(/^0/, "")
      if (country.national.test(national)) return { country, national }
    }
  }
  return null
}

function knownDial(digits: string): boolean {
  return PHONE_COUNTRIES.some((country) => digits.startsWith(country.dial))
}

/**
 * Turns a phone cell into a saved value without guessing. A number is only rewritten to
 * +E.164 when the shape proves the country; everything else keeps the typed value and is
 * flagged for staff to check.
 */
export function normaliseBulkPhone(
  input: string | null | undefined,
  options: { country?: string | null; defaultCountry?: string | null } = {},
): NormalisedPhone {
  const raw = (input ?? "").trim().replace(/^'+/, "").trim()
  if (!raw) return { value: null, raw: null, status: "empty", country: null, reason: null }

  const rowCountry = resolvePhoneCountry(options.country)
  const fallback = resolvePhoneCountry(options.defaultCountry)
  const check = (reason: string, country: PhoneCountry | null = null): NormalisedPhone => ({
    value: raw,
    raw,
    status: "check",
    country,
    reason,
  })

  if (/[a-z]/i.test(raw.replace(/\b(ext|x)\.?\s*\d+$/i, ""))) {
    return check("Phone contains letters.")
  }
  const compact = raw.replace(/[\s().\-/]/g, "")
  const digits = compact.replace(/\D/g, "")
  if (!digits) return check("Phone has no digits.")

  const international = compact.startsWith("+") || compact.startsWith("00")
  if (international) {
    const full = compact.startsWith("00") ? digits.slice(2) : digits
    const hit = matchInternational(full)
    if (hit) {
      return { value: `+${hit.country.dial}${hit.national}`, raw, status: "certain", country: hit.country, reason: null }
    }
    if (knownDial(full)) {
      return { ...check("Country code is there but the number is the wrong length or shape."), value: `+${full}` }
    }
    return { ...check("Country code not recognised."), value: `+${full}` }
  }

  if (rowCountry) {
    if (
      fallback &&
      fallback.code !== rowCountry.code &&
      fallback.mobile.test(stripTrunk(digits, fallback))
    ) {
      return check(
        `No country code. Country says ${rowCountry.name} but it looks like a ${fallback.name} mobile.`,
        rowCountry,
      )
    }
    if (digits.startsWith(rowCountry.dial)) {
      const rest = digits.slice(rowCountry.dial.length)
      if (rowCountry.national.test(rest)) {
        return { value: `+${rowCountry.dial}${rest}`, raw, status: "certain", country: rowCountry, reason: null }
      }
    }
    const national = stripTrunk(digits, rowCountry)
    if (rowCountry.national.test(national)) {
      return { value: `+${rowCountry.dial}${national}`, raw, status: "certain", country: rowCountry, reason: null }
    }
    return check(`No country code and it does not fit a ${rowCountry.name} number.`, rowCountry)
  }

  if (fallback) {
    if (digits.startsWith(fallback.dial)) {
      const rest = digits.slice(fallback.dial.length)
      if (fallback.national.test(rest)) {
        return { value: `+${fallback.dial}${rest}`, raw, status: "certain", country: fallback, reason: null }
      }
    }
    const national = stripTrunk(digits, fallback)
    if (fallback.mobile.test(national)) {
      return { value: `+${fallback.dial}${national}`, raw, status: "certain", country: fallback, reason: null }
    }
  }
  return check("No country code and no country on the row.")
}

/** Digits used to compare phones for duplicates; leading zeros dropped. */
export function phoneMatchDigits(value: string | null | undefined): string {
  return (value ?? "").replace(/\D/g, "").replace(/^0+/, "")
}

/**
 * Same number when the digits are equal, or one ends with the other and the shorter part
 * still has 9+ digits (a stored local number against the same number with its country code).
 */
export function phonesMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = phoneMatchDigits(a)
  const right = phoneMatchDigits(b)
  if (left.length < 8 || right.length < 8) return false
  if (left === right) return true
  const [shorter, longer] = left.length <= right.length ? [left, right] : [right, left]
  return shorter.length >= 9 && longer.endsWith(shorter)
}
