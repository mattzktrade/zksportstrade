import Link from "next/link"
import { notFound } from "next/navigation"
import { requireAdmin } from "@/lib/admin/require-admin"
import { AdminPageHeader } from "@/components/admin/admin-page-kit"
import { MarketingSectionNav } from "@/components/admin/marketing-section-nav"
import { listMarketingAudiences } from "@/lib/crm/marketing-audiences-store"
import { getMarketingNewsletter } from "@/lib/crm/marketing-newsletters-store"
import { MARKETING_NEWSLETTERS_HREF } from "@/lib/crm/marketing-paths"
import { ensureAbuDhabiMarketingSeeds } from "@/lib/crm/marketing-seeds"
import { NewsletterEditorClient } from "./editor-client"

export const dynamic = "force-dynamic"

export default async function MarketingNewsletterDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  await requireAdmin()
  await ensureAbuDhabiMarketingSeeds()
  const { id } = await params
  const [newsletter, audiences] = await Promise.all([getMarketingNewsletter(id), listMarketingAudiences()])
  if (!newsletter) notFound()
  return (
    <div className="mx-auto max-w-[1200px] space-y-4 p-3 sm:p-5 lg:p-7">
      <div>
        <Link
          href={MARKETING_NEWSLETTERS_HREF}
          className="text-[11px] font-medium text-primary hover:underline"
        >
          ← Newsletters
        </Link>
        <AdminPageHeader
          title={newsletter.name}
          description="Save a draft, send a test to yourself, then press Start sending. You can stop at any time."
        />
      </div>
      <MarketingSectionNav />
      <NewsletterEditorClient key={`${newsletter.id}-${newsletter.subject}`} newsletter={newsletter} audiences={audiences} />
    </div>
  )
}
