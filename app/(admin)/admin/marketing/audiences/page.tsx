import { requireAdmin } from "@/lib/admin/require-admin"
import { AdminPageHeader } from "@/components/admin/admin-page-kit"
import { MarketingSectionNav } from "@/components/admin/marketing-section-nav"
import {
  listAudienceOverridesByAudience,
  listAudienceSnapshotIdsByAudience,
  listMarketingAudiences,
  loadAudienceUniverse,
} from "@/lib/crm/marketing-audiences-store"
import { listRacesForMarketing } from "@/lib/crm/marketing-newsletters-store"
import { ensureAbuDhabiMarketingSeeds } from "@/lib/crm/marketing-seeds"
import { MarketingAudiencesClient } from "./audiences-client"

export const dynamic = "force-dynamic"

export default async function MarketingAudiencesPage() {
  await requireAdmin()
  await ensureAbuDhabiMarketingSeeds()
  const [audiences, events, universe, overridesByAudience, snapshotIdsByAudience] = await Promise.all([
    listMarketingAudiences(),
    listRacesForMarketing(),
    loadAudienceUniverse(),
    listAudienceOverridesByAudience(),
    listAudienceSnapshotIdsByAudience(),
  ])
  return (
    <div className="mx-auto max-w-[1200px] space-y-4 p-3 sm:p-5 lg:p-7">
      <AdminPageHeader
        title="Audiences"
        description="Live groups pick up new matches automatically. People you remove stay out. Unsubscribed and opted-out people never get the email."
      />
      <MarketingSectionNav />
      <MarketingAudiencesClient
        audiences={audiences}
        events={events.map((row) => ({ id: row.id, label: row.label, eventDate: row.eventDate }))}
        universe={universe}
        overridesByAudience={overridesByAudience}
        snapshotIdsByAudience={snapshotIdsByAudience}
      />
    </div>
  )
}
