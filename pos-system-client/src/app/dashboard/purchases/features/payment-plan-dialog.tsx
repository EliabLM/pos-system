"use client"

import { useState } from "react"
import { NumericFormat, type NumberFormatValues } from "react-number-format"
import { toast } from "sonner"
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
import { useRemovePaymentPlan, useSetPaymentPlan, type PurchaseDetail } from "@/hooks/usePurchases"
import { moneyInputProps, moneyInputValue } from "@/lib/money-input"
import { cn } from "@/lib/utils"
import { FREQUENCIES, planErrors, planPreview, type PaymentPlanFrequency } from "./payment-plan"
import { day } from "./purchase-days"
import { formatPurchaseMoney } from "./purchase-payments"

interface PaymentPlanDialogProps {
  purchase: PurchaseDetail
  open: boolean
  onOpenChange: (open: boolean) => void
}

export default function PaymentPlanDialog({ purchase, open, onOpenChange }: PaymentPlanDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && <PaymentPlanForm purchase={purchase} onOpenChange={onOpenChange} />}
    </Dialog>
  )
}

const Required = () => (
  <span className="text-destructive" aria-hidden>
    *
  </span>
)

function PaymentPlanForm({ purchase, onOpenChange }: Omit<PaymentPlanDialogProps, "open">) {
  const save = useSetPaymentPlan(purchase.id)
  const remove = useRemovePaymentPlan(purchase.id)
  const [frequency, setFrequency] = useState<PaymentPlanFrequency>(purchase.plan?.frequency ?? "WEEKLY")
  const [installmentAmount, setInstallmentAmount] = useState<number>(purchase.plan?.installmentAmount ?? NaN)
  const [firstDate, setFirstDate] = useState(purchase.plan?.firstDate ?? "")
  const [submitted, setSubmitted] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  const once = frequency === "ONCE"
  const draft = { frequency, installmentAmount: once ? null : installmentAmount, firstDate }
  const errors = planErrors(draft, purchase.balance)
  const valid = Object.values(errors).every((error) => error === null)
  const shown = (field: keyof typeof errors) => (submitted ? errors[field] : null)
  const preview = planPreview(draft, purchase.balance)
  const busy = save.isPending || remove.isPending

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitted(true)
    if (!valid || busy) return
    setServerError(null)
    try {
      await save.mutateAsync({ frequency, firstDate, ...(once ? {} : { installmentAmount }) })
      toast.success(purchase.plan ? "Plan de pagos cambiado." : "Plan de pagos guardado.")
      onOpenChange(false)
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "No se pudo guardar el plan")
    }
  }

  const handleRemove = async () => {
    if (busy) return
    setServerError(null)
    try {
      await remove.mutateAsync()
      toast.success("Plan de pagos quitado. La compra sigue sumando a lo que debes, sin vencer.")
      onOpenChange(false)
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "No se pudo quitar el plan")
    }
  }

  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
      <form onSubmit={handleSubmit} className="min-w-0 space-y-4" noValidate>
        <DialogHeader>
          <DialogTitle>Plan de pagos</DialogTitle>
          <DialogDescription>
            {purchase.purchaseNumber} · cubre el saldo de hoy: {formatPurchaseMoney(purchase.balance)}
          </DialogDescription>
        </DialogHeader>

        {serverError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-2">
          <Label id="plan-frequency">Frecuencia</Label>
          <div role="radiogroup" aria-labelledby="plan-frequency" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {FREQUENCIES.map((option) => (
              <Button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={frequency === option.value}
                variant={frequency === option.value ? "default" : "outline"}
                onClick={() => setFrequency(option.value)}
              >
                {option.label}
              </Button>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">
            {once
              ? "Todo el saldo en una fecha."
              : "Quincenal son 15 días. Mensual conserva el día; si el mes no lo tiene, usa el último."}
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {!once && (
            <div className="space-y-2">
              <Label htmlFor="plan-installment">
                Valor de la cuota <Required />
              </Label>
              <NumericFormat
                id="plan-installment"
                value={moneyInputValue(installmentAmount)}
                onValueChange={(values: NumberFormatValues) => setInstallmentAmount(values.floatValue ?? NaN)}
                customInput={Input}
                prefix="$ "
                {...moneyInputProps}
                decimalScale={2}
                placeholder="$ 0"
                aria-invalid={!!shown("installmentAmount")}
              />
              {shown("installmentAmount") && <p className="text-sm text-destructive">{shown("installmentAmount")}</p>}
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="plan-first-date">
              {once ? "Fecha de pago" : "Primera fecha"} <Required />
            </Label>
            <Input
              id="plan-first-date"
              type="date"
              value={firstDate}
              onChange={(event) => setFirstDate(event.target.value)}
              aria-invalid={!!shown("firstDate")}
            />
            {shown("firstDate") ? (
              <p className="text-sm text-destructive">{shown("firstDate")}</p>
            ) : (
              !once && <p className="text-sm text-muted-foreground">Puede ser pasada, si el acuerdo ya empezó.</p>
            )}
          </div>
        </div>

        {preview.length > 0 && (
          <div className="rounded-lg border bg-muted/40 p-3 text-sm" data-testid="plan-preview">
            <p className="font-semibold">
              {preview.length} {preview.length === 1 ? "cuota" : "cuotas"} · cubren {formatPurchaseMoney(purchase.balance)}
            </p>
            <p className="text-muted-foreground">La última es lo que reste. Los pagos cubren las cuotas en orden.</p>
            <div className="mt-2 max-h-56 overflow-y-auto">
              {preview.map((installment, index) => (
                <div key={index} className="flex justify-between gap-4 border-b px-3 py-2.5 last:border-b-0">
                  <span>{day(installment.dueDate)}</span>
                  <span className="tabular-nums">{formatPurchaseMoney(installment.amount)}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <DialogFooter className={cn("gap-2", purchase.plan && "sm:justify-between")}>
          {purchase.plan && (
            <Button
              type="button"
              variant="ghost"
              className="text-destructive hover:text-destructive"
              disabled={busy}
              onClick={handleRemove}
            >
              Quitar plan
            </Button>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={busy}>
              {save.isPending ? "Guardando..." : "Guardar plan"}
            </Button>
          </div>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
