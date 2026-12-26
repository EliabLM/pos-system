"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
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
import { useDeleteLoan, type LoanView } from "@/hooks/useLoans"
import { formatLoanMoney, shortDay } from "./loan-format"

interface DeleteLoanDialogProps {
  loan: LoanView
  open: boolean
  onOpenChange: (open: boolean) => void
}

export default function DeleteLoanDialog({ loan, open, onOpenChange }: DeleteLoanDialogProps) {
  const router = useRouter()
  const remove = useDeleteLoan()
  const [serverError, setServerError] = useState<string | null>(null)

  const handleOpenChange = (next: boolean) => {
    if (!next) setServerError(null)
    onOpenChange(next)
  }

  const handleDelete = async () => {
    if (remove.isPending) return
    setServerError(null)
    try {
      await remove.mutateAsync(loan.id)
      toast.success("Préstamo borrado")
      router.push("/dashboard/loans")
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "No se pudo borrar el préstamo")
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>¿Borrar este préstamo?</DialogTitle>
          <DialogDescription>
            {`${loan.lender} por ${formatLoanMoney(loan.principal)} del ${shortDay(loan.loanDate, true)}. `}
            Dejará de verse y de sumar a lo que debes. El borrado queda en la Bitácora.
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
            {remove.isPending ? "Borrando..." : "Borrar préstamo"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
