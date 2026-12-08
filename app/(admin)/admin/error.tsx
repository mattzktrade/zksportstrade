"use client"

import { startTransition, useEffect } from "react"
import { useRouter } from "next/navigation"
import { PROFILE_LOAD_TIMEOUT_MESSAGE } from "@/lib/supabase/session-guard"

export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  const router = useRouter()
  const timedOut = error.message === PROFILE_LOAD_TIMEOUT_MESSAGE

  useEffect(() => {
    console.error("[admin] page failed to finish loading:", error)
  }, [error])

  function retry() {
    // Server-rendered errors need fresh RSC data; reset() alone re-renders the cached failure.
    startTransition(() => {
      router.refresh()
      reset()
    })
  }

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="max-w-sm text-sm text-slate-600">
        {timedOut ? error.message : "This page didn’t finish loading."}
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={retry}
          className="rounded-full bg-[#F90202] px-4 py-2 text-sm font-medium text-white"
        >
          Try again
        </button>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800"
        >
          Refresh
        </button>
      </div>
    </div>
  )
}
