"use client"

import { useState } from "react"
import { NumericFormat, type NumberFormatValues } from "react-number-format"
import { toast } from "sonner"
import { IconInfoCircle, IconTrash } from "@tabler/icons-react"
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
import {
  useDeletePurchaseDiscount,
  useRecordPurchaseDiscount,
  useUpdatePurchaseDiscount,
  type PurchaseDetail,
  type SupplierDiscountView,
} from "@/hooks/usePurchases"
import { moneyInputProps, moneyInputValue } from "@/lib/money-input"
import { purchaseName } from "./opening-balance"
import { day } from "./purchase-days"
import { balanceAfterDiscountDelete, changedDiscount, discountEditLimit, discountErrors } from "./purchase-discounts"
import { formatPurchaseMoney } from "./purchase-payments"

const Required = () => (
  <span className="text-destructive" aria-hidden>
    *
  </span>
)

const whatOf = (purchase: PurchaseDetail) => (purchase.kind === "OPENING_BALANCE" ? "este saldo inicial" : "esta compra")

interface RecordDiscountDialogProps {
  purchase: PurchaseDetail
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function RecordDiscountDialog({ purchase, open, onOpenChange }: RecordDiscountDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && <RecordDiscountForm purchase={purchase} onOpenChange={onOpenChange} />}
    </Dialog>
  )
}

