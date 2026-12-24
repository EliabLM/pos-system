"use client"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { formatPurchaseMoney } from "./purchase-payments"

interface CancelBlockedDialogProps {
  purchase: { purchaseNumber: string; paid: number } | null
  onClose: () => void
}

export default function CancelBlockedDialog({ purchase, onClose }: CancelBlockedDialogProps) {
  return (
    <Dialog open={!!purchase} onOpenChange={(open) => !open && onClose()}>
      {purchase && (
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Todavía no se puede cancelar</DialogTitle>
            <DialogDescription className="text-foreground">
              La {purchase.purchaseNumber} tiene anticipos por{" "}
              <strong>{formatPurchaseMoney(purchase.paid)}</strong>. Bórralos primero (o pide la devolución al
              proveedor) y después cancela la compra.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={onClose}>Entendido</Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  )
}
