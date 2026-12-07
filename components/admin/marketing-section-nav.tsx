"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { cn } from "@/lib/utils"
import {
  CAMPAIGNS_HREF,
  MARKETING_AUDIENCES_HREF,
  MARKETING_CALENDAR_HREF,
  MARKETING_FOLLOW_UP_HREF,
  MARKETING_NEWSLETTERS_HREF,
} from "@/lib/crm/marketing-paths"

const TABS = [
  { href: MARKETING_CALENDAR_HREF, label: "Calendar" },
  { href: CAMPAIGNS_HREF, label: "Campaigns" },
  { href: MARKETING_AUDIENCES_HREF, label: "Audiences" },
  { href: MARKETING_NEWSLETTERS_HREF, label: "Newsletters" },
  { href: MARKETING_FOLLOW_UP_HREF, label: "Lead follow-up" },
]

export function MarketingSectionNav() {
  const pathname = usePathname()
  return (
    <div className="flex flex-wrap items-center gap-1 border-b border-[#eceef1]">
      {TABS.map((tab) => {
        const active = pathname === tab.href || pathname.startsWith(`${tab.href}/`)
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={cn(
              "border-b-2 px-3 pb-2.5 text-[10px] font-semibold",
              active ? "border-primary text-primary" : "border-transparent text-slate-500 hover:text-slate-700",
            )}
          >
            {tab.label}
          </Link>
        )
      })}
    </div>
  )
}
