/** Apply authorised-agent Paddock checkout privilege to live Supabase. */
import { config } from "dotenv"
import { resolve } from "node:path"
import { readFileSync } from "node:fs"
config({ path: resolve(process.cwd(), ".env.local") })

const migrationFile = "20261209140000_agent_paddock_direct_booking.sql"
const sql = readFileSync(resolve(process.cwd(), `supabase/migrations/${migrationFile}`), "utf8")

async function main() {
  const url = process.env.SUPABASE_DB_URL ?? process.env.DATABASE_URL ?? process.env.POSTGRES_URL
  if (!url) {
    console.error("Set SUPABASE_DB_URL or DATABASE_URL in .env.local to apply this SQL migration.")
    console.error("Service-role REST cannot create functions. Paste the SQL in the Supabase SQL editor if needed.")
    process.exit(1)
  }
  const { default: pg } = await import("pg")
  const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } })
  await client.connect()
  try {
    await client.query(sql)
    const check = await client.query<{
      column_default: string | null
      def: string | null
    }>(
      `select
         (select column_default
          from information_schema.columns
          where table_schema = 'public'
            and table_name = 'profiles'
            and column_name = 'paddock_direct_booking') as column_default,
         pg_get_functiondef('public.agent_can_skip_booking_approval(uuid)'::regprocedure) as def`,
    )
    const granted = await client.query<{ count: string }>(
      `select count(*)::text as count
       from public.profiles
       where paddock_direct_booking = true`,
    )
    console.log("Applied:", migrationFile)
    console.log("default", check.rows[0]?.column_default)
    console.log("helper", check.rows[0]?.def?.includes("paddock_direct_booking") ? "ok" : "missing")
    console.log("authorised agents", granted.rows[0]?.count ?? "0")
  } finally {
    await client.end()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