function RecordDiscountForm({ purchase, onOpenChange }: Omit<RecordDiscountDialogProps, "open">) {
  const record = useRecordPurchaseDiscount(purchase.id)
  const [amount, setAmount] = useState<number>(NaN)
  const [reason, setReason] = useState("")
  const [submitted, setSubmitted] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  const errors = discountErrors({ amount, reason }, purchase.balance)
  const valid = Object.values(errors).every((error) => error === null)
  const shown = (field: keyof typeof errors) => (submitted ? errors[field] : null)

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitted(true)
    if (!valid || record.isPending) return
    setServerError(null)
    try {
      const { purchase: updated } = await record.mutateAsync({ amount, reason: reason.trim() })
      toast.success(`Rebaja registrada. Saldo: ${formatPurchaseMoney(updated.balance)}.`)
      onOpenChange(false)
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "No se pudo registrar la rebaja")
    }
  }

  return (
    <DialogContent className="sm:max-w-lg">
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <DialogHeader>
          <DialogTitle>Registrar rebaja</DialogTitle>
          <DialogDescription>Cuando el proveedor te descuenta algo de {whatOf(purchase)}.</DialogDescription>
        </DialogHeader>

        {serverError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-2">
          <Label htmlFor="discount-amount">
            Monto <Required />
          </Label>
          <NumericFormat
            id="discount-amount"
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
            <p className="text-sm text-muted-foreground">No puede pasar del saldo: {formatPurchaseMoney(purchase.balance)}</p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="discount-reason">
            Motivo <Required />
          </Label>
          <Input
            id="discount-reason"
            value={reason}
            maxLength={500}
            placeholder="Por ejemplo, 2 pares dañados"
            onChange={(event) => setReason(event.target.value)}
            aria-invalid={!!shown("reason")}
          />
          {shown("reason") && <p className="text-sm text-destructive">{shown("reason")}</p>}
        </div>

        <div className="flex gap-2 rounded-md bg-muted p-3 text-sm">
          <IconInfoCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            Baja el saldo, pero no es un pago. No cambia el stock, el costo promedio ni los reportes: lo que devuelvas
            sácalo con una <strong>Salida</strong>. Si hay plan, cambian las últimas cuotas.
          </p>
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" disabled={record.isPending}>
            {record.isPending ? "Guardando..." : "Guardar rebaja"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}

interface EditDiscountDialogProps {
  purchase: PurchaseDetail
  discount: SupplierDiscountView | null
  onOpenChange: (open: boolean) => void
  onDelete: (discount: SupplierDiscountView) => void
}

export function EditDiscountDialog({ purchase, discount, onOpenChange, onDelete }: EditDiscountDialogProps) {
  return (
    <Dialog open={!!discount} onOpenChange={onOpenChange}>
      {discount && (
        <EditDiscountForm key={discount.id} purchase={purchase} discount={discount} onOpenChange={onOpenChange} onDelete={onDelete} />
      )}
    </Dialog>
  )
}

function EditDiscountForm({
  purchase,
  discount,
  onOpenChange,
  onDelete,
}: Omit<EditDiscountDialogProps, "discount"> & { discount: SupplierDiscountView }) {
  const limit = discountEditLimit(purchase, discount.amount)
  const update = useUpdatePurchaseDiscount(purchase.id)
  const [amount, setAmount] = useState<number>(discount.amount)
  const [reason, setReason] = useState(discount.reason)
  const [submitted, setSubmitted] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  const errors = discountErrors({ amount, reason }, limit)
  const valid = Object.values(errors).every((error) => error === null)
  const shown = (field: keyof typeof errors) => (submitted ? errors[field] : null)

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitted(true)
    if (!valid || update.isPending) return
    setServerError(null)
    const changes = changedDiscount(discount, { amount, reason })
    if (Object.keys(changes).length === 0) {
      onOpenChange(false)
      return
    }
    try {
      const { purchase: updated } = await update.mutateAsync({ discountId: discount.id, changes })
      toast.success(`Rebaja corregida. Saldo: ${formatPurchaseMoney(updated.balance)}.`)
      onOpenChange(false)
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "No se pudo corregir la rebaja")
    }
  }

  return (
    <DialogContent className="sm:max-w-lg">
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <DialogHeader>
          <DialogTitle>Editar rebaja</DialogTitle>
          <DialogDescription>El cambio queda en la Bitácora y las cuotas se recalculan.</DialogDescription>
        </DialogHeader>

        {serverError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-2">
          <Label htmlFor="edit-discount-amount">
            Monto <Required />
          </Label>
          <NumericFormat
            id="edit-discount-amount"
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
          <Label htmlFor="edit-discount-reason">
            Motivo <Required />
          </Label>
          <Input
            id="edit-discount-reason"
            value={reason}
            maxLength={500}
            onChange={(event) => setReason(event.target.value)}
            aria-invalid={!!shown("reason")}
          />
          {shown("reason") && <p className="text-sm text-destructive">{shown("reason")}</p>}
        </div>

        <DialogFooter className="gap-2 sm:items-center sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            className="justify-start text-destructive hover:bg-destructive/10 hover:text-destructive sm:mr-auto"
            onClick={() => onDelete(discount)}
          >
            <IconTrash className="h-4 w-4" />
            Borrar rebaja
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

interface DeleteDiscountDialogProps {
  purchase: PurchaseDetail
  discount: SupplierDiscountView | null
  onOpenChange: (open: boolean) => void
}

export function DeleteDiscountDialog({ purchase, discount, onOpenChange }: DeleteDiscountDialogProps) {
  const remove = useDeletePurchaseDiscount(purchase.id)
  const [serverError, setServerError] = useState<string | null>(null)

  const handleOpenChange = (open: boolean) => {
    if (!open) setServerError(null)
    onOpenChange(open)
  }

  const handleDelete = async () => {
    if (!discount || remove.isPending) return
    setServerError(null)
    try {
      const updated = await remove.mutateAsync(discount.id)
      toast.success(`Rebaja borrada. Saldo: ${formatPurchaseMoney(updated.balance)}.`)
      handleOpenChange(false)
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "No se pudo borrar la rebaja")
    }
  }

  return (
    <Dialog open={!!discount} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>¿Borrar esta rebaja?</DialogTitle>
        </DialogHeader>
        {discount && (
          <>
            <div className="flex items-center justify-between gap-4 rounded-md bg-muted px-3 py-3 text-sm">
              <span className="min-w-0 break-words">
                {day(discount.discountDate)} · {discount.reason}
              </span>
              <strong className="shrink-0 tabular-nums">{formatPurchaseMoney(discount.amount)}</strong>
            </div>
            <p className="text-sm text-muted-foreground">
              {purchaseName(purchase).balanceOf} vuelve a {formatPurchaseMoney(balanceAfterDiscountDelete(purchase, discount.amount))}
              . El borrado queda en la Bitácora.
            </p>
          </>
        )}
        {serverError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        )}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
            No
          </Button>
          <Button type="button" variant="destructive" disabled={remove.isPending} onClick={handleDelete}>
            {remove.isPending ? "Borrando..." : "Borrar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
