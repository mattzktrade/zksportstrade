import { redirect } from "next/navigation"
import { MARKETING_CALENDAR_HREF } from "@/lib/crm/marketing-paths"

export default function MarketingIndexPage() {
  redirect(MARKETING_CALENDAR_HREF)
}
