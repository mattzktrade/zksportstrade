import { requireAdmin } from "@/lib/admin/require-admin"
import { AdminPageHeader } from "@/components/admin/admin-page-kit"
import { MarketingSectionNav } from "@/components/admin/marketing-section-nav"
import {
  listAudienceOverridesByAudience,
  listAudienceSnapshotIdsByAudience,
  listMarketingAudiences,
  loadAudienceUniverse,
} from "@/lib/crm/marketing-audiences-store"
import { listMarketingNewsletters, listRacesForMarketing } from "@/lib/crm/marketing-newsletters-store"
import { ensureAbuDhabiMarketingSeeds } from "@/lib/crm/marketing-seeds"
import { MarketingAudiencesClient } from "./audiences-client"

export const dynamic = "force-dynamic"

export default async function MarketingAudiencesPage() {
  await requireAdmin()
  await ensureAbuDhabiMarketingSeeds()
  let loaded: {
    audiences: Awaited<ReturnType<typeof listMarketingAudiences>>
    events: Awaited<ReturnType<typeof listRacesForMarketing>>
    universe: Awaited<ReturnType<typeof loadAudienceUniverse>>
    overridesByAudience: Awaited<ReturnType<typeof listAudienceOverridesByAudience>>
    snapshotIdsByAudience: Awaited<ReturnType<typeof listAudienceSnapshotIdsByAudience>>
    newsletters: Awaited<ReturnType<typeof listMarketingNewsletters>>
  } | null = null
  let loadError: string | null = null
  try {
    const [audiences, events, universe, overridesByAudience, snapshotIdsByAudience, newsletters] = await Promise.all([
      listMarketingAudiences(),
      listRacesForMarketing(),
      loadAudienceUniverse(),
      listAudienceOverridesByAudience(),
      listAudienceSnapshotIdsByAudience(),
      listMarketingNewsletters(),
    ])
    loaded = { audiences, events, universe, overridesByAudience, snapshotIdsByAudience, newsletters }
  } catch (error) {
    loadError = error instanceof Error ? error.message : "Audiences could not be loaded."
  }
  return (
    <div className="mx-auto max-w-[1500px] space-y-4 p-3 sm:p-5 lg:p-6">
      <AdminPageHeader
        title="Audiences"
        description="Same booking data as Accounts. Live groups pick up new matches; people you remove stay out. Unsubscribed and opted-out people stay listed but never get the email."
      />
      <MarketingSectionNav />
      {loaded ? (
        <MarketingAudiencesClient
          audiences={loaded.audiences}
          events={loaded.events.map((row) => ({ id: row.id, label: row.label, eventDate: row.eventDate }))}
          universe={loaded.universe}
          overridesByAudience={loaded.overridesByAudience}
          snapshotIdsByAudience={loaded.snapshotIdsByAudience}
          newsletters={loaded.newsletters}
        />
      ) : (
        <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-[12px] text-red-800">
          Audiences could not be loaded, so no counts are shown rather than showing incomplete groups. {loadError}
        </p>
      )}
    </div>
  )
}
