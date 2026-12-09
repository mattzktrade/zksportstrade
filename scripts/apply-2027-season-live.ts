/**
 * Stamp official 2027 F1 dates and publish portal listings.
 * Prefers SUPABASE_DB_URL; otherwise uses the service-role API.
 *
 * Does not run seed:catalog (that prunes extra 2027 products).
 */
import { config } from "dotenv"
import { resolve } from "node:path"
import { readFileSync } from "node:fs"
import { createClient } from "@supabase/supabase-js"
import { isFormula1CatalogEvent } from "../lib/catalog/event-categories"
import { F1_2027_CALENDAR, F1_2027_RACE_IDS } from "../lib/catalog/season-2027-calendar"

config({ path: resolve(process.cwd(), ".env.local") })

const migrationFile = "20261209120000_2027_season_live_calendar.sql"
const sql = readFileSync(resolve(process.cwd(), `supabase/migrations/${migrationFile}`), "utf8")

async function applyViaPostgres(url: string) {
  const { default: pg } = await import("pg")
  const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } })
  await client.connect()
  try {
    await client.query(sql)
    const check = await client.query<{ id: string; event_date: string; date_range: string }>(
      `select id, event_date::text, date_range
       from public.races
       where id = any($1::text[])
       order by event_date`,
      [F1_2027_RACE_IDS],
    )
    console.log("Applied:", migrationFile)
    console.log(`Updated ${check.rows.length} official 2027 races.`)
    const bahrain = check.rows.find((row) => row.id === "bahrain-2027")
    console.log("bahrain-2027", bahrain?.event_date, bahrain?.date_range)
  } finally {
    await client.end()
  }
}

async function applyViaServiceRole() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (!url || !key) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY")
  }
  const supabase = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  for (const [circuitKey, round] of Object.entries(F1_2027_CALENDAR)) {
    const id = `${circuitKey}-2027`
    const { error } = await supabase
      .from("races")
      .update({ event_date: round.date, date_range: round.dateRange })
      .eq("id", id)
    if (error) throw new Error(`Failed to date ${id}: ${error.message}`)
  }

  const { data: seasonRaces, error: raceErr } = await supabase
    .from("races")
    .select("id, category, is_archived")
    .eq("season", 2027)
  if (raceErr) throw raceErr

  const official = new Set(F1_2027_RACE_IDS)
  const leftoverIds = (seasonRaces ?? [])
    .filter((row) => !official.has(row.id) && isFormula1CatalogEvent(row.category) && !row.is_archived)
    .map((row) => row.id)

  if (leftoverIds.length > 0) {
    const { error: archiveErr } = await supabase.from("races").update({ is_archived: true }).in("id", leftoverIds)
    if (archiveErr) throw archiveErr
    const { error: hideErr } = await supabase
      .from("packages")
      .update({ is_hidden: true, sell_on_trade_portal: false })
      .in("race_id", leftoverIds)
    if (hideErr) throw hideErr
    console.log("Archived leftover 2027 F1 races:", leftoverIds.join(", "))
  }

  const { error: publishErr } = await supabase
    .from("packages")
    .update({ is_hidden: false, sell_on_trade_portal: true })
    .in("race_id", F1_2027_RACE_IDS)
    .is("shell_parent_package_id", null)
  if (publishErr) throw publishErr

  const { data: bahrain, error: checkErr } = await supabase
    .from("races")
    .select("id, event_date, date_range")
    .eq("id", "bahrain-2027")
    .maybeSingle()
  if (checkErr) throw checkErr

  const { count, error: countErr } = await supabase
    .from("packages")
    .select("id", { count: "exact", head: true })
    .in("race_id", F1_2027_RACE_IDS)
    .eq("is_hidden", false)
    .is("shell_parent_package_id", null)
  if (countErr) throw countErr

  console.log("Applied 2027 calendar via service role.")
  console.log("bahrain-2027", bahrain?.event_date, bahrain?.date_range)
  console.log(`Visible 2027 F1 packages: ${count ?? 0}`)
}

async function main() {
  const dbUrl = process.env.SUPABASE_DB_URL ?? process.env.DATABASE_URL ?? process.env.POSTGRES_URL
  if (dbUrl) {
    await applyViaPostgres(dbUrl)
    return
  }
  await applyViaServiceRole()
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
