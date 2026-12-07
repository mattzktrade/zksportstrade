import { unsubscribeMarketingEmail } from "@/lib/crm/marketing-unsub-store"

export const dynamic = "force-dynamic"

export default async function MarketingUnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ t?: string }>
}) {
  const { t } = await searchParams
  const result = t ? await unsubscribeMarketingEmail(t) : { ok: false, email: null }
  return (
    <main className="mx-auto max-w-lg px-6 py-16 text-center">
      <h1 className="text-2xl font-semibold text-[#18191c]">ZK Sports</h1>
      {result.ok ? (
        <p className="mt-4 text-[15px] text-[#444]">
          You are unsubscribed from ZK Sports marketing emails
          {result.email ? ` (${result.email})` : ""}. You will still receive booking and ticket messages.
        </p>
      ) : (
        <p className="mt-4 text-[15px] text-[#444]">This unsubscribe link is not valid. Email sales@zk-sports.com and we will take you off the list.</p>
      )}
    </main>
  )
}
