import type { Race } from "@/lib/types/catalog"
import { circuitKeyFromRaceId } from "@/lib/catalog/season-rollover"

/**
 * Official 2027 FIA Formula One World Championship calendar (WMSC, 16 Sep 2026).
 * Race `date` is Sunday. `dateRange` matches the 2026 listing style (zero-padded days).
 *
 * Portugal replaces the Dutch GP and the Barcelona/Catalunya slot.
 * Turkey returns at Istanbul Park. Malaysia is not on the championship calendar.
 * Spanish Grand Prix remains at Madrid (MADRING).
 */
export const F1_2027_CALENDAR = {
  bahrain: { date: "2027-03-14", dateRange: "12 - 14 Mar" },
  saudi: { date: "2027-03-21", dateRange: "19 - 21 Mar" },
  australia: { date: "2027-04-04", dateRange: "02 - 04 Apr" },
  japan: { date: "2027-04-11", dateRange: "09 - 11 Apr" },
  china: { date: "2027-04-18", dateRange: "16 - 18 Apr" },
  miami: { date: "2027-05-02", dateRange: "30 Apr - 02 May" },
  canada: { date: "2027-05-23", dateRange: "21 - 23 May" },
  monaco: { date: "2027-06-06", dateRange: "04 - 06 Jun" },
  portugal: { date: "2027-06-20", dateRange: "18 - 20 Jun" },
  britain: { date: "2027-07-04", dateRange: "02 - 04 Jul" },
  austria: { date: "2027-07-11", dateRange: "09 - 11 Jul" },
  belgium: { date: "2027-07-25", dateRange: "23 - 25 Jul" },
  hungary: { date: "2027-08-01", dateRange: "30 Jul - 01 Aug" },
  italy: { date: "2027-09-05", dateRange: "03 - 05 Sep" },
  madrid: { date: "2027-09-12", dateRange: "10 - 12 Sep" },
  azerbaijan: { date: "2027-09-26", dateRange: "24 - 26 Sep" },
  turkey: { date: "2027-10-03", dateRange: "01 - 03 Oct" },
  singapore: { date: "2027-10-10", dateRange: "08 - 10 Oct" },
  usa: { date: "2027-10-24", dateRange: "22 - 24 Oct" },
  mexico: { date: "2027-10-31", dateRange: "29 - 31 Oct" },
  brazil: { date: "2027-11-07", dateRange: "05 - 07 Nov" },
  vegas: { date: "2027-11-20", dateRange: "18 - 20 Nov" },
  qatar: { date: "2027-12-05", dateRange: "03 - 05 Dec" },
  abudhabi: { date: "2027-12-12", dateRange: "10 - 12 Dec" },
} as const

export type F1_2027CircuitKey = keyof typeof F1_2027_CALENDAR

export const F1_2027_CIRCUIT_KEYS = Object.keys(F1_2027_CALENDAR) as F1_2027CircuitKey[]

export const F1_2027_RACE_IDS = F1_2027_CIRCUIT_KEYS.map((key) => `${key}-2027`)

const DROPPED_2027_CIRCUIT_KEYS = new Set(["netherlands", "spain", "bahrain-malaysia"])

export function isOfficial2027RaceId(raceId: string): boolean {
  return F1_2027_RACE_IDS.includes(raceId)
}

export function apply2027CalendarAdjustments(races2027: Race[]): Race[] {
  let races = races2027.filter((r) => !DROPPED_2027_CIRCUIT_KEYS.has(circuitKeyFromRaceId(r.id)))

  if (!races.some((r) => r.id === "portugal-2027")) {
    races = [...races, buildPortugal2027Race()]
  }
  if (!races.some((r) => r.id === "turkey-2027")) {
    races = [...races, buildTurkey2027Race()]
  }

  races = races
    .map((race) => applyOfficial2027Dates(race))
    .filter((race) => isOfficial2027RaceId(race.id))
    .sort((a, b) => a.date.localeCompare(b.date))

  return races
}

function applyOfficial2027Dates(race: Race): Race {
  const key = circuitKeyFromRaceId(race.id)
  const round = F1_2027_CALENDAR[key as F1_2027CircuitKey]
  if (!round) return race
  return {
    ...race,
    date: round.date,
    dateRange: round.dateRange,
    season: 2027,
  }
}

function buildPortugal2027Race(): Race {
  const round = F1_2027_CALENDAR.portugal
  return {
    id: "portugal-2027",
    name: "Portuguese Grand Prix",
    shortName: "Portugal",
    location: "Portimão",
    country: "Portugal",
    countryCode: "PT",
    date: round.date,
    dateRange: round.dateRange,
    image: "/images/circuits/portugal.png",
    circuit: "Algarve International Circuit",
    packagesAvailable: 4,
    lowestPrice: 3400,
    season: 2027,
  }
}

function buildTurkey2027Race(): Race {
  const round = F1_2027_CALENDAR.turkey
  return {
    id: "turkey-2027",
    name: "Turkish Grand Prix",
    shortName: "Turkey",
    location: "Istanbul",
    country: "Türkiye",
    countryCode: "TR",
    date: round.date,
    dateRange: round.dateRange,
    image: "/images/circuits/istanbul.png",
    circuit: "Istanbul Park",
    packagesAvailable: 4,
    lowestPrice: 4000,
    season: 2027,
  }
}
