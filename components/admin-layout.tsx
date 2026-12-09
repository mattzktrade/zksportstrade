"use client"

import type React from "react"
import { NavLink } from "@/components/nav-link"
import { usePendingAdminPath } from "@/components/pending-admin-path"
import { usePathname, useRouter } from "next/navigation"
import Image from "next/image"
import {
  LayoutDashboard,
  Users,
  Boxes,
  UserCircle,
  LogOut,
  Menu,
  X,
  ArrowLeft,
  ShoppingCart,
  ShieldCheck,
  FilePenLine,
  FileText,
  PackageSearch,
  ChevronDown,
  CircleDollarSign,
  Settings,
  Megaphone,
  Wrench,
  QrCode,
  BriefcaseBusiness,
  Building2,
  AlertTriangle,
  Warehouse,
  CalendarDays,
  TrendingUp,
  Inbox,
  CircleHelp,
  Mail,
  MessagesSquare,
  ListTodo,
  KeyRound,
  Map as MapIcon,
  Snowflake,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { useEffect, useRef, useState } from "react"
import { createClient } from "@/lib/supabase/client"
import { LOGO_WHITE } from "@/lib/branding"
import { AdminJumpSearch, type AdminJumpItem } from "@/components/admin/admin-jump-search"
import { CrmFestiveHat, CrmFestiveSnow, useCrmFestive } from "@/components/admin/crm-festive"
import { escapeCloseProps } from "@/lib/browser/laptop-qol"

type NavItem = {
  name: string
  href?: string
  icon: React.ComponentType<{ className?: string }>
  disabled?: boolean
  children?: Array<{
    name: string
    href: string
    icon?: React.ComponentType<{ className?: string }>
    hidden?: boolean
  }>
}

const navigation: NavItem[] = [
  { name: "Dashboard", href: "/admin", icon: LayoutDashboard },
  {
    name: "Portal",
    icon: PackageSearch,
    children: [
      { name: "Pending users", href: "/admin/pending-users", icon: Users },
      { name: "Paddock requests", href: "/admin/booking-requests", icon: ShieldCheck },
      { name: "Holds", href: "/admin/inventory", icon: Boxes },
      { name: "Agents", href: "/admin/agents", icon: UserCircle },
      { name: "Place order", href: "/admin/place-order", icon: ShoppingCart },
    ],
  },
  {
    name: "Inventory",
    icon: Warehouse,
    children: [
      { name: "Sales list", href: "/admin/inventory/sales-list", icon: PackageSearch },
      { name: "Negative stock list", href: "/admin/inventory/negative-stock", icon: AlertTriangle },
      { name: "Manage inventory", href: "/admin/catalog", icon: Warehouse },
      { name: "Events", href: "/admin/catalog/events", icon: CalendarDays },
      { name: "Purchase orders", href: "/admin/purchase-orders", icon: FileText },
      { name: "Suppliers", href: "/admin/suppliers", icon: Building2 },
    ],
  },
  {
    name: "Sales",
    icon: BriefcaseBusiness,
    children: [
      { name: "Accounts", href: "/admin/leads", icon: Users },
      { name: "Enquiries", href: "/admin/enquiries", icon: Inbox },
      { name: "Inbox", href: "/admin/assistant", icon: MessagesSquare },
      { name: "Deals", href: "/admin/deals", icon: BriefcaseBusiness },
      { name: "Contracts", href: "/admin/contracts", icon: FilePenLine },
      { name: "Sales tracker", href: "/admin/sales-tracker", icon: TrendingUp },
      { name: "Templates", href: "/admin/templates", icon: Mail, hidden: true },
      // Hidden from the sidebar; page still lives at /admin/imports. Set hidden: false to bring it back.
      { name: "CRM imports", href: "/admin/imports", icon: FileText, hidden: true },
    ],
  },
  { name: "Operations", href: "/admin/operations", icon: Wrench },
  { name: "Check-in", href: "/admin/check-in", icon: QrCode },
  { name: "Finance", href: "/admin/finance", icon: CircleDollarSign },
  {
    name: "Marketing",
    icon: Megaphone,
    children: [
      { name: "Calendar", href: "/admin/marketing/calendar", icon: CalendarDays },
      { name: "Campaigns", href: "/admin/marketing/campaigns", icon: TrendingUp },
      { name: "Audiences", href: "/admin/marketing/audiences", icon: Users },
      { name: "Newsletters", href: "/admin/marketing/newsletters", icon: Mail },
      { name: "Lead follow-up", href: "/admin/marketing/follow-up", icon: MessagesSquare },
    ],
  },
  { name: "Help", href: "/admin/help", icon: CircleHelp },
  {
    name: "Settings",
    icon: Settings,
    children: [
      { name: "Team & integrations", href: "/admin/settings", icon: Settings },
      { name: "MCP keys", href: "/admin/mcp", icon: KeyRound },
    ],
  },
]

const JUMP_KEYWORDS: Record<string, string> = {
  "/admin/leads": "leads clients companies contacts people prospects funnel",
  "/admin/enquiries": "enquiry enquiries sourcing inbound quote pipeline crm",
  "/admin/assistant": "assistant whatsapp email inbox messages reply knowledge faq",
  "/admin/deals": "pipeline crm sales booking form",
  "/admin/contracts": "contracts inclusion booking form signature sign agreement client",
  "/admin/sales-tracker": "sales tracker revenue demand conversion event product stock planning",
  "/admin/templates": "templates email whatsapp marketing follow-up sequence messages",
  "/admin/marketing/follow-up": "templates email whatsapp marketing follow-up sequence messages",
  "/admin/catalog/events": "races calendar",
  "/admin/marketing": "marketing campaigns meta ads leads results analytics responses abu dhabi mexico",
  "/admin/marketing/calendar": "marketing calendar newsletter plan season races send",
  "/admin/marketing/campaigns": "marketing campaigns meta ads leads results analytics responses abu dhabi mexico",
  "/admin/marketing/audiences": "marketing audiences segments groups newsletter list",
  "/admin/marketing/newsletters": "marketing newsletters email send draft campaign",
  "/admin/orders": "bookings invoices portal",
  "/admin/finance": "invoices payments xero",
  "/admin/check-in": "check-in scan qr door tickets arrived guest list",
  "/admin/mcp": "mcp grok bot api keys assistant streamable http",
  "/admin/settings": "settings team users integrations xero wix mcp",
}

function jumpDestinationsFor(items: NavItem[]): AdminJumpItem[] {
  return [
    ...items.flatMap((item): AdminJumpItem[] => {
      if (item.disabled) return []
      const self: AdminJumpItem[] = item.href ? [{ label: item.name, href: item.href }] : []
      const children: AdminJumpItem[] = (item.children ?? []).map((child) => ({
        label: child.name,
        href: child.href,
      }))
      return [...self, ...children]
    }),
    { label: "Trade portal", href: "/", keywords: "home packages bookings" },
    { label: "Orders", href: "/admin/orders", keywords: JUMP_KEYWORDS["/admin/orders"] },
  ].map((item) =>
    JUMP_KEYWORDS[item.href] && !item.keywords ? { ...item, keywords: JUMP_KEYWORDS[item.href] } : item,
  )
}

function adminPageTitle(pathname: string): string {
  if (pathname === "/admin") return "Dashboard"
  if (pathname.startsWith("/admin/finance")) return "Finance"
  if (pathname.startsWith("/admin/operations")) return "Operations"
  if (pathname.startsWith("/admin/check-in")) return "Check-in"
  if (pathname.startsWith("/admin/enquiries")) return "Enquiries"
  if (pathname.startsWith("/admin/assistant")) return "Sales assistant"
  if (pathname.startsWith("/admin/deals")) return "Deals"
  if (pathname.startsWith("/admin/contracts")) return "Contracts"
  if (pathname.startsWith("/admin/leads") || pathname.startsWith("/admin/clients")) return "Accounts"
  if (pathname.startsWith("/admin/sales-tracker")) return "Sales tracker"
  if (pathname.startsWith("/admin/templates") || pathname.startsWith("/admin/marketing/follow-up")) return "Lead follow-up"
  if (pathname.startsWith("/admin/imports")) return "CRM imports"
  if (pathname.startsWith("/admin/catalog/events")) return "Events"
  if (pathname.startsWith("/admin/catalog")) return "Inventory"
  if (pathname.startsWith("/admin/inventory/sales-list")) return "Sales list"
  if (pathname.startsWith("/admin/inventory/negative-stock")) return "Negative stock"
  if (pathname.startsWith("/admin/inventory")) return "Holds"
  if (pathname.startsWith("/admin/purchase-orders")) return "Purchase orders"
  if (pathname.startsWith("/admin/suppliers")) return "Suppliers"
  if (pathname.startsWith("/admin/pending-users")) return "Pending users"
  if (pathname.startsWith("/admin/booking-requests")) return "Paddock requests"
  if (pathname.startsWith("/admin/agents")) return "Agents"
  if (pathname.startsWith("/admin/place-order")) return "Place order"
  if (pathname.startsWith("/admin/marketing")) return "Marketing"
  if (pathname.startsWith("/admin/help")) return "Help"
  if (pathname.startsWith("/admin/profile")) return "My profile"
  if (pathname.startsWith("/admin/mcp")) return "MCP keys"
  if (pathname.startsWith("/admin/settings") || pathname.startsWith("/admin/integrations")) return "Settings"
  return "Admin"
}

function itemIsActive(pathname: string, href: string): boolean {
  if (href === "/admin") return pathname === "/admin"
  const path = href.split("?")[0]
  if (path === "/admin/catalog" && pathname.startsWith("/admin/catalog/events")) return false
  if (path === "/admin/settings" && pathname.startsWith("/admin/integrations")) return true
  if (path === "/admin/settings" && pathname.startsWith("/admin/mcp")) return false
  return pathname === path || pathname.startsWith(`${path}/`)
}

function navigationFor(canManageSettings: boolean): NavItem[] {
  return navigation.flatMap((item) => {
    if (item.name === "Settings" && !canManageSettings) return []
    if (item.href === "/admin/settings" && !canManageSettings) return []
    if (!item.children) return [item]
    const children = item.children.filter((child) => {
      if (child.hidden) return false
      if (child.href === "/admin/imports" && !canManageSettings) return false
      if (child.href === "/admin/mcp" && !canManageSettings) return false
      if (child.href === "/admin/settings" && !canManageSettings) return false
      return true
    })
    if (children.length === 0) return []
    return [{ ...item, children }]
  })
}

function ProfileMenu({
  profileName,
  profileEmail,
  showRoadmap,
  festive,
  onSignOut,
}: {
  profileName: string
  profileEmail?: string
  showRoadmap: boolean
  festive: ReturnType<typeof useCrmFestive>
  onSignOut: () => void
}) {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setOpen(false)
  }, [pathname])

  useEffect(() => {
    if (!open) return
    function onPointerDown(event: PointerEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false)
    }
    document.addEventListener("pointerdown", onPointerDown)
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown)
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [open])

  const items = [
    { label: "My to-do list", href: "/admin/profile", icon: ListTodo },
    ...(showRoadmap ? [{ label: "Roadmap", href: "/admin/profile?tab=roadmap", icon: MapIcon }] : []),
    { label: "Change password", href: "/admin/profile?tab=password", icon: KeyRound },
  ]

  return (
    <div ref={menuRef} className="relative border-l border-slate-200 pl-3">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-2 rounded-md py-1 pl-1 pr-1.5 hover:bg-slate-50"
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-900 text-[10px] font-semibold text-white">
          {profileName.trim().charAt(0).toUpperCase() || "A"}
        </span>
        <span className="hidden max-w-[160px] truncate text-[11px] font-semibold text-slate-800 sm:block">
          {profileName}
        </span>
        <ChevronDown className={cn("h-3.5 w-3.5 text-slate-400 transition-transform", open && "rotate-180")} />
      </button>

      {open ? (
        <div
          role="menu"
          className="absolute right-0 top-full z-50 mt-2 w-60 overflow-hidden rounded-lg border border-[#eceef1] bg-white py-1 shadow-lg"
        >
          <div className="border-b border-[#f0f1f3] px-3 py-2.5">
            <p className="truncate text-[12px] font-semibold text-slate-900">{profileName}</p>
            {profileEmail ? <p className="truncate text-[11px] text-slate-500">{profileEmail}</p> : null}
          </div>
          {items.map((item) => (
            <NavLink
              key={item.href}
              href={item.href}
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 px-3 py-2 text-[12px] text-slate-700 hover:bg-slate-50"
            >
              <item.icon className="h-3.5 w-3.5 text-slate-400" />
              {item.label}
            </NavLink>
          ))}
          {festive.inWindow ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => festive.toggle()}
              className="flex w-full items-center gap-2.5 px-3 py-2 text-[12px] text-slate-700 hover:bg-slate-50"
            >
              <Snowflake className="h-3.5 w-3.5 text-slate-400" />
              {festive.active ? "Turn off festive mode" : "Turn on festive mode"}
            </button>
          ) : null}
          <button
            type="button"
            role="menuitem"
            onClick={onSignOut}
            className="flex w-full items-center gap-2.5 border-t border-[#f0f1f3] px-3 py-2 text-[12px] text-slate-700 hover:bg-slate-50"
          >
            <LogOut className="h-3.5 w-3.5 text-slate-400" />
            Sign out
          </button>
        </div>
      ) : null}
    </div>
  )
}

