"use client"

import { useRef, useState } from "react"
import Image from "next/image"
import { IconAlertTriangle, IconPlus, IconX } from "@tabler/icons-react"
import { cn } from "@/lib/utils"
import { RECEIPT_ACCEPT, canAddReceipt, receiptCountLabel, receiptOverflowText, splitByRoom } from "./payment-receipts"

export type ReceiptTileState = "ready" | "uploading" | "failed"

export interface ReceiptTile {
  id: string
  src: string
  state: ReceiptTileState
}

interface ReceiptFieldProps {
  tiles: ReceiptTile[]
  hint: string
  title?: string | null
  altPrefix?: string
  addLabel?: string
  limitSubject?: string
  error?: string | null
  locked?: boolean
  onAdd?: (files: File[]) => void
  onOpen?: (tile: ReceiptTile, index: number) => void
  onRemove?: (tile: ReceiptTile, index: number) => void
}

export const RECEIPT_TILE = "relative h-[7.5rem] w-24 shrink-0 overflow-hidden rounded-md border"

export default function ReceiptField({
  tiles,
  hint,
  title = "Soporte de pago",
  altPrefix = "Soporte de pago",
  addLabel,
  limitSubject,
  error,
  locked,
  onAdd,
  onOpen,
  onRemove,
}: ReceiptFieldProps) {
  const input = useRef<HTMLInputElement>(null)
  const [overflow, setOverflow] = useState<string | null>(null)
  const adding = !!onAdd && !locked && canAddReceipt(tiles.length)

  return (
    <div className="space-y-2">
      {title !== null && (
        <p className="text-sm font-medium">
          {title} <span className="font-normal text-muted-foreground">(opcional)</span>
        </p>
      )}
      <div className="flex flex-wrap gap-3" data-testid="receipt-tiles">
        {tiles.map((tile, index) => (
          <div key={tile.id} className={cn(RECEIPT_TILE, tile.state === "failed" && "border-destructive")}>
            <button
              type="button"
              className="relative block h-full w-full bg-muted"
              disabled={!onOpen || tile.state !== "ready"}
              onClick={() => onOpen?.(tile, index)}
              aria-label={`Ver foto ${index + 1} del soporte`}
            >
              <Image
                src={tile.src}
                alt={`${altPrefix}, foto ${index + 1}`}
                fill
                unoptimized
                sizes="6rem"
                className="object-cover"
              />
            </button>
            {tile.state === "uploading" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/55 px-2 text-xs text-white">
                <span className="h-1 w-full overflow-hidden rounded-full bg-white/30">
                  <span className="block h-full w-1/2 animate-pulse rounded-full bg-white" />
                </span>
                Subiendo...
              </div>
            )}
            {tile.state === "failed" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-destructive/55 text-xs font-medium text-white">
                <IconAlertTriangle className="h-4 w-4" />
                No subió
              </div>
            )}
            {onRemove && !locked && tile.state !== "uploading" && (
              <button
                type="button"
                className="absolute top-1 right-1 flex h-6 w-6 items-center justify-center rounded-md bg-background text-foreground shadow-sm hover:bg-muted"
                onClick={() => onRemove(tile, index)}
                aria-label={`Quitar foto ${index + 1}`}
              >
                <IconX className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        ))}
        {adding && (
          <button
            type="button"
            className={cn(
              RECEIPT_TILE,
              "flex flex-col items-center justify-center gap-1 border-dashed text-xs text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground",
            )}
            onClick={() => input.current?.click()}
          >
            <IconPlus className="h-4 w-4" />
            <span className="text-sm">{addLabel ?? "Subir imagen"}</span>
            {!addLabel && <span>{receiptCountLabel(tiles.length)}</span>}
          </button>
        )}
        <input
          ref={input}
          type="file"
          accept={RECEIPT_ACCEPT}
          multiple
          className="hidden"
          data-testid="receipt-input"
          onChange={(event) => {
            const { accepted, left } = splitByRoom(Array.from(event.target.files ?? []), tiles.length)
            event.target.value = ""
            setOverflow(left > 0 ? receiptOverflowText(left, limitSubject) : null)
            if (accepted.length > 0) onAdd?.(accepted)
          }}
        />
      </div>
      {overflow && !error && (
        <p className="text-sm text-destructive" role="alert" data-testid="receipt-overflow">
          {overflow}
        </p>
      )}
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      <p className="text-sm text-muted-foreground">{hint}</p>
    </div>
  )
}
