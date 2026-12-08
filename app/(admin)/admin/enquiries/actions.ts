"use server"

import { requireAdminAction } from "@/app/(admin)/actions"
import { isAwaitingZkApprovalDeal, uniqueDealIds } from "@/lib/admin/deal-link"
import { forgetTtl } from "@/lib/server/ttl-cache"
import {
  DEAL_BOARD_STAGES,
  ENQUIRY_PIPELINE_STAGES,
  adminDealListPath,
  isDealBoardStage,
  isEnquiryPipelineStage,
} from "@/lib/crm/deal-pipeline"
import { toEnquiryOutreachBadge } from "@/lib/integrations/marketing-leads/outreach-labels"
import type { EnquiriesClientCache } from "@/lib/admin/enquiries-client-cache"
import type { DealListRow } from "@/lib/crm/deals"

export async function fetchEnquiriesBoard(input?: {
  selectedId?: string | null
  force?: boolean
}): Promise<
  | ({ ok: true; redirectTo?: string } & Omit<EnquiriesClientCache, "fetchedAt">)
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
    const [
      { countBoardDealsUpdatedThisMonth, getDealListRows },
      { getBookingFormsForDeals, listNativeBookingFormsAwaitingApprovalDealIds },
      { listMarketingOutreachForDeals, loadMarketingOutreachAdmin },
      { listCallAttemptsForDeals },
    ] = await Promise.all([
      import("@/lib/crm/deals"),
      import("@/lib/booking-forms/queries"),
      import("@/lib/integrations/marketing-leads/outreach-store"),
      import("@/lib/crm/call-attempts-store"),
    ])

    const [allDeals, selectedRows, bookingForms, awaitingZkDealIdsRaw, convertedThisMonth] =
      await Promise.all([
        getDealListRows({ stages: ENQUIRY_PIPELINE_STAGES, summary: true }),
        selectedId ? getDealListRows({ ids: [selectedId] }) : Promise.resolve([] as DealListRow[]),
        getBookingFormsForDeals(),
        listNativeBookingFormsAwaitingApprovalDealIds(),
        countBoardDealsUpdatedThisMonth(DEAL_BOARD_STAGES),
      ])

    const awaitingZkDealIds = uniqueDealIds(awaitingZkDealIdsRaw)
    let deals = allDeals
    const opened = selectedRows[0]
    if (opened) deals = [opened, ...deals.filter((deal) => deal.id !== opened.id)]

    const selected = selectedId ? deals.find((deal) => deal.id === selectedId) ?? null : null
    if (
      selected &&
      (isDealBoardStage(selected.stage) || isAwaitingZkApprovalDeal(selected.id, awaitingZkDealIds))
    ) {
      return {
        ok: true,
        redirectTo: adminDealListPath(selected.id),
        deals: [],
        outreachByDeal: {},
        callsByDeal: {},
        outreachSequenceEnabled: false,
        convertedThisMonth,
        bookingForms: bookingForms.forms,
        bookingFormEvents: bookingForms.events,
      }
    }

    const enquiryDeals = deals.filter(
      (deal) =>
        isEnquiryPipelineStage(deal.stage) && !isAwaitingZkApprovalDeal(deal.id, awaitingZkDealIds),
    )
    const [outreachSummaries, outreachAdmin, callsByDeal] = await Promise.all([
      listMarketingOutreachForDeals(enquiryDeals.map((deal) => deal.id)),
      loadMarketingOutreachAdmin(),
      listCallAttemptsForDeals(enquiryDeals.map((deal) => deal.id)),
    ])
    const outreachByDeal = Object.fromEntries(
      Object.entries(outreachSummaries).map(([id, summary]) => [id, toEnquiryOutreachBadge(summary)]),
    )

    return {
      ok: true,
      deals: enquiryDeals,
      outreachByDeal,
      callsByDeal,
      outreachSequenceEnabled: outreachAdmin.settings?.enabled === true,
      convertedThisMonth,
      bookingForms: bookingForms.forms,
      bookingFormEvents: bookingForms.events,
    }
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Enquiries could not be loaded.",
    }
  }
}
