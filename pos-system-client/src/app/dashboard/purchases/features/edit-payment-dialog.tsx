"use client"

import { useState } from "react"
import { NumericFormat, type NumberFormatValues } from "react-number-format"
import { toast } from "sonner"
import { IconTrash } from "@tabler/icons-react"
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
import { useUpdatePurchasePayment, type PurchaseDetail, type SupplierPaymentView } from "@/hooks/usePurchases"
import { moneyInputProps, moneyInputValue } from "@/lib/money-input"
import { businessDayKey } from "@/lib/time"
import { changedPayment, editLimit, formatPurchaseMoney, paymentErrors, payableNow } from "./purchase-payments"

interface EditPaymentDialogProps {
  purchase: PurchaseDetail
  payment: SupplierPaymentView | null
  onOpenChange: (open: boolean) => void
  onDelete: (payment: SupplierPaymentView) => void
}

export default function EditPaymentDialog({ purchase, payment, onOpenChange, onDelete }: EditPaymentDialogProps) {
  return (
    <Dialog open={!!payment} onOpenChange={onOpenChange}>
      {payment && (
        <EditPaymentForm
          key={payment.id}
          purchase={purchase}
          payment={payment}
          onOpenChange={onOpenChange}
          onDelete={onDelete}
        />
      )}
    </Dialog>
  )
}

const Required = () => (
  <span className="text-destructive" aria-hidden>
    *
  </span>
)

function EditPaymentForm({
  purchase,
  payment,
  onOpenChange,
  onDelete,
}: Omit<EditPaymentDialogProps, "payment"> & { payment: SupplierPaymentView }) {
  const today = businessDayKey(new Date())
  const limit = editLimit(purchase, payment.amount)
  const methods = useActivePaymentMethods()
  const update = useUpdatePurchasePayment(purchase.id)

  const [amount, setAmount] = useState<number>(payment.amount)
  const [paymentDate, setPaymentDate] = useState(payment.paymentDate)
  const [paymentMethodId, setPaymentMethodId] = useState(payment.paymentMethod.id)
  const [notes, setNotes] = useState(payment.notes ?? "")
  const [submitted, setSubmitted] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  const selectableMethods = (methods.data ?? []).filter((method) => method.type !== "CREDIT")
  const loaded = !!methods.data
  const keptMethod = !loaded || !selectableMethods.some((method) => method.id === payment.paymentMethod.id)
  const errors = paymentErrors({ amount, paymentDate, paymentMethodId }, limit, today)
  if (paymentDate === payment.paymentDate) errors.paymentDate = null
  const valid = Object.values(errors).every((error) => error === null)
  const shown = (field: keyof typeof errors) => (submitted ? errors[field] : null)

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitted(true)
    if (!valid || update.isPending) return
    setServerError(null)
    const changes = changedPayment(payment, { amount, paymentDate, paymentMethodId, notes })
    if (Object.keys(changes).length === 0) {
      onOpenChange(false)
      return
    }
    try {
      const { purchase: updated } = await update.mutateAsync({ paymentId: payment.id, changes })
      toast.success(
        updated.status === "PENDING"
          ? `Anticipo corregido. Faltará al recibirla: ${formatPurchaseMoney(payableNow(updated) ?? 0)}.`
          : `Pago corregido. Saldo: ${formatPurchaseMoney(updated.balance)}.`,
      )
      onOpenChange(false)
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "No se pudo corregir el pago")
    }
  }

  return (
    <DialogContent className="sm:max-w-lg">
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <DialogHeader>
          <DialogTitle>Editar pago</DialogTitle>
          <DialogDescription>Se validan solo los campos que cambias. El cambio queda en la Bitácora.</DialogDescription>
        </DialogHeader>

        {serverError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="edit-payment-amount">
              Monto <Required />
            </Label>
            <NumericFormat
              id="edit-payment-amount"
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
              <p className="text-sm text-muted-foreground">Máximo: {formatPurchaseMoney(limit)}</p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit-payment-date">
              Fecha <Required />
            </Label>
            <Input
              id="edit-payment-date"
              type="date"
              value={paymentDate}
              max={today}
              onChange={(event) => setPaymentDate(event.target.value)}
              aria-invalid={!!shown("paymentDate")}
            />
            {shown("paymentDate") && <p className="text-sm text-destructive">{shown("paymentDate")}</p>}
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="edit-payment-method">
            Medio de pago <Required />
          </Label>
          <Select value={paymentMethodId} onValueChange={setPaymentMethodId}>
            <SelectTrigger id="edit-payment-method" className="w-full" aria-invalid={!!shown("paymentMethodId")}>
              <SelectValue placeholder="Escoge el medio de pago" />
            </SelectTrigger>
            <SelectContent>
              {keptMethod && (
                <SelectItem value={payment.paymentMethod.id}>
                  {payment.paymentMethod.name}
                  {loaded && " (inactivo)"}
                </SelectItem>
              )}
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
            <p className="text-sm text-muted-foreground">Si el medio ya no está activo, el pago lo conserva.</p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="edit-payment-notes">Nota (opcional)</Label>
          <Input id="edit-payment-notes" value={notes} maxLength={500} onChange={(event) => setNotes(event.target.value)} />
        </div>

        <DialogFooter className="gap-2 sm:items-center sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            className="justify-start text-destructive hover:bg-destructive/10 hover:text-destructive sm:mr-auto"
            onClick={() => onDelete(payment)}
          >
            <IconTrash className="h-4 w-4" />
            Borrar pago
          </Button>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={update.isPending}>
              {update.isPending ? "Guardando..." : "Guardar cambios"}
            </Button>
          </div>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
