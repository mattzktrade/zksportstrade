import { NextRequest, NextResponse } from "next/server"
import { createAdminClient } from "@/lib/supabase/admin"
import { checkRateLimit, clientIpFromHeaders } from "@/lib/auth/rate-limit"
import { getServerSiteOrigin } from "@/lib/auth/site-origin"
import { getRequestEvidence } from "@/lib/booking-forms/request-evidence"
import { parseSignaturePng } from "@/lib/booking-forms/storage"
import {
  CONTRACT_SIGNATURE_CONSENT,
  CONTRACT_ZK_SIGNATURE_CONSENT,
  contractLinkExpired,
  normalizeContractDraft,
  type ContractDraft,
} from "@/lib/contracts/content"
import { contractContentHash, sha256, stableJson } from "@/lib/contracts/hash"
import { generateInclusionContractPdf } from "@/lib/contracts/pdf"
import { tryDownloadContractDocument, uploadContractDocument } from "@/lib/contracts/storage"
import {
  clientSignaturePath,
  loadStoredZkSignature,
  saveStoredZkSignature,
} from "@/lib/contracts/zk-signature"
import {
  sendInclusionContractSignedEmail,
  sendInclusionContractZkCountersignEmail,
} from "@/lib/email/send-inclusion-contract"

export const runtime = "nodejs"

type Party = "client" | "zk"

function signingUrl(token: string): string {
  return `${getServerSiteOrigin()}/sign/contract/${encodeURIComponent(token)}`
}

export async function POST(request: NextRequest) {
  try {
    const ip = clientIpFromHeaders(request.headers)
    if (!checkRateLimit(`inclusion-contract:sign:${ip}`, 20, 15 * 60 * 1000)) {
      return NextResponse.json({ error: "Too many attempts. Try again shortly." }, { status: 429 })
    }
    const body = (await request.json()) as Record<string, unknown>
    const token = String(body.token ?? "").trim()
    const party: Party = body.party === "zk" ? "zk" : "client"
    const signerName = String(body.signerName ?? "").trim()
    const signerPosition = String(body.signerPosition ?? "").trim()
    const contentHash = String(body.contentHash ?? "").trim()
    const signatureDataUrl = String(body.signatureDataUrl ?? "")
    if (!/^[A-Za-z0-9_-]{40,80}$/.test(token)) {
      return NextResponse.json({ error: "This signing link is not valid." }, { status: 404 })
    }
    if (signerName.length < 2 || signerName.length > 160) {
      return NextResponse.json({ error: "Enter your full name." }, { status: 400 })
    }
    if (signerPosition.length < 2 || signerPosition.length > 120) {
      return NextResponse.json({ error: "Enter your position." }, { status: 400 })
    }
    if (body.consent !== true) {
      return NextResponse.json({
        error: party === "zk" ? "Please confirm you are authorised to sign for ZK." : "Please confirm you accept these terms.",
      }, { status: 400 })
    }

    const admin = createAdminClient()
    if (!admin) return NextResponse.json({ error: "Signing is not available right now." }, { status: 503 })

    const { data: form, error } = await admin
      .from("inclusion_contracts")
      .select(
        "id, document_ref, title, status, company_name, client_name, client_email, content, content_hash, client_token_expires_at, client_signing_token, created_at, signer_name",
      )
      .eq("client_token_hash", sha256(token))
      .maybeSingle()
    if (error || !form) {
      return NextResponse.json({ error: "This signing link is not valid." }, { status: 404 })
    }
    const zkExisting = await loadStoredZkSignature(String(form.document_ref))
    const { data: clientRow } = await admin
      .from("inclusion_contract_signatures")
      .select("id, signer_name, signer_position, signed_at, signature_path")
      .eq("contract_id", form.id)
      .maybeSingle()
    const clientSigned = Boolean(clientRow || form.signer_name)
    if (form.status === "signed" && clientSigned && zkExisting.meta) {
      return NextResponse.json({ ok: true, alreadySigned: true })
    }
    if (!["sent", "viewed", "signed"].includes(String(form.status))) {
      return NextResponse.json({ error: "This contract can no longer be signed." }, { status: 409 })
    }
    if (contractLinkExpired(String(form.status), form.client_token_expires_at ? String(form.client_token_expires_at) : null)) {
      return NextResponse.json({ error: "This signing link has expired. Ask ZK for a new one." }, { status: 410 })
    }
    const draft = normalizeContractDraft({
      title: String(form.title),
      companyName: String(form.company_name ?? ""),
      clientName: String(form.client_name ?? ""),
      clientEmail: String(form.client_email ?? ""),
      content: form.content,
    })
    if (contentHash !== String(form.content_hash) || contractContentHash(draft) !== String(form.content_hash)) {
      return NextResponse.json(
        { error: "This contract was updated. Refresh the page, review it again, then sign." },
        { status: 409 },
      )
    }
    const signatureBytes = parseSignaturePng(signatureDataUrl)
    const signatureHash = sha256(signatureBytes)
    const signedAt = new Date().toISOString()

    if (party === "zk") {
      if (zkExisting.meta) return NextResponse.json({ ok: true, alreadySigned: true, party: "zk" })
      await saveStoredZkSignature({
        documentRef: String(form.document_ref),
        name: signerName,
        position: signerPosition,
        signedAt,
        signatureSha256: signatureHash,
        pngBytes: signatureBytes,
        consentText: CONTRACT_ZK_SIGNATURE_CONSENT,
      })
      await admin.from("inclusion_contract_events").insert({
        contract_id: form.id,
        event_type: "zk_signed",
        actor_email: signerName,
        metadata: { signerName, signerPosition },
      })
    } else {
      if (clientSigned) return NextResponse.json({ ok: true, alreadySigned: true, party: "client" })
      const evidenceHash = sha256(
        stableJson({
          contractId: form.id,
          signerName,
          signerPosition,
          signatureHash,
          contentHash,
        }),
      )
      const signaturePath = clientSignaturePath(String(form.document_ref))
      await uploadContractDocument(signaturePath, signatureBytes, "image/png")
      const evidence = getRequestEvidence(request.headers)
      const { error: signatureError } = await admin.from("inclusion_contract_signatures").insert({
        contract_id: form.id,
        signer_name: signerName,
        signer_position: signerPosition,
        signer_email: draft.clientEmail,
        signature_path: signaturePath,
        signature_sha256: signatureHash,
        evidence_hash: evidenceHash,
        consent_text: CONTRACT_SIGNATURE_CONSENT,
        ip_address: evidence.ipAddress,
        location: evidence.location,
        user_agent: evidence.userAgent,
        signed_at: signedAt,
      })
      if (signatureError && !/duplicate|unique/i.test(signatureError.message)) {
        console.warn("[contracts] signature row:", signatureError.message)
      }
      if (form.status !== "signed") {
        await admin
          .from("inclusion_contracts")
          .update({
            signer_name: signerName,
            signer_position: signerPosition,
            signer_email: draft.clientEmail,
            updated_at: signedAt,
          })
          .eq("id", form.id)
          .in("status", ["sent", "viewed"])
      }
      await admin.from("inclusion_contract_events").insert({
        contract_id: form.id,
        event_type: "client_signed",
        actor_email: draft.clientEmail,
        metadata: { signerName, signerPosition },
      })
    }

    const complete = await finalizeIfBothSigned(admin, {
      id: String(form.id),
      documentRef: String(form.document_ref),
      draft,
      createdAt: form.created_at ? String(form.created_at) : signedAt,
    })
    if (!complete && party === "client" && form.client_signing_token) {
      const notify = await sendInclusionContractZkCountersignEmail({
        documentRef: String(form.document_ref),
        title: draft.title,
        clientName: signerName,
        companyName: draft.companyName,
        eventName: draft.content.event,
        signingUrl: signingUrl(String(form.client_signing_token)),
      })
      if (!notify.ok) {
        await admin
          .from("inclusion_contracts")
          .update({ last_error: notify.error ?? notify.skipped ?? "ZK countersign email was not sent." })
          .eq("id", form.id)
      }
    }
    return NextResponse.json({ ok: true, complete, party })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not record the signature."
    const safe = /signature|png|empty|large|invalid/i.test(message) ? message : "Could not record the signature."
    return NextResponse.json({ error: safe }, { status: 400 })
  }
}

