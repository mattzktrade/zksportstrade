import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { buildPortalSeasonSlices, DEFAULT_PORTAL_SEASON, resolveDefaultSeasonYear } from "../lib/catalog/portal-catalog"
import type { Package, Race } from "../lib/types/catalog"

function race(id: string, extra?: Partial<Race>): Race {
  return {
    id,
    name: extra?.name ?? id,
    shortName: id,
    location: "Test",
    country: "UAE",
    countryCode: "AE",
    date: extra?.date ?? "2027-01-04",
    dateRange: "4 Jan",
    image: "/placeholder.svg",
    packagesAvailable: extra?.packagesAvailable ?? 0,
    lowestPrice: 0,
    season: extra?.season ?? 2027,
    category: extra?.category ?? null,
  }
}

function pkg(id: string, raceId: string): Package {
  return {
    id,
    name: id,
    circuit: "Yas Marina",
    location: "Abu Dhabi",
    country: "UAE",
    countryCode: "AE",
    date: "2027-12-05",
    dateRange: "3-5 Dec",
    price: null,
    currency: "USD",
    availability: "Enquire",
    totalCapacity: 0,
    image: "/placeholder.svg",
    tier: "paddock",
    includes: [],
    raceId,
  }
}

describe("portal catalog seasons", () => {
  it("does not list enquiry events with no live portal product, including 2027", () => {
    const slices = buildPortalSeasonSlices(
      [
        race("abu-dhabi-2027", { name: "Abu Dhabi Grand Prix", date: "2027-12-05" }),
        race("afc-champions-league-elite-match-2027", {
          name: "AFC Champions League Elite match",
          date: "2027-01-04",
          category: "football",
        }),
      ],
      [
        pkg("abu-dhabi-paddock-2027", "abu-dhabi-2027"),
        pkg("afc-hospitality-2027", "afc-champions-league-elite-match-2027"),
      ],
      "2026-12-07",
    )
    const season2027 = slices.find((slice) => slice.year === 2027)
    assert.ok(season2027)
    assert.deepEqual(
      season2027?.races.map((row) => row.id),
      ["abu-dhabi-2027"],
    )
    assert.equal(season2027?.datesNote, undefined)
  })

  it("hides past 2026 races and defaults the live season to 2027", () => {
    const slices = buildPortalSeasonSlices(
      [
        race("abudhabi-2026", { name: "Abu Dhabi Grand Prix", date: "2026-12-06", season: 2026 }),
        race("bahrain-2027", { name: "Bahrain Grand Prix", date: "2027-03-14", season: 2027 }),
      ],
      [
        pkg("abudhabi-paddock-2026", "abudhabi-2026"),
        pkg("bahrain-paddock-2027", "bahrain-2027"),
      ],
      "2026-12-09",
    )
    assert.equal(
      slices.some((slice) => slice.year === 2026),
      false,
    )
    assert.deepEqual(
      slices.find((slice) => slice.year === 2027)?.races.map((row) => row.id),
      ["bahrain-2027"],
    )
    assert.equal(DEFAULT_PORTAL_SEASON, 2027)
    assert.equal(resolveDefaultSeasonYear(slices), 2027)
  })
})
