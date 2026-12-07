import { redirect } from "next/navigation"
import { MARKETING_FOLLOW_UP_HREF } from "@/lib/crm/marketing-paths"

export default function TemplatesRedirectPage() {
  redirect(MARKETING_FOLLOW_UP_HREF)
}