async function finalizeIfBothSigned(
  admin: NonNullable<ReturnType<typeof createAdminClient>>,
  input: { id: string; documentRef: string; draft: ContractDraft; createdAt: string },
): Promise<boolean> {
  const [{ data: clientRow }, zk] = await Promise.all([
    admin
      .from("inclusion_contract_signatures")
      .select("signer_name, signer_position, signed_at, signature_path")
      .eq("contract_id", input.id)
      .maybeSingle(),
    loadStoredZkSignature(input.documentRef),
  ])
  if (!clientRow || !zk.meta) return false
  const clientPng =
    (await tryDownloadContractDocument(String(clientRow.signature_path || clientSignaturePath(input.documentRef)))) ??
    undefined
  const signedAt = new Date().toISOString()
  const pdfPath = `contracts/${input.documentRef}/signed.pdf`
  const pdf = await generateInclusionContractPdf({
    documentRef: input.documentRef,
    draft: input.draft,
    issuedAt: input.createdAt,
    signature: {
      name: String(clientRow.signer_name),
      position: String(clientRow.signer_position ?? ""),
      signedAt: String(clientRow.signed_at ?? signedAt),
      pngBytes: clientPng,
    },
    zkSignature: {
      name: zk.meta.name,
      position: zk.meta.position,
      signedAt: zk.meta.signedAt,
      pngBytes: zk.pngBytes ?? undefined,
    },
  })
  await uploadContractDocument(pdfPath, pdf, "application/pdf")
  const { error: updateError } = await admin
    .from("inclusion_contracts")
    .update({
      status: "signed",
      signed_at: signedAt,
      signed_pdf_path: pdfPath,
      last_error: null,
      updated_at: signedAt,
    })
    .eq("id", input.id)
    .in("status", ["sent", "viewed", "signed"])
  if (updateError) {
    console.warn("[contracts] complete:", updateError.message)
    return false
  }
  await admin.from("inclusion_contract_events").insert({
    contract_id: input.id,
    event_type: "signed",
    actor_email: input.draft.clientEmail,
    metadata: {
      clientName: clientRow.signer_name,
      zkName: zk.meta.name,
    },
  })
  const email = await sendInclusionContractSignedEmail({
    recipientEmail: input.draft.clientEmail,
    recipientName: String(clientRow.signer_name),
    companyName: input.draft.companyName,
    documentRef: input.documentRef,
    title: input.draft.title,
    pdf,
  })
  if (!email.ok) {
    await admin
      .from("inclusion_contracts")
      .update({ last_error: email.error ?? email.skipped ?? "Signed copy email was not sent." })
      .eq("id", input.id)
  }
  return true
}
