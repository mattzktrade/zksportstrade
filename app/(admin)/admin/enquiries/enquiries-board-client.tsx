"use client"

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { fetchEnquiriesBoard } from "@/app/(admin)/admin/enquiries/actions"
import { EnquiriesClient } from "@/app/(admin)/admin/enquiries/enquiries-client"
import { PageLoadingSkeleton } from "@/components/page-loading-skeleton"
import type { DealBasketProduct, DealBasketSupplier } from "@/components/admin/deal-line-basket"
import {
  clearEnquiriesClientCache,
  readEnquiriesClientCache,
  writeEnquiriesClientCache,
  type EnquiriesClientCache,
} from "@/lib/admin/enquiries-client-cache"
import type { CrmAccountOption, DealEventOption } from "@/lib/crm/deal-types"
import type { EnquiryStageTabId } from "@/lib/crm/deal-pipeline"
import type { StaffOption } from "@/lib/crm/lead-types"

const FRESH_MS = 60_000

const EMPTY_BOARD: Omit<EnquiriesClientCache, "fetchedAt"> = {
  deals: [],
  outreachByDeal: {},
  callsByDeal: {},
  outreachSequenceEnabled: false,
  convertedThisMonth: 0,
  bookingForms: [],
  bookingFormEvents: [],
}

export function EnquiriesBoardClient({
  packageOptions,
  createEventOptions,
  stockProducts,
  accountOptions,
  staffOptions,
  currentCanManageDeals,
  currentCanSendBookingForm,
  currentCanSignBookingForm,
  currentProfileName,
  supplierOptions,
  initialSelectedId = null,
  initialStageTab = "",
  initialOwnerFilter = "",
  initialCallList = false,
  initialEventId = "",
  initialSource = "",
}: {
  packageOptions: DealBasketProduct[]
  createEventOptions: DealEventOption[]
  stockProducts: DealBasketProduct[]
  accountOptions: CrmAccountOption[]
  staffOptions: StaffOption[]
  currentCanManageDeals: boolean
  currentCanSendBookingForm: boolean
  currentCanSignBookingForm: boolean
  currentProfileName: string
  supplierOptions: DealBasketSupplier[]
  initialSelectedId?: string | null
  initialStageTab?: EnquiryStageTabId | ""
  initialOwnerFilter?: string
  initialCallList?: boolean
  initialEventId?: string
  initialSource?: string
}) {
  const router = useRouter()
  const [board, setBoard] = useState(EMPTY_BOARD)
  const [listLoading, setListLoading] = useState(true)
  const lastRefreshAt = useRef(0)
  const refreshPromise = useRef<Promise<void> | null>(null)
  const loadGen = useRef(0)

  function applyBoard(next: Omit<EnquiriesClientCache, "fetchedAt">) {
    setBoard(next)
    writeEnquiriesClientCache(next)
  }

  function requestFresh(force = false): Promise<void> {
    if (refreshPromise.current && !force) return refreshPromise.current
    const requestGen = ++loadGen.current
    const request = fetchEnquiriesBoard({ selectedId: initialSelectedId, force }).then((result) => {
      if (requestGen !== loadGen.current) return
      if (!result.ok) throw new Error(result.message)
      if (result.redirectTo) {
        router.replace(result.redirectTo)
        return
      }
      applyBoard({
        deals: result.deals,
        outreachByDeal: result.outreachByDeal,
        callsByDeal: result.callsByDeal,
        outreachSequenceEnabled: result.outreachSequenceEnabled,
        convertedThisMonth: result.convertedThisMonth,
        bookingForms: result.bookingForms,
        bookingFormEvents: result.bookingFormEvents,
      })
      lastRefreshAt.current = Date.now()
    })
    refreshPromise.current = request.finally(() => {
      if (refreshPromise.current === request) refreshPromise.current = null
    })
    return refreshPromise.current
  }

  useLayoutEffect(() => {
    const cached = readEnquiriesClientCache()
    if (cached?.deals.length) {
      setBoard({
        deals: cached.deals,
        outreachByDeal: cached.outreachByDeal,
        callsByDeal: cached.callsByDeal,
        outreachSequenceEnabled: cached.outreachSequenceEnabled,
        convertedThisMonth: cached.convertedThisMonth,
        bookingForms: cached.bookingForms,
        bookingFormEvents: cached.bookingFormEvents,
      })
      setListLoading(false)
      lastRefreshAt.current = cached.fetchedAt
    }
  }, [])

  useEffect(() => {
    let active = true
    async function loadFresh(force = false) {
      if (!force && Date.now() - lastRefreshAt.current < FRESH_MS) {
        if (active) setListLoading(false)
        return
      }
      try {
        await requestFresh(force)
        if (active) setListLoading(false)
      } catch {
        if (active) setListLoading(false)
      }
    }
    void loadFresh()
    function onVisible() {
      if (document.visibilityState !== "visible") return
      void loadFresh()
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      active = false
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [initialSelectedId])

  function handleDataChanged() {
    clearEnquiriesClientCache()
    lastRefreshAt.current = 0
    void requestFresh(true).finally(() => setListLoading(false))
  }

  if (listLoading && board.deals.length === 0) {
    return <PageLoadingSkeleton className="mx-auto max-w-[1540px]" />
  }

  return (
    <EnquiriesClient
      deals={board.deals}
      outreachByDeal={board.outreachByDeal}
      callsByDeal={board.callsByDeal}
      outreachSequenceEnabled={board.outreachSequenceEnabled}
      convertedThisMonth={board.convertedThisMonth}
      packageOptions={packageOptions}
      createEventOptions={createEventOptions}
      stockProducts={stockProducts}
      accountOptions={accountOptions}
      staffOptions={staffOptions}
      currentCanManageDeals={currentCanManageDeals}
      currentCanSendBookingForm={currentCanSendBookingForm}
      currentCanSignBookingForm={currentCanSignBookingForm}
      currentProfileName={currentProfileName}
      bookingForms={board.bookingForms}
      bookingFormEvents={board.bookingFormEvents}
      supplierOptions={supplierOptions}
      initialSelectedId={initialSelectedId}
      initialStageTab={initialStageTab}
      initialOwnerFilter={initialOwnerFilter}
      initialCallList={initialCallList}
      initialEventId={initialEventId}
      initialSource={initialSource}
      onDataChanged={handleDataChanged}
    />
  )
}
