"use client"

import { useEffect, useState } from "react"
import { NumericFormat, type NumberFormatValues } from "react-number-format"
import { toast } from "sonner"
import { IconAlertTriangle, IconInfoCircle, IconLoader2, IconRefresh } from "@tabler/icons-react"
import { ApiClientError } from "@pos/api-client"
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
import { usePaymentReceiptsEnabled } from "@/hooks/usePaymentReceipts"
import { useReceiptPhotos } from "@/hooks/useReceiptPhotos"
import { usePaymentAllocation, useRecordSplitPayment, type PaymentAllocationView } from "@/hooks/useAccountsPayable"
import { useActivePaymentMethods } from "@/hooks/usePaymentMethods"
import { apiErrorMessage } from "@/lib/api/errors"
import { moneyInputProps, moneyInputValue } from "@/lib/money-input"
import { businessDayKey } from "@/lib/time"
import { RECEIPT_HINT, failedUploadText, guardOpenChange } from "../../purchases/features/payment-receipts"
import { formatPurchaseMoney, paymentErrors } from "../../purchases/features/purchase-payments"
import ReceiptField from "../../purchases/features/receipt-field"
import { allocationNote, allocationTitle, balanceChanged, conflictAmount, splitSavedText } from "./split-payment"

interface SplitPaymentDialogProps {
  supplier: { id: string; name: string }
  balance: number
  open: boolean
  onOpenChange: (open: boolean) => void
  refreshBalance: () => Promise<number | undefined>
}

export default function SplitPaymentDialog(props: SplitPaymentDialogProps) {
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={props.open} onOpenChange={guardOpenChange(busy, props.onOpenChange)}>
      {props.open && <SplitPaymentForm {...props} onBusyChange={setBusy} />}
    </Dialog>
  )
}

const Required = () => (
  <span className="text-destructive" aria-hidden>
    *
  </span>
)

const useDebounced = <T,>(value: T, ms: number): T => {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return debounced
}

