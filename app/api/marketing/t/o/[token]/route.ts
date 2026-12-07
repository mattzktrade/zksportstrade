import { NextResponse } from "next/server"
import { createAdminClient } from "@/lib/supabase/admin"

const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64")

export async function GET(_request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params
  const admin = createAdminClient()
  if (admin && token) {
    const { data } = await admin
      .from("marketing_newsletter_recipients")
      .select("id, opened_at, open_count")
      .eq("token", token)
      .maybeSingle()
    if (data) {
      await admin
        .from("marketing_newsletter_recipients")
        .update({
          opened_at: data.opened_at ?? new Date().toISOString(),
          open_count: Number(data.open_count ?? 0) + 1,
        })
        .eq("id", data.id)
    }
  }
  return new NextResponse(GIF, {
    headers: {
      "Content-Type": "image/gif",
      "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
    },
  })
}
