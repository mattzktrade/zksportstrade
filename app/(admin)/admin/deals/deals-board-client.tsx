"use client"

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { fetchDealsBoard } from "@/app/(admin)/admin/deals/board-actions"
import { DealsClient } from "@/app/(admin)/admin/deals/deals-client"
import { PageLoadingSkeleton } from "@/components/page-loading-skeleton"
import {
  clearDealsClientCache,
  readDealsClientCache,
  writeDealsClientCache,
  type DealsClientCache,
} from "@/lib/admin/deals-client-cache"

const FRESH_MS = 60_000

const EMPTY_BOARD: Omit<DealsClientCache, "fetchedAt"> = {
  deals: [],
  bookingForms: [],
  bookingFormEvents: [],
  awaitingZkDealIds: [],
}

export function DealsBoardClient({
  currentProfileId,
  currentProfileName,
  currentCanSendBookingForm,
  currentCanSignBookingForm,
  currentCanManageFinance,
  currentCanManageDeals,
  initialSelectedId = null,
  initialPipelineFilter = "",
}: {
  currentProfileId: string
  currentProfileName: string
  currentCanSendBookingForm: boolean
  currentCanSignBookingForm: boolean
  currentCanManageFinance: boolean
  currentCanManageDeals: boolean
  initialSelectedId?: string | null
  initialPipelineFilter?:
    | ""
    | "ready_to_send"
    | "booking_form"
    | "form_expired"
    | "awaiting_approval"
    | "awaiting_payment"
    | "won"
    | "lost"
}) {
  const router = useRouter()
  const [board, setBoard] = useState(EMPTY_BOARD)
  const [listLoading, setListLoading] = useState(true)
  const lastRefreshAt = useRef(0)
  const refreshPromise = useRef<Promise<void> | null>(null)
  const loadGen = useRef(0)

  function applyBoard(next: Omit<DealsClientCache, "fetchedAt">) {
    setBoard(next)
    writeDealsClientCache(next)
  }

  function requestFresh(force = false): Promise<void> {
    if (refreshPromise.current && !force) return refreshPromise.current
    const requestGen = ++loadGen.current
    const request = fetchDealsBoard({ selectedId: initialSelectedId, force }).then((result) => {
      if (requestGen !== loadGen.current) return
      if (!result.ok) throw new Error(result.message)
      if (result.redirectTo) {
        router.replace(result.redirectTo)
        return
      }
      applyBoard({
        deals: result.deals,
        bookingForms: result.bookingForms,
        bookingFormEvents: result.bookingFormEvents,
        awaitingZkDealIds: result.awaitingZkDealIds,
      })
      lastRefreshAt.current = Date.now()
    })
    refreshPromise.current = request.finally(() => {
      if (refreshPromise.current === request) refreshPromise.current = null
    })
    return refreshPromise.current
  }

  useLayoutEffect(() => {
    const cached = readDealsClientCache()
    if (cached?.deals.length) {
      setBoard({
        deals: cached.deals,
        bookingForms: cached.bookingForms,
        bookingFormEvents: cached.bookingFormEvents,
        awaitingZkDealIds: cached.awaitingZkDealIds,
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
    clearDealsClientCache()
    lastRefreshAt.current = 0
    void requestFresh(true).finally(() => setListLoading(false))
  }

  if (listLoading && board.deals.length === 0) {
    return <PageLoadingSkeleton className="mx-auto max-w-[1540px]" />
  }

  return (
    <DealsClient
      deals={board.deals}
      currentProfileId={currentProfileId}
      currentProfileName={currentProfileName}
      currentCanSendBookingForm={currentCanSendBookingForm}
      currentCanSignBookingForm={currentCanSignBookingForm}
      currentCanManageFinance={currentCanManageFinance}
      currentCanManageDeals={currentCanManageDeals}
      bookingForms={board.bookingForms}
      bookingFormEvents={board.bookingFormEvents}
      awaitingZkDealIds={board.awaitingZkDealIds}
      initialSelectedId={initialSelectedId}
      initialPipelineFilter={initialPipelineFilter}
      onDataChanged={handleDataChanged}
    />
  )
}
