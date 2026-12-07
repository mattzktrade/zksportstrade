"use client"

import Image from "next/image"
import { useRef, useState } from "react"
import { CheckCircle2, Download, Eraser, LockKeyhole } from "lucide-react"
import { CONTRACT_SIGNATURE_CONSENT, CONTRACT_ZK_SIGNATURE_CONSENT } from "@/lib/contracts/content"
import type { PublicInclusionContract } from "@/lib/contracts/public"
import { SignatureCapture, type SignatureCaptureHandle } from "@/components/signature-capture"
import { BRAND_RED, LOGO_MAIN } from "@/lib/branding"
import { BOOKING_SELLER } from "@/lib/booking-forms/template"
import { billToPartyNames } from "@/lib/format/bill-to-party"

function isoDate(value: string): string {
  return value.slice(0, 10)
}

function PartySignPanel({
  title,
  completeLabel,
  completedName,
  completedPosition,
  consentText,
  defaultName,
  party,
  token,
  contentHash,
  onComplete,
}: {
  title: string
  completeLabel: string
  completedName: string | null
  completedPosition: string | null
  consentText: string
  defaultName: string
  party: "client" | "zk"
  token: string
  contentHash: string
  onComplete: (name: string, position: string) => void
}) {
  const padRef = useRef<SignatureCaptureHandle | null>(null)
  const [hasInk, setHasInk] = useState(false)
  const [signerName, setSignerName] = useState(defaultName)
  const [signerPosition, setSignerPosition] = useState("")
  const [consent, setConsent] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState("")
  const signed = Boolean(completedName)

  async function submit() {
    if (signerName.trim().length < 2) {
      setError("Enter your full name.")
      return
    }
    if (signerPosition.trim().length < 2) {
      setError("Enter your position.")
      return
    }
    const signatureDataUrl = padRef.current?.toDataURL() ?? ""
    if (!hasInk || !padRef.current?.hasInk() || !signatureDataUrl.startsWith("data:image/png")) {
      setError("Add your signature by drawing it or typing it.")
      return
    }
    if (!consent) {
      setError(party === "zk" ? "Please confirm you are authorised to sign for ZK." : "Please confirm you accept these terms.")
      return
    }
    setSubmitting(true)
    setError("")
    try {
      const response = await fetch("/api/contracts/sign", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          token,
          party,
          signerName: signerName.trim(),
          signerPosition: signerPosition.trim(),
          contentHash,
          signatureDataUrl,
          consent: true,
        }),
      })
      const payload = (await response.json()) as { error?: string }
      if (!response.ok) throw new Error(payload.error || "Could not record your signature.")
      onComplete(signerName.trim(), signerPosition.trim())
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Could not record your signature.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="rounded-lg border border-[#e5e5e5] p-4">
      <h3 className="text-sm font-bold">{title}</h3>
      {signed ? (
        <div className="mt-4 rounded-md border border-[#e5e5e5] bg-[#f7f7f7] p-4 text-center">
          <CheckCircle2 className="mx-auto h-7 w-7 text-[#010101]" />
          <p className="mt-2 text-sm font-bold">{completeLabel}</p>
          <p className="mt-1 text-xs leading-5 text-[#6b6b6b]">
            {completedName}
            {completedPosition ? `, ${completedPosition}` : ""}
          </p>
        </div>
      ) : (
        <>
          <div className="mt-4 flex items-center justify-between gap-3">
            <label className="text-xs font-semibold text-[#6b6b6b]">Signature</label>
            <button
              type="button"
              onClick={() => padRef.current?.clear()}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6b6b6b] hover:text-[#010101]"
            >
              <Eraser className="h-3.5 w-3.5" /> Clear
            </button>
          </div>
          <SignatureCapture
            padRef={padRef}
            disabled={false}
            typedName={signerName}
            onHasInkChange={setHasInk}
            className="mt-3 h-28 w-full border-b border-[#010101] bg-white"
          />
          <p className="mt-2 text-xs text-[#6b6b6b]">Date : {isoDate(new Date().toISOString())}</p>
          <div className="mt-4 grid gap-3">
            <label className="block text-sm font-semibold">
              Full legal name
              <input
                value={signerName}
                onChange={(event) => setSignerName(event.target.value)}
                autoComplete="name"
                maxLength={160}
                className="mt-2 h-11 w-full rounded-md border border-[#d4d4d4] px-3 font-normal outline-none focus:border-[#F90202] focus:ring-2 focus:ring-[#F90202]/15"
              />
            </label>
            <label className="block text-sm font-semibold">
              Position
              <input
                value={signerPosition}
                onChange={(event) => setSignerPosition(event.target.value)}
                autoComplete="organization-title"
                maxLength={160}
                className="mt-2 h-11 w-full rounded-md border border-[#d4d4d4] px-3 font-normal outline-none focus:border-[#F90202] focus:ring-2 focus:ring-[#F90202]/15"
              />
            </label>
          </div>
          <label className="mt-4 flex items-start gap-3 text-sm leading-6 text-[#333]">
            <input
              type="checkbox"
              checked={consent}
              onChange={(event) => setConsent(event.target.checked)}
              className="mt-1 h-4 w-4 accent-[#F90202]"
            />
            <span>{consentText}</span>
          </label>
          {error ? <p className="mt-3 text-sm font-semibold text-[#F90202]">{error}</p> : null}
          <button
            type="button"
            disabled={submitting}
            onClick={() => void submit()}
            className="mt-4 h-11 w-full rounded-md bg-[#010101] px-5 text-sm font-bold text-white hover:bg-[#222] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? "Recording secure signature…" : party === "zk" ? "Sign for ZK" : "Agree and sign"}
          </button>
        </>
      )}
    </div>
  )
}

