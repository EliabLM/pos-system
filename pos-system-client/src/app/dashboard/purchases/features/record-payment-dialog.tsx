"use client"

import { useEffect, useRef, useState } from "react"
import { NumericFormat, type NumberFormatValues } from "react-number-format"
import { toast } from "sonner"
import { IconAlertTriangle, IconInfoCircle, IconRefresh } from "@tabler/icons-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useActivePaymentMethods } from "@/hooks/usePaymentMethods"
import { useAddPaymentReceipt, usePaymentReceiptsEnabled } from "@/hooks/usePaymentReceipts"
import { useRecordPurchasePayment, type PurchaseDetail } from "@/hooks/usePurchases"
import { purchaseName } from "./opening-balance"
import { moneyInputProps, moneyInputValue } from "@/lib/money-input"
import { businessDayKey } from "@/lib/time"
import { RECEIPT_HINT, failedUploadText, guardOpenChange, receiptFileProblem } from "./payment-receipts"
import { formatPurchaseMoney, paymentErrors, payableNow } from "./purchase-payments"
import ReceiptField, { type ReceiptTileState } from "./receipt-field"

interface PendingPhoto {
  id: string
  file: File
  src: string
  key: string | null
  state: ReceiptTileState | "done"
}

interface SavedPayment {
  id: string
  amount: number
  done: string
}

interface RecordPaymentDialogProps {
  purchase: PurchaseDetail
  open: boolean
  onOpenChange: (open: boolean) => void
}

export default function RecordPaymentDialog({ purchase, open, onOpenChange }: RecordPaymentDialogProps) {
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={open} onOpenChange={guardOpenChange(busy, onOpenChange)}>
      {open && <RecordPaymentForm purchase={purchase} onOpenChange={onOpenChange} onBusyChange={setBusy} />}
    </Dialog>
  )
}

const Required = () => (
  <span className="text-destructive" aria-hidden>
    *
  </span>
)

