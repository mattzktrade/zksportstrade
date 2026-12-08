import { NextResponse } from "next/server"
import { createAdminClient } from "@/lib/supabase/admin"
import { isTrackableHttpUrl } from "@/lib/crm/marketing-newsletter-html"

export async function GET(request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params
  const target = new URL(request.url).searchParams.get("u") ?? ""
  if (!isTrackableHttpUrl(target)) {
    return NextResponse.redirect(new URL("/", request.url), 302)
  }
  const admin = createAdminClient()
  if (admin && token) {
    const { data } = await admin
      .from("marketing_newsletter_recipients")
      .select("id, first_clicked_at, click_count, opened_at")
      .eq("token", token)
      .maybeSingle()
    if (data) {
      const now = new Date().toISOString()
      await admin
        .from("marketing_newsletter_recipients")
        .update({
          opened_at: data.opened_at ?? now,
          first_clicked_at: data.first_clicked_at ?? now,
          click_count: Number(data.click_count ?? 0) + 1,
          last_clicked_url: target.slice(0, 2000),
        })
        .eq("id", data.id)
    }
  }
  return NextResponse.redirect(target, 302)
}
