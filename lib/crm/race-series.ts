/** Strip a trailing season year so `abu-dhabi-2026` and `abu-dhabi-2027` share a circuit. */
export function raceSeriesKey(raceId: string | null | undefined): string {
  const id = (raceId ?? "").trim().toLowerCase()
  if (!id) return ""
  return normalizeRaceSeriesKey(id.replace(/-\d{4}$/, ""))
}

/** Collapse catalog aliases so priority matching works (DB uses `abudhabi`, filters use `abu-dhabi`). */
export function normalizeRaceSeriesKey(seriesKey: string): string {
  const key = seriesKey.trim().toLowerCase()
  if (key === "abudhabi" || key === "abu_dhabi") return "abu-dhabi"
  if (key === "vegas") return "las-vegas"
  return key
}

export function raceMatchesSeries(raceId: string | null | undefined, seriesKey: string): boolean {
  const series = normalizeRaceSeriesKey(seriesKey)
  if (!series) return false
  return raceSeriesKey(raceId) === series
}

export function raceMatchesFilter(
  raceId: string | null | undefined,
  filter: { raceIds?: string[]; seriesKeys?: string[] },
): boolean {
  const id = (raceId ?? "").trim()
  if (!id) return false
  const raceIds = (filter.raceIds ?? []).map((value) => value.trim()).filter(Boolean)
  const seriesKeys = (filter.seriesKeys ?? []).map((value) => value.trim().toLowerCase()).filter(Boolean)
  if (raceIds.length === 0 && seriesKeys.length === 0) return true
  if (raceIds.includes(id)) return true
  return seriesKeys.some((key) => raceMatchesSeries(id, key))
}

export const PRIORITY_RACE_SERIES = [
  "abu-dhabi",
  "singapore",
  "monaco",
  "australia",
  "mexico",
  "las-vegas",
] as const

export function isPriorityRaceSeries(seriesKey: string | null | undefined): boolean {
  const key = normalizeRaceSeriesKey(seriesKey ?? "")
  return (PRIORITY_RACE_SERIES as readonly string[]).includes(key)
}

export function raceSeriesPriority(seriesKey: string): number {
  const key = normalizeRaceSeriesKey(seriesKey)
  const index = (PRIORITY_RACE_SERIES as readonly string[]).indexOf(key)
  return index === -1 ? PRIORITY_RACE_SERIES.length : index
}
