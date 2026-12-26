"use client"

import { useState } from "react"
import Image from "next/image"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useAddLoanReceipt, useRemoveLoanReceipt, type LoanReceiptScope } from "@/hooks/useLoanReceipts"
import type { PaymentReceiptView } from "@/hooks/usePaymentReceipts"
import { receiptFileProblem, receiptSrc } from "../../purchases/features/payment-receipts"
import ReceiptField, { RECEIPT_TILE, type ReceiptTile } from "../../purchases/features/receipt-field"
import ReceiptViewer, { type ViewerPhoto } from "../../purchases/features/receipt-viewer"

interface LoanReceiptsPanelProps {
  scope: LoanReceiptScope
  receipts: readonly PaymentReceiptView[]
  title: string | null
  altPrefix: string
  hint: string
  viewerDescription: string
  addedText: string
  removedText: string
  removeNote: string
  compact?: boolean
  limitSubject?: string
}

export default function LoanReceiptsPanel({
  scope,
  receipts,
  title,
  altPrefix,
  hint,
  viewerDescription,
  addedText,
  removedText,
  removeNote,
  compact,
  limitSubject,
}: LoanReceiptsPanelProps) {
  const add = useAddLoanReceipt(scope)
  const [uploading, setUploading] = useState<ReceiptTile[]>([])
  const [error, setError] = useState<string | null>(null)
  const [viewing, setViewing] = useState<number | null>(null)
  const [removing, setRemoving] = useState<ViewerPhoto | null>(null)

  const photos: ViewerPhoto[] = receipts.map((receipt) => ({ id: receipt.id, src: receiptSrc(receipt.url) }))
  const tiles: ReceiptTile[] = [...photos.map((photo) => ({ ...photo, state: "ready" as const })), ...uploading]

  const handleAdd = async (files: File[]) => {
    setError(null)
    for (const file of files) {
      const problem = receiptFileProblem(file)
      if (problem) {
        setError(problem)
        continue
      }
      const tile: ReceiptTile = { id: crypto.randomUUID(), src: URL.createObjectURL(file), state: "uploading" }
      setUploading((current) => [...current, tile])
      try {
        await add.mutateAsync(file)
        toast.success(addedText)
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : "No se pudo subir la foto")
      } finally {
        setUploading((current) => current.filter((item) => item.id !== tile.id))
        URL.revokeObjectURL(tile.src)
      }
    }
  }

  return (
    <>
      <ReceiptField
        tiles={tiles}
        title={title}
        altPrefix={altPrefix}
        addLabel={compact ? "Agregar" : undefined}
        limitSubject={limitSubject}
        hint={hint}
        error={error}
        locked={uploading.length > 0}
        onAdd={handleAdd}
        onOpen={(_, index) => setViewing(index)}
        onRemove={compact ? undefined : (tile) => setRemoving({ id: tile.id, src: tile.src })}
      />
      <ReceiptViewer
        photos={photos}
        index={viewing}
        description={viewerDescription}
        onIndexChange={setViewing}
        onRemove={setRemoving}
      />
      <RemoveDialog
        scope={scope}
        photo={removing}
        removedText={removedText}
        removeNote={removeNote}
        onDone={(removed) => {
          setRemoving(null)
          if (removed) setViewing(null)
        }}
      />
    </>
  )
}

function RemoveDialog({
  scope,
  photo,
  removedText,
  removeNote,
  onDone,
}: {
  scope: LoanReceiptScope
  photo: ViewerPhoto | null
  removedText: string
  removeNote: string
  onDone: (removed: boolean) => void
}) {
  const remove = useRemoveLoanReceipt(scope)
  const [error, setError] = useState<string | null>(null)

  const handleRemove = async () => {
    if (!photo || remove.isPending) return
    setError(null)
    try {
      await remove.mutateAsync(photo.id)
      toast.success(removedText)
      onDone(true)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "No se pudo quitar la foto")
    }
  }

  return (
    <Dialog
      open={!!photo}
      onOpenChange={(open) => {
        if (open) return
        setError(null)
        onDone(false)
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>¿Quitar esta foto?</DialogTitle>
        </DialogHeader>
        <div className="flex items-start gap-4">
          {photo && (
            <div className={RECEIPT_TILE}>
              <Image src={photo.src} alt="La foto que vas a quitar" fill unoptimized sizes="6rem" className="object-cover" />
            </div>
          )}
          <DialogDescription>{removeNote}</DialogDescription>
        </div>
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onDone(false)}>
            No
          </Button>
          <Button type="button" variant="destructive" disabled={remove.isPending} onClick={handleRemove}>
            {remove.isPending ? "Quitando..." : "Quitar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