export function AdminLayout({
  children,
  profileName = "Admin",
  profileEmail,
  canManageSettings = false,
  showRoadmap = false,
}: {
  children: React.ReactNode
  profileName?: string
  profileEmail?: string
  canManageSettings?: boolean
  showRoadmap?: boolean
}) {
  const visibleNavigation = navigationFor(canManageSettings)
  const adminJumpDestinations = jumpDestinationsFor(visibleNavigation)
  const pathname = usePathname()
  const pendingPath = usePendingAdminPath()
  const navPath = pendingPath ?? pathname
  const router = useRouter()
  const festive = useCrmFestive()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    Inventory: pathname.startsWith("/admin/catalog") ||
      pathname.startsWith("/admin/purchase-orders") ||
      pathname.startsWith("/admin/suppliers") ||
      pathname.startsWith("/admin/inventory/sales-list") ||
      pathname.startsWith("/admin/inventory/negative-stock"),
    Portal: pathname.startsWith("/admin/pending-users") ||
      pathname.startsWith("/admin/booking-requests") ||
      pathname === "/admin/inventory" ||
      pathname.startsWith("/admin/agents") ||
      pathname.startsWith("/admin/place-order"),
    Sales:
      pathname.startsWith("/admin/leads") ||
      pathname.startsWith("/admin/enquiries") ||
      pathname.startsWith("/admin/assistant") ||
      pathname.startsWith("/admin/deals") ||
      pathname.startsWith("/admin/contracts") ||
      pathname.startsWith("/admin/sales-tracker") ||
      pathname.startsWith("/admin/templates") ||
      pathname.startsWith("/admin/imports"),
    Marketing: pathname.startsWith("/admin/marketing"),
  })

  useEffect(() => {
    setSidebarOpen(false)
  }, [pathname])

  async function handleSignOut() {
    const supabase = createClient()
    await supabase.auth.signOut()
    router.push("/login")
    router.refresh()
  }

  return (
    <div lang="en-GB" className="admin-shell min-h-dvh bg-[#f7f8fa]">
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-zk-black/50 z-40 lg:hidden"
          {...escapeCloseProps}
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        className={cn(
          "fixed top-0 left-0 z-50 h-dvh overflow-hidden overscroll-contain bg-[#070707] text-slate-100 border-r border-white/10 flex flex-col transition-transform duration-300 lg:translate-x-0 w-[min(224px,86vw)] lg:w-[224px] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]",
          sidebarOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <CrmFestiveSnow active={festive.active} />
        <div className="relative z-[2] flex h-16 items-center justify-between gap-2 border-b border-white/10 px-4">
          <NavLink href="/admin" className="block min-w-0">
            <span className="relative inline-block max-w-full">
              <Image
                src={LOGO_WHITE.src}
                alt="ZK Sports & Entertainment"
                width={LOGO_WHITE.width}
                height={LOGO_WHITE.height}
                className="h-11 w-auto max-w-full"
                sizes="192px"
                priority
              />
              <CrmFestiveHat active={festive.active} />
            </span>
          </NavLink>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="flex h-10 w-10 items-center justify-center rounded-md text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"
            aria-label="Close menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="relative z-[2] no-scrollbar flex-1 overflow-y-auto overscroll-contain p-2.5 space-y-1">
          {visibleNavigation.map((item) => {
            const isActive = item.href ? itemIsActive(navPath, item.href) : false
            const childActive = item.children?.some((child) => itemIsActive(navPath, child.href)) ?? false
            const expanded = openGroups[item.name] ?? childActive

            if (item.children) {
              return (
                <div key={item.name}>
                  <button
                    type="button"
                    onClick={() => setOpenGroups((prev) => ({ ...prev, [item.name]: !expanded }))}
                    className={cn(
                      "flex w-full items-center gap-2.5 rounded-md px-2.5 py-2.5 text-[12px] transition-colors lg:py-2",
                      childActive ? "text-white" : "text-slate-400 hover:bg-white/5 hover:text-white",
                    )}
                  >
                    <item.icon className={cn("h-4 w-4 shrink-0", childActive && "text-primary")} />
                    <span className="flex-1 text-left">{item.name}</span>
                    <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", expanded && "rotate-180")} />
                  </button>
                  {expanded ? (
                    <div className="mt-0.5 space-y-0.5">
                      {item.children.map((child) => {
                        const active = itemIsActive(navPath, child.href)
                        const ChildIcon = child.icon
                        return (
                          <NavLink
                            key={child.href}
                            href={child.href}
                            onClick={() => setSidebarOpen(false)}
                            className={cn(
                              "relative flex items-center gap-2 pl-8 pr-2.5 py-2.5 rounded-md text-[11px] transition-colors lg:py-2",
                              active
                                ? "bg-white/10 text-white font-medium"
                                : "text-slate-500 hover:bg-white/5 hover:text-slate-200",
                            )}
                          >
                            {active ? (
                              <span className="absolute inset-y-0 left-0 w-[3px] rounded-r-full bg-primary" />
                            ) : null}
                            {ChildIcon ? <ChildIcon className={cn("h-3.5 w-3.5", active && "text-primary")} /> : null}
                            <span>{child.name}</span>
                          </NavLink>
                        )
                      })}
                    </div>
                  ) : null}
                </div>
              )
            }

            if (item.disabled) {
              return (
                <div
                  key={item.name}
                  title="Coming soon"
                  className="flex cursor-not-allowed items-center gap-2.5 rounded-md px-2.5 py-2 text-[12px] text-slate-600"
                >
                  <item.icon className="h-4 w-4 flex-shrink-0" />
                  <span>{item.name}</span>
                </div>
              )
            }

            return (
              <NavLink
                key={item.name}
                href={item.href!}
                onClick={() => setSidebarOpen(false)}
                className={cn(
                  "relative flex items-center gap-2.5 rounded-md px-2.5 py-2.5 text-[12px] transition-all lg:py-2",
                  isActive
                    ? "text-white font-medium bg-white/10"
                    : "text-slate-400 hover:text-white hover:bg-white/5",
                )}
              >
                {isActive && (
                  <span className="absolute inset-y-0 left-0 w-[3px] rounded-r-full bg-primary" />
                )}
                <item.icon className={cn("h-4 w-4 flex-shrink-0", isActive ? "text-primary" : "")} />
                <span>{item.name}</span>
              </NavLink>
            )
          })}
        </nav>

        <div className="relative z-[2] p-3 border-t border-white/10 space-y-1">
          <NavLink
            href="/"
            className="flex items-center gap-2 px-3 py-2 rounded-md text-xs text-slate-400 hover:text-white hover:bg-white/5"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Trade portal
          </NavLink>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="flex items-center gap-2.5 w-full px-3 py-2 rounded-md text-xs text-slate-400 hover:text-white hover:bg-white/5 transition-colors"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        </div>
      </aside>

      <div className="min-w-0 lg:pl-[224px]">
        <header className="sticky top-0 z-30 border-b border-[#e9eaee] bg-white pt-[env(safe-area-inset-top)]">
          <div className="flex h-14 items-center justify-between gap-3 px-3 sm:h-16 sm:px-4 lg:px-7">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md hover:bg-muted lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <p className="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-800 md:hidden">
              {adminPageTitle(navPath)}
            </p>
            <AdminJumpSearch destinations={adminJumpDestinations} />
            <ProfileMenu
              profileName={profileName}
              profileEmail={profileEmail}
              showRoadmap={showRoadmap}
              festive={festive}
              onSignOut={() => void handleSignOut()}
            />
          </div>
        </header>

        <main className="min-h-[calc(100dvh-64px)] min-w-0 overflow-x-clip">{children}</main>
      </div>
    </div>
  )
}
