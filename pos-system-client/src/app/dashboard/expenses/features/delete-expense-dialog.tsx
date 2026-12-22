"use client"

import { useState } from "react"
import { toast } from "sonner"
import type { ExpenseView } from "@/hooks/useExpenses"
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
import { useDeleteExpense } from "@/hooks/useExpenses"
import { formatExpenseDay, formatExpenseMoney } from "./expense-format"

interface DeleteExpenseDialogProps {
  expense: ExpenseView | null
  onOpenChange: (open: boolean) => void
}

export default function DeleteExpenseDialog({ expense, onOpenChange }: DeleteExpenseDialogProps) {
  const remove = useDeleteExpense()
  const [serverError, setServerError] = useState<string | null>(null)

  const handleOpenChange = (open: boolean) => {
    if (!open) setServerError(null)
    onOpenChange(open)
  }

  const handleDelete = async () => {
    if (!expense || remove.isPending) return
    setServerError(null)
    try {
      await remove.mutateAsync(expense.id)
      toast.success("Gasto borrado")
      handleOpenChange(false)
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "No se pudo borrar el gasto")
    }
  }

  return (
    <Dialog open={!!expense} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>¿Borrar este gasto?</DialogTitle>
          <DialogDescription>
            {expense &&
              `${expense.category.name} por ${formatExpenseMoney(expense.amount)} del ${formatExpenseDay(expense.expenseDate)}. `}
            Dejará de verse y de contar en la lista y en los reportes. El borrado queda en la Auditoría.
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
            {remove.isPending ? "Borrando..." : "Borrar gasto"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
