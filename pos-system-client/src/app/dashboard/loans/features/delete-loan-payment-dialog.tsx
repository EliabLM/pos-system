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
import { useDeleteLoanPayment, type LoanPaymentView } from "@/hooks/useLoans"
import { formatLoanMoney, shortDay } from "./loan-format"
import { savedPaymentText } from "./loan-payments"

interface DeleteLoanPaymentDialogProps {
  loanId: string
  payment: LoanPaymentView | null
  onOpenChange: (open: boolean) => void
}

export default function DeleteLoanPaymentDialog({ loanId, payment, onOpenChange }: DeleteLoanPaymentDialogProps) {
  const remove = useDeleteLoanPayment(loanId)
  const [serverError, setServerError] = useState<string | null>(null)

  const handleOpenChange = (next: boolean) => {
    if (!next) setServerError(null)
    onOpenChange(next)
  }

  const handleDelete = async () => {
    if (!payment || remove.isPending) return
    setServerError(null)
    try {
      const { loan } = await remove.mutateAsync({ paymentId: payment.id })
      toast.success(savedPaymentText(payment.amount, loan, "borrado"))
      handleOpenChange(false)
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "No se pudo borrar el pago")
    }
  }

  return (
    <Dialog open={payment !== null} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>¿Borrar este pago?</DialogTitle>
          <DialogDescription>
            {payment &&
              `Pago de ${formatLoanMoney(payment.amount)} del ${shortDay(payment.paymentDate, true)}. Sus ${formatLoanMoney(payment.capital)} de capital vuelven a deberse. `}
            El borrado queda en la Bitácora.
          </DialogDescription>
        </DialogHeader>
        {serverError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="button" variant="destructive" disabled={remove.isPending} onClick={handleDelete}>
            {remove.isPending ? "Borrando..." : "Borrar pago"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
