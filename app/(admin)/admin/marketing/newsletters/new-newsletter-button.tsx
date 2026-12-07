"use client"

import { useTransition } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { saveMarketingNewsletter } from "@/app/(admin)/admin/marketing/actions"
import { emptyNewsletterBody } from "@/lib/crm/marketing-newsletter-html"

export function NewNewsletterButton() {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <button
      type="button"
      disabled={pending}
      className="h-9 rounded-md bg-slate-900 px-3 text-[12px] font-semibold text-white"
      onClick={() =>
        start(async () => {
          const result = await saveMarketingNewsletter({
            name: "Untitled newsletter",
            subject: "",
            previewText: "",
            audienceId: null,
            body: emptyNewsletterBody(),
          })
          if (!result.ok || !result.id) toast.error(result.message)
          else router.push(`/admin/marketing/newsletters/${result.id}`)
        })
      }
    >
      New newsletter
    </button>
  )
}
