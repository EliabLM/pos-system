"use client"

import { useState } from "react"
import { toast } from "sonner"
import { IconInfoCircle } from "@tabler/icons-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useRemoveLoanPlan, useSetLoanPlan, type LoanView } from "@/hooks/useLoans"
import { emptyPlanDraft, liveFinalDateError, NO_PLAN_ERRORS, planDraftErrors, planDraftOf, planRequest, type PlanDraft } from "./loan-plan-draft"
import LoanPlanFields from "./loan-plan-fields"

interface LoanPlanDialogProps {
  loan: LoanView
  open: boolean
  onOpenChange: (open: boolean) => void
}

export default function LoanPlanDialog({ loan, open, onOpenChange }: LoanPlanDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && <PlanForm loan={loan} onOpenChange={onOpenChange} />}
    </Dialog>
  )
}

function PlanForm({ loan, onOpenChange }: { loan: LoanView; onOpenChange: (open: boolean) => void }) {
  const setPlan = useSetLoanPlan(loan.id)
  const removePlan = useRemoveLoanPlan(loan.id)
  const pending = setPlan.isPending || removePlan.isPending
  const editing = loan.plan !== null
  const [draft, setDraft] = useState<PlanDraft>(() =>
    loan.plan ? planDraftOf(loan.plan) : { ...emptyPlanDraft(loan.loanDate), enabled: true },
  )
  const [submitted, setSubmitted] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  const errors = planDraftErrors(draft, loan.planCapital, loan.loanDate)
  const valid = Object.values(errors).every((error) => error === null)
  const shown = submitted ? errors : NO_PLAN_ERRORS
  const live = errors.installments?.startsWith("Con estas cuotas") ? { ...shown, installments: errors.installments } : shown
  const visible = { ...live, finalDate: live.finalDate ?? liveFinalDateError(draft, errors) }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitted(true)
    const request = planRequest(draft)
    if (!valid || pending || !request) return
    setServerError(null)
    try {
      await setPlan.mutateAsync(request)
      toast.success(editing ? "Plan corregido. Tus pagos siguen ahí." : "Plan de cuotas guardado")
      onOpenChange(false)
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "No se pudo guardar el plan")
    }
  }

  const handleRemove = async () => {
    if (pending) return
    setServerError(null)
    try {
      await removePlan.mutateAsync()
      toast.success("Plan quitado. Tus pagos siguen ahí y el préstamo nunca sale vencido.")
      onOpenChange(false)
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "No se pudo quitar el plan")
    }
  }

  return (
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
      <form onSubmit={handleSubmit} noValidate className="min-w-0 space-y-4">
        <DialogHeader>
          <DialogTitle>{editing ? "Corregir plan" : "Definir plan de cuotas"}</DialogTitle>
          <DialogDescription>
            {editing
              ? `${loan.lender} · corrige lo que anotaste mal. Los pagos se conservan.`
              : `${loan.lender} · los pagos que ya hiciste cubren las primeras cuotas.`}
          </DialogDescription>
        </DialogHeader>

        {serverError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        )}

        <LoanPlanFields
          draft={draft}
          onChange={setDraft}
          principal={loan.planCapital}
          loanDate={loan.loanDate}
          errors={visible}
          withChoice={false}
        />

        <div className="flex gap-2 rounded-md bg-muted p-3 text-sm">
          <IconInfoCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>El cambio queda en la Bitácora con el plan anterior y el nuevo.</p>
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          {editing ? (
            <Button
              type="button"
              variant="ghost"
              className="text-destructive hover:text-destructive"
              disabled={pending}
              onClick={handleRemove}
              data-testid="loan-plan-remove"
            >
              Quitar plan
            </Button>
          ) : (
            <span />
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button type="button" variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={pending} data-testid="loan-plan-submit">
              {pending ? "Guardando..." : "Guardar plan"}
            </Button>
          </div>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
