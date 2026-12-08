import { NextResponse } from "next/server"

/** Website/Wix order webhooks are retired. Acknowledge so leftover deliveries stop retrying. */
export async function POST() {
  return NextResponse.json({ ok: true, ignored: true })
}

export async function GET() {
  return NextResponse.json({ ok: true, ignored: true })
}
