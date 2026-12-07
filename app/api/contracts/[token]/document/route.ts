import { NextRequest, NextResponse } from "next/server"
import { createAdminClient } from "@/lib/supabase/admin"
import { checkRateLimit, clientIpFromHeaders } from "@/lib/auth/rate-limit"
import { normalizeContractDraft } from "@/lib/contracts/content"
import { sha256 } from "@/lib/contracts/hash"
import { generateInclusionContractPdf } from "@/lib/contracts/pdf"
import { downloadContractDocument, tryDownloadContractDocument } from "@/lib/contracts/storage"
import { getPublicInclusionContract, publicContractDraft } from "@/lib/contracts/public"
import { clientSignaturePath, loadStoredZkSignature } from "@/lib/contracts/zk-signature"

export const runtime = "nodejs"

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  const ip = clientIpFromHeaders(request.headers)
  if (!checkRateLimit(`inclusion-contract:pdf:${ip}`, 40, 15 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many requests." }, { status: 429 })
  }
  const { token } = await context.params
  const { form } = await getPublicInclusionContract(token)
  if (!form) return NextResponse.json({ error: "Document not available." }, { status: 404 })

  try {
  let bytes: Uint8Array
  if (form.clientSigned && form.zkSigned) {
    const admin = createAdminClient()
    const { data } = admin
      ? await admin
          .from("inclusion_contracts")
          .select("signed_pdf_path")
          .eq("client_token_hash", sha256(token))
          .maybeSingle()
      : { data: null }
    if (data?.signed_pdf_path) {
      bytes = await downloadContractDocument(String(data.signed_pdf_path))
    } else {
      bytes = await generateInclusionContractPdf({
        documentRef: form.documentRef,
        draft: publicContractDraft(form),
        issuedAt: form.createdAt,
        signature: form.signerName
          ? {
              name: form.signerName,
              position: form.signerPosition ?? "",
              signedAt: form.signedAt ?? new Date().toISOString(),
            }
          : null,
        zkSignature: form.zkSignerName
          ? {
              name: form.zkSignerName,
              position: form.zkSignerPosition ?? "",
              signedAt: form.zkSignedAt ?? new Date().toISOString(),
            }
          : null,
      })
    }
  } else {
    const [clientPng, zk] = await Promise.all([
      form.clientSigned ? tryDownloadContractDocument(clientSignaturePath(form.documentRef)) : Promise.resolve(null),
      loadStoredZkSignature(form.documentRef),
    ])
    bytes = await generateInclusionContractPdf({
      documentRef: form.documentRef,
      draft: normalizeContractDraft(publicContractDraft(form)),
      issuedAt: form.createdAt,
      signature: form.signerName
        ? {
            name: form.signerName,
            position: form.signerPosition ?? "",
            signedAt: form.signedAt ?? new Date().toISOString(),
            pngBytes: clientPng ?? undefined,
          }
        : null,
      zkSignature: zk.meta
        ? {
            name: zk.meta.name,
            position: zk.meta.position,
            signedAt: zk.meta.signedAt,
            pngBytes: zk.pngBytes ?? undefined,
          }
        : null,
    })
  }

  const filename = `Inclusions-${form.documentRef.replace(/[^\w.-]+/g, "-")}.pdf`
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${filename}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  })
  } catch {
    return NextResponse.json({ error: "Document not available." }, { status: 404 })
  }
}
