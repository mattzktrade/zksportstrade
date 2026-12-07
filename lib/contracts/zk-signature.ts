import { uploadContractDocument, tryDownloadContractDocument } from "@/lib/contracts/storage"

export type StoredZkSignature = {
  name: string
  position: string
  signedAt: string
  signatureSha256: string
  consentText?: string
}

export function clientSignaturePath(documentRef: string): string {
  return `contracts/${documentRef}/signature.png`
}

export function zkSignaturePaths(documentRef: string): { png: string; json: string } {
  return {
    png: `contracts/${documentRef}/zk-signature.png`,
    json: `contracts/${documentRef}/zk-signature.json`,
  }
}

export async function loadStoredZkSignature(documentRef: string): Promise<{
  meta: StoredZkSignature | null
  pngBytes: Uint8Array | null
}> {
  const paths = zkSignaturePaths(documentRef)
  const jsonBytes = await tryDownloadContractDocument(paths.json)
  const pngBytes = await tryDownloadContractDocument(paths.png)
  if (!jsonBytes) return { meta: null, pngBytes }
  try {
    const meta = JSON.parse(new TextDecoder().decode(jsonBytes)) as StoredZkSignature
    if (!String(meta?.name ?? "").trim() || !String(meta?.signedAt ?? "").trim()) {
      return { meta: null, pngBytes }
    }
    return { meta, pngBytes }
  } catch {
    return { meta: null, pngBytes }
  }
}

export async function saveStoredZkSignature(input: {
  documentRef: string
  name: string
  position: string
  signedAt: string
  signatureSha256: string
  pngBytes: Uint8Array
  consentText?: string
}): Promise<void> {
  const paths = zkSignaturePaths(input.documentRef)
  const meta: StoredZkSignature = {
    name: input.name,
    position: input.position,
    signedAt: input.signedAt,
    signatureSha256: input.signatureSha256,
    consentText: input.consentText,
  }
  await uploadContractDocument(paths.png, input.pngBytes, "image/png")
  await uploadContractDocument(paths.json, new TextEncoder().encode(JSON.stringify(meta)), "application/json")
}