function Allocation({
  preview,
  loading,
  error,
}: {
  preview: PaymentAllocationView | undefined
  loading: boolean
  error: string | null
}) {
  return (
    <section className="rounded-lg border bg-muted/40 p-3 sm:p-4" aria-label="Así se reparte" data-testid="split-allocation">
      <div className="flex items-center gap-2">
        <h3 className="font-semibold">Así se reparte</h3>
        {loading && <IconLoader2 className="size-4 animate-spin text-muted-foreground" aria-hidden="true" />}
      </div>
      <p className="text-xs text-muted-foreground">
        Primero la cuota sin pagar más vieja; lo que no tiene plan va al final, por fecha. Queda un pago en cada una.
      </p>
      {error ? (
        <p className="pt-3 text-sm text-destructive">{error}</p>
      ) : !preview ? (
        <p className="pt-3 text-sm text-muted-foreground">Escribe el monto para ver cómo se reparte.</p>
      ) : (
        <div className="pt-2 text-sm">
          <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-3 border-b px-1 py-2 text-muted-foreground sm:gap-x-6 sm:px-3">
            <span>Compra o saldo inicial</span>
            <span className="text-right">Se paga</span>
            <span className="min-w-16 text-right">Queda</span>
          </div>
          {preview.lines.map((line) => (
            <div
              key={line.purchaseId}
              data-testid="split-line"
              className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 border-b px-1 py-2.5 last:border-b-0 sm:gap-x-6 sm:px-3"
            >
              <div className="min-w-0">
                <p className="break-words">{allocationTitle(line)}</p>
                <p className="break-words text-xs text-muted-foreground">{allocationNote(line)}</p>
              </div>
              <span className="text-right font-semibold tabular-nums">{formatPurchaseMoney(line.amount)}</span>
              <span className="min-w-16 text-right tabular-nums">{formatPurchaseMoney(line.remaining)}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

interface SavedSplit {
  text: string
  amount: number
  targets: { purchaseId: string; paymentId: string }[]
}

function SplitPaymentForm({
  supplier,
  balance: initialBalance,
  onOpenChange,
  refreshBalance,
  onBusyChange,
}: Omit<SplitPaymentDialogProps, "open"> & { onBusyChange: (busy: boolean) => void }) {
  const today = businessDayKey(new Date())
  const methods = useActivePaymentMethods()
  const record = useRecordSplitPayment(supplier.id)
  const receiptsEnabled = usePaymentReceiptsEnabled()
  const receipts = useReceiptPhotos()
  const [saved, setSaved] = useState<SavedSplit | null>(null)
  const working = record.isPending || receipts.uploading
  useEffect(() => {
    onBusyChange(working)
    return () => onBusyChange(false)
  }, [working, onBusyChange])

  const [balance, setBalance] = useState(initialBalance)
  const [amount, setAmount] = useState<number>(NaN)
  const [paymentDate, setPaymentDate] = useState(today)
  const [paymentMethodId, setPaymentMethodId] = useState("")
  const [notes, setNotes] = useState("")
  const [submitted, setSubmitted] = useState(false)
  const [changed, setChanged] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  const errors = paymentErrors({ amount, paymentDate, paymentMethodId }, balance, today)
  const valid = Object.values(errors).every((error) => error === null)
  const shown = (field: keyof typeof errors) => (submitted ? errors[field] : null)
  const ready = errors.amount === null && errors.paymentDate === null
  const debouncedAmount = useDebounced(ready ? amount : null, 300)
  const allocation = usePaymentAllocation(supplier.id, ready ? debouncedAmount : null, ready ? paymentDate : null)
  const preview =
    ready && allocation.data?.amount === amount && allocation.data.paymentDate === paymentDate ? allocation.data : undefined
  const previewError = ready && allocation.isError ? apiErrorMessage(allocation.error) : null

  const selectableMethods = (methods.data ?? []).filter((method) => method.type !== "CREDIT")
  const cash = selectableMethods.find((method) => method.id === paymentMethodId)?.type === "CASH"

  const uploadPhotos = async (result: SavedSplit): Promise<void> => {
    const failed = await receipts.send(result.targets)
    if (failed > 0) return
    toast.success(result.text)
    onOpenChange(false)
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitted(true)
    if (!valid || !preview || working) return
    setServerError(null)
    try {
      const result = await record.mutateAsync({
        amount,
        paymentDate,
        paymentMethodId,
        notes: notes.trim() || null,
        allocation: preview.lines.map((line) => ({ purchaseId: line.purchaseId, amount: line.amount })),
      })
      const text = splitSavedText(result)
      if (!receiptsEnabled || receipts.count === 0) {
        toast.success(text)
        onOpenChange(false)
        return
      }
      const done: SavedSplit = {
        text,
        amount: result.amount,
        targets: result.payments.map((payment) => ({ purchaseId: payment.purchaseId, paymentId: payment.id })),
      }
      setSaved(done)
      await uploadPhotos(done)
    } catch (error) {
      if (error instanceof ApiClientError && (error.status === 409 || error.status === 422)) {
        const overBalance = /^(El pago supera|No le debes)/.test(error.problem.detail ?? "")
        const fresh = error.status === 409 || overBalance ? await refreshBalance() : undefined
        if (error.status === 409 || balanceChanged(balance, fresh)) {
          if (fresh !== undefined) {
            setBalance(fresh)
            setAmount(conflictAmount(amount, fresh))
          }
          await allocation.refetch()
          setChanged(true)
          return
        }
      }
      setServerError(apiErrorMessage(error))
    }
  }

  if (saved && !receipts.uploading && receipts.failed > 0) {
    return (
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="break-words">Pago registrado</DialogTitle>
          <DialogDescription>
            {supplier.name} · {formatPurchaseMoney(saved.amount)}
          </DialogDescription>
        </DialogHeader>
        <Alert variant="destructive" role="alert">
          <IconAlertTriangle className="size-4" aria-hidden="true" />
          <AlertDescription>
            <p>
              <strong>{failedUploadText(receipts.failed)}</strong> Revisa tu conexión y reintenta solo la foto; el pago no se
              repite.
            </p>
          </AlertDescription>
        </Alert>
        <ReceiptField tiles={receipts.tiles} hint={RECEIPT_HINT} locked />
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cerrar sin la foto
          </Button>
          <Button type="button" onClick={() => void uploadPhotos(saved)}>
            <IconRefresh className="size-4" aria-hidden="true" />
            Reintentar la foto
          </Button>
        </DialogFooter>
      </DialogContent>
    )
  }

  return (
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
      <form onSubmit={handleSubmit} className="min-w-0 space-y-4" noValidate>
        <DialogHeader>
          <DialogTitle className="break-words">Registrar pago a {supplier.name}</DialogTitle>
          {!changed && <DialogDescription>POS reparte el pago entre lo que le debes.</DialogDescription>}
        </DialogHeader>

        {changed && (
          <Alert variant="destructive" role="alert" data-testid="split-changed" className="border-destructive">
            <IconAlertTriangle className="size-4" aria-hidden="true" />
            <AlertDescription>
              <p>
                <strong>El reparto cambió.</strong> Alguien registró otro pago mientras tanto. No se guardó nada: revisa
                cómo queda y confirma.
              </p>
            </AlertDescription>
          </Alert>
        )}
        {serverError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="min-w-0 space-y-2">
            <Label htmlFor="split-amount">
              Monto <Required />
            </Label>
            <NumericFormat
              id="split-amount"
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
              <p className="break-words text-xs text-muted-foreground" data-testid="split-balance">
                Saldo con {supplier.name}: {formatPurchaseMoney(balance)}
              </p>
            )}
          </div>
          <div className="min-w-0 space-y-2">
            <Label htmlFor="split-date">
              Fecha <Required />
            </Label>
            <Input
              id="split-date"
              type="date"
              value={paymentDate}
              max={today}
              onChange={(event) => setPaymentDate(event.target.value)}
              aria-invalid={!!shown("paymentDate")}
            />
            {shown("paymentDate") && <p className="text-sm text-destructive">{shown("paymentDate")}</p>}
          </div>
          <div className="min-w-0 space-y-2">
            <Label htmlFor="split-method">
              Medio de pago <Required />
            </Label>
            <Select value={paymentMethodId} onValueChange={setPaymentMethodId}>
              <SelectTrigger id="split-method" className="w-full" aria-invalid={!!shown("paymentMethodId")}>
                <SelectValue placeholder="Escoge el medio" />
              </SelectTrigger>
              <SelectContent>
                {selectableMethods.map((method) => (
                  <SelectItem key={method.id} value={method.id}>
                    {method.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {shown("paymentMethodId") && <p className="text-sm text-destructive">{shown("paymentMethodId")}</p>}
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="split-notes">Nota (opcional)</Label>
          <Input id="split-notes" value={notes} maxLength={500} onChange={(event) => setNotes(event.target.value)} />
        </div>

        <Allocation preview={preview} loading={allocation.isFetching} error={previewError} />

        {receiptsEnabled && (
          <ReceiptField
            tiles={working ? receipts.tiles.map((tile) => ({ ...tile, state: tile.state === "ready" ? "uploading" : tile.state })) : receipts.tiles}
            hint="Se adjunta una vez y se ve en el pago de cada compra del reparto."
            error={receipts.error}
            locked={working}
            onAdd={receipts.add}
            onRemove={(tile) => receipts.remove(tile.id)}
          />
        )}

        {cash && (
          <div className="flex gap-2 rounded-md bg-muted p-3 text-sm">
            <IconInfoCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>
              Este pago no toca la caja ni el turno. Si el efectivo salió del cajón, anota también un <strong>Retiro</strong>{" "}
              en el turno; el reporte no lo cuenta dos veces.
            </p>
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" disabled={working} onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" disabled={working || (submitted && valid && !preview)}>
            {working ? "Guardando..." : changed ? "Confirmar pago" : "Registrar pago"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
