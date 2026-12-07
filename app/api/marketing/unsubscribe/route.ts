import { NextResponse } from "next/server"
import { unsubscribeMarketingEmail } from "@/lib/crm/marketing-unsub-store"

export async function POST(request: Request) {
  const url = new URL(request.url)
  let token = url.searchParams.get("t") || ""
  if (!token) {
    try {
      const body = await request.formData()
      token = String(body.get("t") ?? "")
    } catch {
      /* empty */
    }
  }
  await unsubscribeMarketingEmail(token)
  return new NextResponse(null, { status: 204 })
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const token = url.searchParams.get("t") || ""
  return NextResponse.redirect(new URL(`/unsubscribe/marketing?t=${encodeURIComponent(token)}`, request.url))
}
