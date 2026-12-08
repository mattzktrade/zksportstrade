"use server"

import { requireAdminAction } from "@/app/(admin)/actions"
import { isAwaitingZkApprovalDeal, uniqueDealIds } from "@/lib/admin/deal-link"
import type { DealsClientCache } from "@/lib/admin/deals-client-cache"
import { forgetTtl } from "@/lib/server/ttl-cache"
import {
  DEAL_BOARD_STAGES,
  adminEnquiryListPath,
  isDealBoardStage,
  isEnquiryPipelineStage,
} from "@/lib/crm/deal-pipeline"
import type { DealListRow } from "@/lib/crm/deals"

export async function fetchDealsBoard(input?: {
  selectedId?: string | null
  force?: boolean
}): Promise<
  | ({ ok: true; redirectTo?: string } & Omit<DealsClientCache, "fetchedAt">)
  | { ok: false; message: string }
> {
  const gate = await requireAdminAction()
  if (!gate.ok) return gate
  const selectedId = input?.selectedId?.trim() || null
  if (input?.force) {
    forgetTtl("deal-list:")
    forgetTtl("booking-forms-for-deals")
  }
  try {
    const [{ getDealListRows }, { getBookingFormsForDeals, listNativeBookingFormsAwaitingApprovalDealIds }] =
      await Promise.all([
        import("@/lib/crm/deals"),
        import("@/lib/booking-forms/queries"),
      ])

    const [initialDeals, selectedRows, bookingForms, awaitingZkDealIdsRaw] = await Promise.all([
      getDealListRows({ stages: DEAL_BOARD_STAGES, summary: true }),
      selectedId ? getDealListRows({ ids: [selectedId] }) : Promise.resolve([] as DealListRow[]),
      getBookingFormsForDeals(),
      listNativeBookingFormsAwaitingApprovalDealIds(),
    ])

    const awaitingZkDealIds = uniqueDealIds(awaitingZkDealIdsRaw)
    let deals = initialDeals
    const opened = selectedRows[0]
    if (opened) deals = [opened, ...deals.filter((deal) => deal.id !== opened.id)]
    const extraIds = awaitingZkDealIds.filter((id) => !deals.some((deal) => deal.id === id))
    if (extraIds.length > 0) {
      const extra = await getDealListRows({ ids: extraIds, summary: true })
      if (extra.length > 0) deals = [...extra, ...deals]
    }

    const selected = selectedId ? deals.find((deal) => deal.id === selectedId) ?? null : null
    if (
      selected &&
      isEnquiryPipelineStage(selected.stage) &&
      !isAwaitingZkApprovalDeal(selected.id, awaitingZkDealIds)
    ) {
      return {
        ok: true,
        redirectTo: adminEnquiryListPath(selected.id),
        deals: [],
        bookingForms: bookingForms.forms,
        bookingFormEvents: bookingForms.events,
        awaitingZkDealIds,
      }
    }

    const boardDeals = deals.filter(
      (deal) => isDealBoardStage(deal.stage) || isAwaitingZkApprovalDeal(deal.id, awaitingZkDealIds),
    )

    return {
      ok: true,
      deals: boardDeals,
      bookingForms: bookingForms.forms,
      bookingFormEvents: bookingForms.events,
      awaitingZkDealIds,
    }
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Deals could not be loaded.",
    }
  }
}
