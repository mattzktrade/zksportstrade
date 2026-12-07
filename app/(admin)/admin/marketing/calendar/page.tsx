import { requireAdmin } from "@/lib/admin/require-admin"
import { AdminPageHeader } from "@/components/admin/admin-page-kit"
import { MarketingSectionNav } from "@/components/admin/marketing-section-nav"
import { loadMarketingCalendar } from "@/lib/crm/marketing-calendar-store"
import { ensureAbuDhabiMarketingSeeds } from "@/lib/crm/marketing-seeds"
import { MarketingCalendarClient } from "./calendar-client"

export const dynamic = "force-dynamic"

export default async function MarketingCalendarPage() {
  await requireAdmin()
  await ensureAbuDhabiMarketingSeeds()
  const { rows, races } = await loadMarketingCalendar()
  const today = new Date().toISOString().slice(0, 10)
  return (
    <div className="mx-auto max-w-[1100px] space-y-4 p-3 sm:p-5 lg:p-7">
      <AdminPageHeader
        title="Calendar"
        description="Season-ordered sends from today. Due this week first, then the next six weeks. Jenny’s thank-you stays in Operations."
      />
      <MarketingSectionNav />
      <MarketingCalendarClient
        rows={rows}
        races={races.map((row) => ({ id: row.id, name: row.name }))}
        today={today}
      />
    </div>
  )
}
