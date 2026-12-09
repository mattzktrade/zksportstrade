import type { Package, Race } from "@/lib/types/catalog"
import { bookableEventDateFrom } from "@/lib/catalog/bookable-events"
import { isFormula1CatalogEvent } from "@/lib/catalog/event-categories"
import { seasonFromRaceId } from "@/lib/catalog/season-rollover"

export const PORTAL_CATALOG_SEASONS = [2026, 2027] as const
export type PortalCatalogSeasonYear = (typeof PORTAL_CATALOG_SEASONS)[number]
export const DEFAULT_PORTAL_SEASON: PortalCatalogSeasonYear = 2027

export type CatalogSeasonSlice = {
  year: PortalCatalogSeasonYear
  label: string
  races: Race[]
  packages: Package[]
  /** Shown under season tabs when dates are not confirmed yet. */
  datesNote?: string
}

export type PortalCatalog = {
  seasons: CatalogSeasonSlice[]
  defaultSeasonYear: PortalCatalogSeasonYear
}

export function getSeasonSlice(catalog: PortalCatalog, year: number): CatalogSeasonSlice | undefined {
  return catalog.seasons.find((s) => s.year === year)
}

/** Prefer 2027 when that slice exists; otherwise the first season that still has races. */
export function resolveDefaultSeasonYear(seasons: CatalogSeasonSlice[]): PortalCatalogSeasonYear {
  if (seasons.some((s) => s.year === DEFAULT_PORTAL_SEASON)) return DEFAULT_PORTAL_SEASON
  return seasons[0]?.year ?? DEFAULT_PORTAL_SEASON
}

export function packageIdsForRaces(races: Race[]): Set<string> {
  return new Set(races.map((r) => r.id))
}

export function filterPackagesForRaces(packages: Package[], races: Race[]): Package[] {
  const raceIds = packageIdsForRaces(races)
  return packages.filter((p) => p.raceId && raceIds.has(p.raceId))
}

/** Upcoming F1 races only, grouped by season year. Past weekends drop off the portal. */
export function buildPortalSeasonSlices(
  allRaces: Race[],
  allPackages: Package[],
  bookableFrom = bookableEventDateFrom(),
): CatalogSeasonSlice[] {
  const slices: CatalogSeasonSlice[] = []

  for (const year of PORTAL_CATALOG_SEASONS) {
    const seasonRaces = allRaces
      .filter((r) => (r.season ?? seasonFromRaceId(r.id)) === year)
      .filter((r) => r.date >= bookableFrom)
      .filter((r) => isFormula1CatalogEvent(r.category))
      .filter((r) => allPackages.some((pkg) => pkg.raceId === r.id))
      .sort((a, b) => a.date.localeCompare(b.date))

    const raceIds = new Set(seasonRaces.map((r) => r.id))
    const seasonPackages = allPackages.filter((p) => p.raceId && raceIds.has(p.raceId))

    slices.push({
      year,
      label: `${year} Season`,
      races: seasonRaces,
      packages: seasonPackages,
    })
  }

  return slices.filter((s) => s.races.length > 0)
}
