"use client"

import { useState } from "react"
import { NumericFormat, type NumberFormatValues } from "react-number-format"
import { toast } from "sonner"
import { IconInfoCircle } from "@tabler/icons-react"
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
import { useRecordPurchasePayment, type PurchaseDetail } from "@/hooks/usePurchases"
import { purchaseName } from "./opening-balance"
import { moneyInputProps, moneyInputValue } from "@/lib/money-input"
import { businessDayKey } from "@/lib/time"
import { formatPurchaseMoney, paymentErrors, payableNow } from "./purchase-payments"

interface RecordPaymentDialogProps {
  purchase: PurchaseDetail
  open: boolean
  onOpenChange: (open: boolean) => void
}

export default function RecordPaymentDialog({ purchase, open, onOpenChange }: RecordPaymentDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && <RecordPaymentForm purchase={purchase} onOpenChange={onOpenChange} />}
    </Dialog>
  )
}

const Required = () => (
  <span className="text-destructive" aria-hidden>
    *
  </span>
)

function RecordPaymentForm({ purchase, onOpenChange }: Omit<RecordPaymentDialogProps, "open">) {
  const today = businessDayKey(new Date())
  const advance = purchase.status === "PENDING"
  const payable = payableNow(purchase) ?? 0
  const methods = useActivePaymentMethods()
  const record = useRecordPurchasePayment(purchase.id)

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

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitted(true)
    if (!valid || record.isPending) return
    setServerError(null)
    try {
      const { purchase: updated } = await record.mutateAsync({
        amount,
        paymentDate,
        paymentMethodId,
        notes: notes.trim() || null,
      })
      toast.success(
        advance
          ? `Anticipo registrado. Faltará al recibirla: ${formatPurchaseMoney(payableNow(updated) ?? 0)}.`
          : `Pago registrado. Saldo: ${formatPurchaseMoney(updated.balance)}.`,
      )
      onOpenChange(false)
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "No se pudo registrar el pago")
    }
  }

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

        <div className="flex gap-2 rounded-md bg-muted p-3 text-sm">
          <IconInfoCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            Este pago no toca la caja ni el turno. Si el efectivo salió del cajón, anota también un{" "}
            <strong>Retiro</strong> en el turno; el reporte no lo cuenta dos veces.
          </p>
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" disabled={record.isPending}>
            {record.isPending ? "Guardando..." : advance ? "Guardar anticipo" : "Guardar pago"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
