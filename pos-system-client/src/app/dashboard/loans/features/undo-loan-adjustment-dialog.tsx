"use client"

import { useState } from "react"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import {
  useDeleteLoanDiscount,
  useDeleteLoanPayment,
  type LoanDiscountView,
  type LoanPaymentView,
  type LoanView,
} from "@/hooks/useLoans"
import { undoPlanDraft } from "./loan-adjustments"
import { formatLoanMoney, shortDay } from "./loan-format"
import { emptyPlanDraft, NO_PLAN_ERRORS, planDraftErrors, planRequest, type PlanDraft } from "./loan-plan-draft"
import LoanPlanFields from "./loan-plan-fields"

export type UndoTarget = { kind: "prepayment"; payment: LoanPaymentView } | { kind: "discount"; discount: LoanDiscountView }

interface UndoLoanAdjustmentDialogProps {
  loan: LoanView
  target: UndoTarget | null
  onOpenChange: (open: boolean) => void
}

export default function UndoLoanAdjustmentDialog({ loan, target, onOpenChange }: UndoLoanAdjustmentDialogProps) {
  const key = target ? (target.kind === "prepayment" ? target.payment.id : target.discount.id) : "none"
  return (
    <Dialog open={target !== null} onOpenChange={onOpenChange}>
      {target && <UndoForm key={key} loan={loan} target={target} onOpenChange={onOpenChange} />}
    </Dialog>
  )
}

function UndoForm({ loan, target, onOpenChange }: { loan: LoanView; target: UndoTarget; onOpenChange: (open: boolean) => void }) {
  const removePayment = useDeleteLoanPayment(loan.id)
  const removeDiscount = useDeleteLoanDiscount(loan.id)
  const pending = removePayment.isPending || removeDiscount.isPending
  const prepayment = target.kind === "prepayment"
  const event = prepayment ? target.payment : target.discount
  const amount = event.amount
  const day = shortDay(prepayment ? target.payment.paymentDate : target.discount.discountDate, true)
  const capital = Math.round((loan.planCapital + amount) * 100) / 100
  const needsPlan = event.deleteNeedsPlan
  const [draft, setDraft] = useState<PlanDraft | null>(() => {
    if (!needsPlan) return null
    return loan.plan ? undoPlanDraft(loan.plan, capital) : { ...emptyPlanDraft(loan.loanDate), enabled: true }
  })
  const [submitted, setSubmitted] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  const errors = draft ? planDraftErrors(draft, capital, loan.loanDate) : NO_PLAN_ERRORS
  const valid = Object.values(errors).every((error) => error === null)
  const what = prepayment ? "abono" : "rebaja"

  const handleDelete = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitted(true)
    if (pending || !valid) return
    setServerError(null)
    const plan = draft ? planRequest(draft) : null
    try {
      const result = prepayment
        ? await removePayment.mutateAsync({ paymentId: target.payment.id, plan })
        : await removeDiscount.mutateAsync({ discountId: target.discount.id, plan })
      toast.success(
        `${prepayment ? "Abono" : "Rebaja"} de ${formatLoanMoney(amount)} borrad${prepayment ? "o" : "a"}. Debes ${formatLoanMoney(result.loan.outstanding)} de capital.`,
      )
      onOpenChange(false)
    } catch (error) {
      setServerError(error instanceof Error ? error.message : `No se pudo borrar la ${what}`)
    }
  }

  const description = needsPlan
    ? `El plan anterior ya no sirve: después de este ${what} hubo pagos u otros cambios. Escribe el plan que queda con ${formatLoanMoney(capital)} de capital; los pagos se conservan.`
    : event.deleteRemovesPlan
      ? `Sus ${formatLoanMoney(amount)} vuelven a deberse y se quita el plan que definiste después, porque antes no tenías plan.`
      : `Sus ${formatLoanMoney(amount)} vuelven a deberse. Si cambió el plan, vuelve el anterior.`

  return (
    <DialogContent className={needsPlan ? "max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl" : "sm:max-w-md"}>
      <form onSubmit={handleDelete} noValidate className="min-w-0 space-y-4">
        <DialogHeader>
          <DialogTitle>{prepayment ? "¿Borrar este abono?" : "¿Borrar esta rebaja?"}</DialogTitle>
          <DialogDescription>
            {`${prepayment ? "Abono" : "Rebaja"} de ${formatLoanMoney(amount)} del ${day}. ${description} El borrado queda en la Bitácora.`}
          </DialogDescription>
        </DialogHeader>
        {serverError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        )}
        {draft && (
          <LoanPlanFields
            draft={draft}
            onChange={setDraft}
            principal={capital}
            loanDate={loan.loanDate}
            errors={submitted ? errors : NO_PLAN_ERRORS}
            withChoice={false}
          />
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" variant="destructive" disabled={pending} data-testid="loan-undo-submit">
            {pending ? "Borrando..." : prepayment ? "Borrar abono" : "Borrar rebaja"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