export function ContractSigningClient({
  token,
  form,
}: {
  token: string
  form: PublicInclusionContract
}) {
  const [clientSigned, setClientSigned] = useState(form.clientSigned)
  const [clientName, setClientName] = useState(form.signerName)
  const [clientPosition, setClientPosition] = useState(form.signerPosition)
  const [zkSigned, setZkSigned] = useState(form.zkSigned)
  const [zkName, setZkName] = useState(form.zkSignerName)
  const [zkPosition, setZkPosition] = useState(form.zkSignerPosition)
  const fullySigned = clientSigned && zkSigned
  const facts = [
    ["Event", form.content.event],
    ["Dates", form.content.dates],
    ["Operating hours", form.content.operatingHours],
    ["Guest allocation", form.content.guestAllocation],
  ].filter(([, value]) => value.trim())

  const expiry = new Date(form.expiresAt).toLocaleString("en-GB", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "UTC",
  })

  return (
    <main className="min-h-screen bg-[#f3f3f3] px-4 py-8 text-[#010101] sm:px-6 lg:py-12">
      <div className="mx-auto max-w-4xl">
        <section className="rounded-xl border border-[#e5e5e5] bg-white shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-8 px-8 py-8 sm:px-10">
            <div>
              <Image
                src={LOGO_MAIN.src}
                alt="ZK Sports & Entertainment"
                width={LOGO_MAIN.width}
                height={LOGO_MAIN.height}
                className="h-10 w-auto"
                sizes="200px"
                priority
              />
              <div className="mt-3 flex items-center gap-1.5 text-[11px] text-[#6b6b6b]">
                <LockKeyhole className="h-3.5 w-3.5" />
                Encrypted secure link · expires {expiry} UTC
              </div>
            </div>
            <div className="text-right text-xs leading-6 text-[#010101]">
              {BOOKING_SELLER.addressLines.map((line) => (
                <div key={line}>{line}</div>
              ))}
              <div>TRN {BOOKING_SELLER.trn}</div>
            </div>
          </div>

          <div className="flex flex-wrap items-start justify-between gap-8 px-8 pb-4 sm:px-10">
            <div>
              <h1 className="text-2xl font-bold" style={{ color: BRAND_RED }}>
                Contract N° {form.documentRef}
              </h1>
              <p className="mt-3 text-sm">Date : {isoDate(form.signedAt ?? form.createdAt)}</p>
            </div>
            <div className="text-right">
              <div className="text-sm font-bold" style={{ color: BRAND_RED }}>
                BILL TO:
              </div>
              <div className="mt-2 space-y-0.5 text-sm leading-6">
                {billToPartyNames(form.companyName, form.clientName).map((name) => (
                  <div key={name} className="font-semibold">
                    {name}
                  </div>
                ))}
                {form.clientEmail ? <div>{form.clientEmail}</div> : null}
              </div>
            </div>
          </div>

          <div className="px-8 py-8 sm:px-10">
            <h2 className="text-center text-base font-bold underline decoration-1 underline-offset-8">
              {form.title}
            </h2>

            {facts.length > 0 ? (
              <div className="mt-8 overflow-hidden rounded-md border border-[#e5e5e5]">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="bg-[#f0f0f0] text-[#6b6b6b]">
                      <th className="border-r border-[#e5e5e5] px-4 py-3 text-left font-semibold">Item</th>
                      <th className="px-4 py-3 text-left font-semibold">Detail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {facts.map(([label, value]) => (
                      <tr key={label} className="border-t border-[#e5e5e5]">
                        <td className="w-[28%] border-r border-[#e5e5e5] px-4 py-4 font-medium">{label}</td>
                        <td className="px-4 py-4 leading-6">{value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}

            <div className="mt-10 space-y-6">
              {form.content.sections.map((section, index) => (
                <section key={section.id}>
                  <h3 className="text-sm font-bold">
                    {index + 1}. {section.heading}
                  </h3>
                  <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-6">
                    {section.bullets.map((bullet, bulletIndex) => (
                      <li key={`${section.id}-${bulletIndex}`}>{bullet}</li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>

            <p className="mt-12 text-xs font-bold uppercase leading-6 tracking-wide">
              {form.content.confirmationIntro}
            </p>

            {fullySigned ? (
              <div className="mt-8 rounded-md border border-[#e5e5e5] bg-[#f7f7f7] p-4 text-center">
                <CheckCircle2 className="mx-auto h-8 w-8 text-[#010101]" />
                <p className="mt-2 text-sm font-bold">This contract is fully signed</p>
                <p className="mt-1 text-xs leading-5 text-[#6b6b6b]">
                  {clientName}
                  {clientPosition ? `, ${clientPosition}` : ""} and {zkName}
                  {zkPosition ? `, ${zkPosition}` : ""}. A copy has been sent by email.
                </p>
              </div>
            ) : (
              <div className="mt-8 grid gap-4 md:grid-cols-2">
                <PartySignPanel
                  title={`${form.clientName || "Recipient"} signature`}
                  completeLabel="Recipient signature is complete"
                  completedName={clientSigned ? clientName : null}
                  completedPosition={clientSigned ? clientPosition : null}
                  consentText={CONTRACT_SIGNATURE_CONSENT}
                  defaultName={form.clientName}
                  party="client"
                  token={token}
                  contentHash={form.contentHash}
                  onComplete={(name, position) => {
                    setClientSigned(true)
                    setClientName(name)
                    setClientPosition(position)
                  }}
                />
                <PartySignPanel
                  title="ZK Sports & Entertainment signature"
                  completeLabel="ZK signature is complete"
                  completedName={zkSigned ? zkName : null}
                  completedPosition={zkSigned ? zkPosition : null}
                  consentText={CONTRACT_ZK_SIGNATURE_CONSENT}
                  defaultName=""
                  party="zk"
                  token={token}
                  contentHash={form.contentHash}
                  onComplete={(name, position) => {
                    setZkSigned(true)
                    setZkName(name)
                    setZkPosition(position)
                  }}
                />
              </div>
            )}
          </div>

          <div className="border-t border-[#e5e5e5] px-8 py-8 sm:px-10">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold">Agreement documents</h2>
              <a
                href={`/api/contracts/${encodeURIComponent(token)}/document`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-md border border-[#d4d4d4] px-3 py-2 text-sm font-semibold hover:bg-[#f7f7f7]"
              >
                <Download className="h-4 w-4" />
                View PDF
              </a>
            </div>
          </div>
        </section>
        <p className="mt-5 text-center text-xs leading-5 text-[#6b6b6b]">
          Share this link only with the named recipient and an authorised ZK signatory.
          Signature evidence includes the document snapshot, timestamp, IP address, and browser details.
        </p>
      </div>
    </main>
  )
}
