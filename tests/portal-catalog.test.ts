import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { buildPortalSeasonSlices } from "../lib/catalog/portal-catalog"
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
  })
})
