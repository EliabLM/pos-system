"use client"

import { useState } from "react"
import Image from "next/image"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useAddPaymentReceipt, useRemovePaymentReceipt } from "@/hooks/usePaymentReceipts"
import type { PurchaseDetail, SupplierPaymentView } from "@/hooks/usePurchases"
import { purchaseName } from "./opening-balance"
import {
  RECEIPT_HINT,
  receiptFileProblem,
  receiptSrc,
  uploadingOf,
  withUploading,
  withoutUploading,
  type UploadingByPayment,
} from "./payment-receipts"
import { day } from "./purchase-days"
import { formatPurchaseMoney } from "./purchase-payments"
import ReceiptField, { RECEIPT_TILE, type ReceiptTile } from "./receipt-field"
import ReceiptViewer, { type ViewerPhoto } from "./receipt-viewer"

const OPEN_HINT = "Toca una foto para verla en grande. Agregar o quitar queda en la Bitácora."

export const paymentSummary = (payment: SupplierPaymentView): string =>
  `${payment.paymentMethod.name} · ${day(payment.paymentDate)} · ${formatPurchaseMoney(payment.amount)}`

interface PaymentReceiptsDialogProps {
  purchase: PurchaseDetail
  payment: SupplierPaymentView | null
  onOpenChange: (open: boolean) => void
}

export default function PaymentReceiptsDialog({ purchase, payment, onOpenChange }: PaymentReceiptsDialogProps) {
  const add = useAddPaymentReceipt(purchase.id)
  const [uploadingByPayment, setUploadingByPayment] = useState<UploadingByPayment<ReceiptTile>>({})
  const [error, setError] = useState<string | null>(null)
  const [viewing, setViewing] = useState<number | null>(null)
  const [removing, setRemoving] = useState<ViewerPhoto | null>(null)

  const uploading = payment ? uploadingOf(uploadingByPayment, payment.id) : []
  const photos: ViewerPhoto[] = (payment?.receipts ?? []).map((receipt) => ({ id: receipt.id, src: receiptSrc(receipt.url) }))
  const tiles: ReceiptTile[] = [...photos.map((photo) => ({ ...photo, state: "ready" as const })), ...uploading]

  const close = (open: boolean) => {
    if (open) return
    setError(null)
    setViewing(null)
    onOpenChange(false)
  }

  const handleAdd = async (files: File[]) => {
    if (!payment) return
    const paymentId = payment.id
    setError(null)
    for (const file of files) {
      const problem = receiptFileProblem(file)
      if (problem) {
        setError(problem)
        continue
      }
      const tile: ReceiptTile = { id: crypto.randomUUID(), src: URL.createObjectURL(file), state: "uploading" }
      setUploadingByPayment((current) => withUploading(current, paymentId, tile))
      try {
        await add.mutateAsync({ paymentId, file, key: null, remember: () => undefined })
        toast.success("Foto agregada al soporte del pago.")
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : "No se pudo subir la foto")
      } finally {
        setUploadingByPayment((current) => withoutUploading(current, paymentId, tile.id))
        URL.revokeObjectURL(tile.src)
      }
    }
  }

  const description = payment ? `${purchaseName(purchase).reference} · ${paymentSummary(payment)}` : ""

  return (
    <>
      <Dialog open={!!payment} onOpenChange={close}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Soporte del pago</DialogTitle>
            <DialogDescription>{payment ? paymentSummary(payment) : ""}</DialogDescription>
          </DialogHeader>
          <ReceiptField
            tiles={tiles}
            hint={photos.length > 0 ? OPEN_HINT : RECEIPT_HINT}
            error={error}
            locked={uploading.length > 0}
            onAdd={handleAdd}
            onOpen={(_, index) => setViewing(index)}
            onRemove={(tile) => setRemoving({ id: tile.id, src: tile.src })}
          />
          <DialogFooter>
            <Button type="button" onClick={() => close(false)}>
              Listo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ReceiptViewer
        photos={photos}
        index={viewing}
        description={description}
        onIndexChange={setViewing}
        onRemove={setRemoving}
      />
      <RemoveReceiptDialog
        purchase={purchase}
        payment={payment}
        photo={removing}
        onDone={(removed) => {
          setRemoving(null)
          if (removed) setViewing((current) => (current === null || photos.length <= 1 ? null : Math.max(0, Math.min(current, photos.length - 2))))
        }}
      />
    </>
  )
}

function RemoveReceiptDialog({
  purchase,
  payment,
  photo,
  onDone,
}: {
  purchase: PurchaseDetail
  payment: SupplierPaymentView | null
  photo: ViewerPhoto | null
  onDone: (removed: boolean) => void
}) {
  const remove = useRemovePaymentReceipt(purchase.id)
  const [error, setError] = useState<string | null>(null)

  const handleRemove = async () => {
    if (!payment || !photo || remove.isPending) return
    setError(null)
    try {
      await remove.mutateAsync({ paymentId: payment.id, receiptId: photo.id })
      toast.success("Foto quitada del pago.")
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
          <DialogDescription>
            Deja de verse en este pago. El pago no cambia. Si el pago está repartido entre varias compras, deja de verse en
            todas. Queda en la Bitácora.
          </DialogDescription>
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
