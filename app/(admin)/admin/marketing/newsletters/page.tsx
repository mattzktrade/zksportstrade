import { requireAdmin } from "@/lib/admin/require-admin"
import { AdminPageHeader } from "@/components/admin/admin-page-kit"
import { MarketingSectionNav } from "@/components/admin/marketing-section-nav"
import { listMarketingNewsletters } from "@/lib/crm/marketing-newsletters-store"
import { ensureAbuDhabiMarketingSeeds } from "@/lib/crm/marketing-seeds"
import { NewNewsletterButton } from "./new-newsletter-button"
import { NewslettersClient } from "./newsletters-client"

export const dynamic = "force-dynamic"

export default async function MarketingNewslettersPage() {
  await requireAdmin()
  await ensureAbuDhabiMarketingSeeds()
  const rows = await listMarketingNewsletters()
  return (
    <div className="mx-auto max-w-[1100px] space-y-4 p-3 sm:p-5 lg:p-7">
      <AdminPageHeader
        title="Newsletters"
        description="Write the send, pick an audience, test it, then send. Opens are a hint. Clicks, enquiries and bookings are the score."
        action={<NewNewsletterButton />}
      />
      <MarketingSectionNav />
      <NewslettersClient rows={rows} />
    </div>
  )
}
