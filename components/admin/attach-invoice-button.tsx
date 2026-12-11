"use client"

import { useRef } from "react"
import { Paperclip, X } from "lucide-react"

export const PURCHASE_ORDER_DOC_ACCEPT =
  ".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/jpeg,image/png,image/webp"

export function AttachInvoiceButton({
  files,
  onAdd,
  onRemove,
  multiple = false,
  disabled,
  compact,
}: {
  files: File[]
  onAdd: (files: File[]) => void
  onRemove?: (index: number) => void
  multiple?: boolean
  disabled?: boolean
  compact?: boolean
}) {
  const inputRef = useRef<HTMLInputElement>(null)

  return (
    <div className="space-y-2">
      <input
        ref={inputRef}
        type="file"
        accept={PURCHASE_ORDER_DOC_ACCEPT}
        multiple={multiple}
        disabled={disabled}
        className="sr-only"
        onChange={(event) => {
          const picked = Array.from(event.target.files ?? [])
          if (picked.length > 0) onAdd(picked)
          event.target.value = ""
        }}
      />
      <button
        type="button"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
        className={
          compact
            ? "inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium text-foreground hover:bg-muted disabled:opacity-50"
            : "inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
        }
      >
        <Paperclip className={compact ? "h-3 w-3" : "h-4 w-4"} />
        Attach invoice
      </button>
      {files.length > 0 ? (
        <ul className="space-y-1">
          {files.map((file, index) => (
            <li
              key={`${file.name}-${file.size}-${index}`}
              className="flex items-center justify-between gap-2 rounded border border-border bg-background px-2 py-1 text-xs"
            >
              <span className="truncate">{file.name}</span>
              {onRemove ? (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onRemove(index)}
                  className="inline-flex items-center gap-0.5 text-[10px] font-medium text-destructive hover:underline disabled:opacity-50"
                >
                  <X className="h-3 w-3" />
                  Remove
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          PDF, Word, or image of the supplier invoice or contract.
        </p>
      )}
    </div>
  )
}
