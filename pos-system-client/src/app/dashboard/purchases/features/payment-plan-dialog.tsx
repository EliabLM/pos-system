"use client"

import { useState } from "react"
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
import { useRemovePaymentPlan, useSetPaymentPlan, type PurchaseDetail } from "@/hooks/usePurchases"
import { purchaseName } from "./opening-balance"
import { cn } from "@/lib/utils"
import { planErrors, planPreview, type PaymentPlanFrequency } from "./payment-plan"
import PlanFields from "./plan-fields"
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
      toast.success(`Plan de pagos quitado. ${purchaseName(purchase).subject} sigue sumando a lo que debes, sin vencer.`)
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
            {purchaseName(purchase).reference} · cubre el saldo de hoy: {formatPurchaseMoney(purchase.balance)}
          </DialogDescription>
        </DialogHeader>

        {serverError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        )}

        <PlanFields
          frequency={frequency}
          onFrequencyChange={setFrequency}
          installmentAmount={installmentAmount}
          onInstallmentAmountChange={setInstallmentAmount}
          firstDate={firstDate}
          onFirstDateChange={setFirstDate}
          errors={{ installmentAmount: shown("installmentAmount"), firstDate: shown("firstDate") }}
          preview={preview}
          balance={purchase.balance}
        />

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