function RecordPaymentForm({
  purchase,
  onOpenChange,
  onBusyChange,
}: Omit<RecordPaymentDialogProps, "open"> & { onBusyChange: (busy: boolean) => void }) {
  const today = businessDayKey(new Date())
  const advance = purchase.status === "PENDING"
  const payable = payableNow(purchase) ?? 0
  const methods = useActivePaymentMethods()
  const record = useRecordPurchasePayment(purchase.id)
  const receiptsEnabled = usePaymentReceiptsEnabled()
  const addReceipt = useAddPaymentReceipt(purchase.id)
  const [photos, setPhotos] = useState<PendingPhoto[]>([])
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [saved, setSaved] = useState<SavedPayment | null>(null)
  const [uploading, setUploading] = useState(false)
  const [recovering, setRecovering] = useState(false)
  const shownPhotos = useRef<PendingPhoto[]>([])
  shownPhotos.current = photos

  useEffect(() => () => shownPhotos.current.forEach((photo) => URL.revokeObjectURL(photo.src)), [])

  const working = record.isPending || uploading
  useEffect(() => {
    onBusyChange(working)
    return () => onBusyChange(false)
  }, [working, onBusyChange])

  const [amount, setAmount] = useState<number>(NaN)
  const [paymentDate, setPaymentDate] = useState(today)
  const [paymentMethodId, setPaymentMethodId] = useState("")
  const [notes, setNotes] = useState("")
  const [submitted, setSubmitted] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  const selectableMethods = (methods.data ?? []).filter((method) => method.type !== "CREDIT")
  const errors = paymentErrors({ amount, paymentDate, paymentMethodId }, payable, today)
  const valid = Object.values(errors).every((error) => error === null)
  const shown = (field: keyof typeof errors) => (submitted ? errors[field] : null)

  const setPhotoState = (id: string, state: PendingPhoto["state"]) =>
    setPhotos((current) => current.map((photo) => (photo.id === id ? { ...photo, state } : photo)))

  const rememberKey = (id: string, key: string) => {
    setPhotos((current) => current.map((photo) => (photo.id === id ? { ...photo, key } : photo)))
  }

  const handleAddPhotos = (files: File[]) => {
    setPhotoError(null)
    const accepted: PendingPhoto[] = []
    for (const file of files) {
      const problem = receiptFileProblem(file)
      if (problem) setPhotoError(problem)
      else accepted.push({ id: crypto.randomUUID(), file, src: URL.createObjectURL(file), key: null, state: "ready" })
    }
    setPhotos((current) => [...current, ...accepted])
  }

  const handleRemovePhoto = (id: string) => {
    setPhotos((current) => {
      const removed = current.find((photo) => photo.id === id)
      if (removed) URL.revokeObjectURL(removed.src)
      return current.filter((photo) => photo.id !== id)
    })
  }

  const uploadPhotos = async (payment: SavedPayment): Promise<boolean> => {
    setUploading(true)
    let failed = 0
    for (const photo of photos.filter((item) => item.state !== "done")) {
      setPhotoState(photo.id, "uploading")
      try {
        await addReceipt.mutateAsync({
          paymentId: payment.id,
          file: photo.file,
          key: photo.key,
          remember: (key) => rememberKey(photo.id, key),
        })
        setPhotoState(photo.id, "done")
      } catch {
        failed += 1
        setPhotoState(photo.id, "failed")
      }
    }
    setUploading(false)
    if (failed > 0) {
      setRecovering(true)
      return false
    }
    toast.success(payment.done)
    onOpenChange(false)
    return true
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitted(true)
    if (!valid || record.isPending || uploading) return
    setServerError(null)
    try {
      const { payment, purchase: updated } = await record.mutateAsync({
        amount,
        paymentDate,
        paymentMethodId,
        notes: notes.trim() || null,
      })
      const done = advance
        ? `Anticipo registrado. Faltará al recibirla: ${formatPurchaseMoney(payableNow(updated) ?? 0)}.`
        : `Pago registrado. Saldo: ${formatPurchaseMoney(updated.balance)}.`
      const result: SavedPayment = { id: payment.id, amount: payment.amount, done }
      if (photos.length === 0) {
        toast.success(done)
        onOpenChange(false)
        return
      }
      setSaved(result)
      await uploadPhotos(result)
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "No se pudo registrar el pago")
    }
  }

  const failed = photos.filter((photo) => photo.state === "failed").length
  const tiles = photos.map((photo) => ({
    id: photo.id,
    src: photo.src,
    state: photo.state === "done" ? ("ready" as const) : photo.state,
  }))

  if (saved && recovering) {
    return (
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{advance ? "Anticipo registrado" : "Pago registrado"}</DialogTitle>
          <DialogDescription>
            {purchaseName(purchase).reference} · {purchase.supplier.name} · {formatPurchaseMoney(saved.amount)}
          </DialogDescription>
        </DialogHeader>
        <Alert variant="destructive" role="alert">
          <IconAlertTriangle className="h-4 w-4" />
          <AlertDescription>
            <p>
              <strong>{failedUploadText(failed)}</strong> Revisa tu conexión y reintenta solo la foto; el pago no se repite.
            </p>
          </AlertDescription>
        </Alert>
        <ReceiptField tiles={tiles} hint={RECEIPT_HINT} locked />
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" disabled={uploading} onClick={() => onOpenChange(false)}>
            Cerrar sin la foto
          </Button>
          <Button type="button" disabled={uploading} onClick={() => void uploadPhotos(saved)}>
            <IconRefresh className="h-4 w-4" />
            {uploading ? "Reintentando..." : "Reintentar la foto"}
          </Button>
        </DialogFooter>
      </DialogContent>
    )
  }

  const busy = working

  return (
    <DialogContent className="sm:max-w-lg">
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <DialogHeader>
          <DialogTitle>{advance ? "Registrar anticipo" : "Registrar pago"}</DialogTitle>
          <DialogDescription>
            {purchaseName(purchase).reference} · {purchase.supplier.name}
          </DialogDescription>
        </DialogHeader>

        {serverError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="payment-amount">
              Monto <Required />
            </Label>
            <NumericFormat
              id="payment-amount"
              value={moneyInputValue(amount)}
              onValueChange={(values: NumberFormatValues) => setAmount(values.floatValue ?? NaN)}
              customInput={Input}
              prefix="$ "
              {...moneyInputProps}
              decimalScale={2}
              placeholder="$ 0"
              aria-invalid={!!shown("amount")}
            />
            {shown("amount") ? (
              <p className="text-sm text-destructive">{shown("amount")}</p>
            ) : (
              <p className="text-sm text-muted-foreground">
                {advance ? "Falta por pagar" : "Saldo por pagar"}: {formatPurchaseMoney(payable)}
              </p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="payment-date">
              Fecha <Required />
            </Label>
            <Input
              id="payment-date"
              type="date"
              value={paymentDate}
              max={today}
              onChange={(event) => setPaymentDate(event.target.value)}
              aria-invalid={!!shown("paymentDate")}
            />
            {shown("paymentDate") ? (
              <p className="text-sm text-destructive">{shown("paymentDate")}</p>
            ) : (
              <p className="text-sm text-muted-foreground">Puede ser pasada, nunca futura.</p>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="payment-method">
            Medio de pago <Required />
          </Label>
          <Select value={paymentMethodId} onValueChange={setPaymentMethodId}>
            <SelectTrigger id="payment-method" className="w-full" aria-invalid={!!shown("paymentMethodId")}>
              <SelectValue placeholder="Escoge el medio de pago" />
            </SelectTrigger>
            <SelectContent>
              {selectableMethods.map((method) => (
                <SelectItem key={method.id} value={method.id}>
                  {method.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {shown("paymentMethodId") ? (
            <p className="text-sm text-destructive">{shown("paymentMethodId")}</p>
          ) : (
            <p className="text-sm text-muted-foreground">Solo los activos. Los de tipo crédito no aparecen.</p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="payment-notes">Nota (opcional)</Label>
          <Input id="payment-notes" value={notes} maxLength={500} onChange={(event) => setNotes(event.target.value)} />
        </div>

        {receiptsEnabled && (
          <ReceiptField
            tiles={busy ? tiles.map((tile) => ({ ...tile, state: tile.state === "ready" ? "uploading" : tile.state })) : tiles}
            hint={RECEIPT_HINT}
            error={photoError}
            locked={busy}
            onAdd={handleAddPhotos}
            onRemove={(tile) => handleRemovePhoto(tile.id)}
          />
        )}

        <div className="flex gap-2 rounded-md bg-muted p-3 text-sm">
          <IconInfoCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            Este pago no toca la caja ni el turno. Si el efectivo salió del cajón, anota también un{" "}
            <strong>Retiro</strong> en el turno; el reporte no lo cuenta dos veces.
          </p>
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? "Guardando..." : advance ? "Guardar anticipo" : "Guardar pago"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
