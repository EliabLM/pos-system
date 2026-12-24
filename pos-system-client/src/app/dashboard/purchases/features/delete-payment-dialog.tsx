"use client"

import { useState } from "react"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useDeletePurchasePayment, type PurchaseDetail, type SupplierPaymentView } from "@/hooks/usePurchases"
import { purchaseName } from "./opening-balance"
import { reopenedInstallments, reopenedText } from "./payment-plan"
import { day } from "./purchase-days"
import { balanceAfterDelete, formatPurchaseMoney } from "./purchase-payments"

interface DeletePaymentDialogProps {
  purchase: PurchaseDetail
  payment: SupplierPaymentView | null
  onOpenChange: (open: boolean) => void
}

export default function DeletePaymentDialog({ purchase, payment, onOpenChange }: DeletePaymentDialogProps) {
  const remove = useDeletePurchasePayment(purchase.id)
  const [serverError, setServerError] = useState<string | null>(null)
  const advance = purchase.status === "PENDING"
  const reopened = payment ? reopenedText(reopenedInstallments(purchase, payment.id, new Date()), day) : ""

  const handleOpenChange = (open: boolean) => {
    if (!open) setServerError(null)
    onOpenChange(open)
  }

  const handleDelete = async () => {
    if (!payment || remove.isPending) return
    setServerError(null)
    try {
      const updated = await remove.mutateAsync(payment.id)
      toast.success(
        updated.status === "PENDING"
          ? `Anticipo borrado. Faltará al recibirla: ${formatPurchaseMoney(balanceAfterDelete(purchase, payment.amount))}.`
          : `Pago borrado. Saldo: ${formatPurchaseMoney(updated.balance)}.`,
      )
      handleOpenChange(false)
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "No se pudo borrar el pago")
    }
  }

  return (
    <Dialog open={!!payment} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{advance ? "¿Borrar este anticipo?" : "¿Borrar este pago?"}</DialogTitle>
        </DialogHeader>
        {payment && (
          <>
            <div className="flex items-center justify-between gap-4 rounded-md bg-muted px-3 py-3 text-sm">
              <span className="min-w-0 break-words">
                <strong>{payment.paymentMethod.name}</strong> · {day(payment.paymentDate)}
                {payment.notes ? ` · ${payment.notes}` : ""}
              </span>
              <strong className="shrink-0 tabular-nums">{formatPurchaseMoney(payment.amount)}</strong>
            </div>
            <p className="text-sm text-muted-foreground">
              {advance ? `Lo que falta por pagar de ${purchase.purchaseNumber}` : purchaseName(purchase).balanceOf} vuelve a{" "}
              {formatPurchaseMoney(balanceAfterDelete(purchase, payment.amount))}
              {reopened ? ` y ${reopened}` : ""}. El borrado queda en la Bitácora.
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
