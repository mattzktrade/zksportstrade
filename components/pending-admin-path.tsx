"use client"

import { useEffect, useState } from "react"

let pendingPathname: string | null = null
const listeners = new Set<(path: string | null) => void>()

function pathnameFromHref(href: string | null): string | null {
  if (!href) return null
  try {
    return new URL(href, "https://zk.local").pathname
  } catch {
    const path = href.split("?")[0]?.trim()
    return path || null
  }
}

export function setPendingAdminPath(href: string | null) {
  pendingPathname = pathnameFromHref(href)
  for (const listener of listeners) listener(pendingPathname)
}

export function usePendingAdminPath(): string | null {
  const [path, setPath] = useState<string | null>(pendingPathname)
  useEffect(() => {
    listeners.add(setPath)
    setPath(pendingPathname)
    return () => {
      listeners.delete(setPath)
    }
  }, [])
  return path
}
