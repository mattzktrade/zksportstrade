import { redirect } from "next/navigation"

/** Wix is disconnected. Keep this URL for old bookmarks. */
export default function WixIntegrationPage() {
  redirect("/admin/settings?tab=integrations")
}
