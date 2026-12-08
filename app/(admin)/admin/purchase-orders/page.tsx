import { requireAdmin } from "@/lib/admin/require-admin"
import { getCrmCompanyOptions } from "@/lib/crm/deals"
import { getPurchaseOrderProductOptions, getPurchaseOrdersWithMeta } from "@/lib/admin/purchase-orders"
import { isPurchaseOrderBuyPriceFilter } from "@/lib/admin/purchase-order-buy-price"
import { isPurchaseOrderPaymentFilter } from "@/lib/admin/purchase-order-payment"
import { AdminPageHeader } from "@/components/admin/admin-page-kit"
import { PurchaseOrdersClient } from "./purchase-orders-client"

export const dynamic = "force-dynamic"

type Props = {
  searchParams: Promise<{ po?: string; payment?: string; buyPrice?: string }>
}

export default async function AdminPurchaseOrdersPage({ searchParams }: Props) {
  await requireAdmin()
  const { po, payment, buyPrice } = await searchParams
  const [orders, companies, products] = await Promise.all([
    getPurchaseOrdersWithMeta(),
    getCrmCompanyOptions(),
    getPurchaseOrderProductOptions(),
  ])

  return (
    <div className="mx-auto max-w-[1540px] space-y-3 p-3 sm:p-4 lg:p-5">
      <AdminPageHeader
        title="Inventory"
        description="Purchase orders — track stock bought from suppliers, and whether we have paid them"
      />
      <PurchaseOrdersClient
        orders={orders}
        companies={companies}
        products={products}
        initialPo={po ?? null}
        initialPayment={isPurchaseOrderPaymentFilter(payment) ? payment : null}
        initialBuyPrice={isPurchaseOrderBuyPriceFilter(buyPrice) ? buyPrice : null}
      />
    </div>
  )
}
