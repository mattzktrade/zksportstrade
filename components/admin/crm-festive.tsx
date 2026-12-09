"use client"

import { useCallback, useEffect, useState, type CSSProperties } from "react"

export const CRM_FESTIVE_STORAGE_KEY = "zk-crm-festive"

const FLAKES = [
  { left: "6%", size: 4, duration: 16, delay: -4, drift: 18, opacity: 0.78 },
  { left: "14%", size: 6, duration: 22, delay: -11, drift: -12, opacity: 0.58 },
  { left: "22%", size: 4, duration: 14, delay: -2, drift: 22, opacity: 0.82 },
  { left: "31%", size: 5, duration: 20, delay: -8, drift: 10, opacity: 0.65 },
  { left: "39%", size: 4, duration: 17, delay: -14, drift: -18, opacity: 0.74 },
  { left: "48%", size: 6, duration: 24, delay: -1, drift: 14, opacity: 0.55 },
  { left: "56%", size: 4, duration: 15, delay: -9, drift: -10, opacity: 0.8 },
  { left: "64%", size: 5, duration: 21, delay: -6, drift: 16, opacity: 0.62 },
  { left: "73%", size: 4, duration: 13, delay: -12, drift: -16, opacity: 0.85 },
  { left: "81%", size: 6, duration: 23, delay: -3, drift: 8, opacity: 0.52 },
  { left: "89%", size: 4, duration: 18, delay: -16, drift: 12, opacity: 0.76 },
  { left: "10%", size: 5, duration: 19, delay: -7, drift: -14, opacity: 0.68 },
  { left: "27%", size: 4, duration: 12, delay: -18, drift: 20, opacity: 0.8 },
  { left: "44%", size: 5, duration: 25, delay: -5, drift: -8, opacity: 0.58 },
  { left: "61%", size: 4, duration: 16, delay: -13, drift: 15, opacity: 0.72 },
  { left: "78%", size: 5, duration: 20, delay: -10, drift: -20, opacity: 0.64 },
  { left: "93%", size: 4, duration: 15, delay: -19, drift: 6, opacity: 0.8 },
  { left: "35%", size: 6, duration: 26, delay: -15, drift: 11, opacity: 0.5 },
] as const

/** 1 December through 6 January, local time. */
export function isCrmFestiveWindow(now = new Date()): boolean {
  const month = now.getMonth()
  const day = now.getDate()
  return month === 11 || (month === 0 && day <= 6)
}

export function useCrmFestive() {
  const [inWindow, setInWindow] = useState(false)
  const [optedOut, setOptedOut] = useState(false)

  useEffect(() => {
    setInWindow(isCrmFestiveWindow())
    setOptedOut(window.localStorage.getItem(CRM_FESTIVE_STORAGE_KEY) === "off")
  }, [])

  const toggle = useCallback(() => {
    setOptedOut((current) => {
      const next = !current
      window.localStorage.setItem(CRM_FESTIVE_STORAGE_KEY, next ? "off" : "on")
      return next
    })
  }, [])

  return {
    inWindow,
    active: inWindow && !optedOut,
    toggle,
  }
}

export function CrmFestiveHat({ active }: { active: boolean }) {
  if (!active) return null
  return (
    <svg
      aria-hidden
      viewBox="0 0 36 32"
      className="pointer-events-none absolute -top-1 left-[24%] h-[22px] w-[26px] origin-bottom rotate-[16deg]"
    >
      <path d="M7 23.5 15.5 4.5 30 8.2 21.5 24Z" fill="#F90202" />
      <ellipse cx="15" cy="24.2" rx="11.5" ry="4.8" fill="#FAFAFA" />
      <circle cx="30" cy="7.6" r="3.6" fill="#FAFAFA" />
    </svg>
  )
}

export function CrmFestiveSnow({ active }: { active: boolean }) {
  if (!active) return null
  return (
    <div aria-hidden className="zk-snow pointer-events-none absolute inset-0 z-[3] overflow-hidden">
      {FLAKES.map((flake, index) => (
        <span
          key={index}
          className="zk-snow-flake absolute top-0 rounded-full bg-white"
          style={
            {
              left: flake.left,
              width: flake.size,
              height: flake.size,
              opacity: flake.opacity,
              "--zk-snow-duration": `${flake.duration}s`,
              "--zk-snow-delay": `${flake.delay}s`,
              "--zk-snow-drift": `${flake.drift}px`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  )
}
