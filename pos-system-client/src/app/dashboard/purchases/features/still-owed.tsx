"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  useDeleteOpeningBalance,
  useMarkStillOwed,
  useUndoStillOwed,
  type PurchaseDetail,
} from "@/hooks/usePurchases"
import { formatPurchaseMoney } from "./purchase-payments"

export function StillOwedCard({ purchase }: { purchase: PurchaseDetail }) {
  const [confirming, setConfirming] = useState(false)
  const mark = useMarkStillOwed(purchase.id)
  const [serverError, setServerError] = useState<string | null>(null)

  const handleConfirm = async () => {
    if (mark.isPending) return
    setServerError(null)
    try {
      const marked = await mark.mutateAsync()
      toast.success(`Marcada: suma ${formatPurchaseMoney(marked.balance)} a lo que debes.`)
      setConfirming(false)
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "No se pudo marcar la compra")
    }
  }

  return (
    <Card>
      <CardHeader className="space-y-1">
        <CardTitle>¿Ya la pagaste?</CardTitle>
        <CardDescription>
          Esta compra se recibió antes de usar Cuentas por pagar y no suma a lo que debes. Si todavía se la debes al
          proveedor, márcala: desde ahí funciona como cualquier compra con saldo y puedes anotar los pagos que ya hiciste
          con su fecha real.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button onClick={() => setConfirming(true)}>Todavía la debo</Button>
      </CardContent>
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>¿Todavía debes la {purchase.purchaseNumber}?</DialogTitle>
            <DialogDescription className="text-foreground">
              Pasa a sumar <strong>{formatPurchaseMoney(purchase.total)}</strong> a lo que le debes a{" "}
              {purchase.supplier.name}. Después puedes anotar los pagos que ya hiciste, con su fecha real, y un plan.
            </DialogDescription>
          </DialogHeader>
          {serverError && (
            <Alert variant="destructive" role="alert">
              <AlertDescription>{serverError}</AlertDescription>
            </Alert>
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setConfirming(false)}>
              Cancelar
            </Button>
            <Button onClick={handleConfirm} disabled={mark.isPending}>
              {mark.isPending ? "Guardando..." : "Sí, todavía la debo"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

export function UndoStillOwed({ purchase }: { purchase: PurchaseDetail }) {
  const undo = useUndoStillOwed(purchase.id)

  const handleUndo = async () => {
    if (undo.isPending) return
    try {
      await undo.mutateAsync()
      toast.success("Listo: la compra volvió a Sin datos de pago y ya no suma a lo que debes.")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo deshacer la marca")
    }
  }

  return (
    <div className="space-y-1 pt-3">
      <Button variant="link" className="h-auto p-0 text-foreground underline" disabled={undo.isPending} onClick={handleUndo}>
        Ya no la debo
      </Button>
      <p className="text-sm text-muted-foreground">Se puede deshacer mientras no tenga pagos ni rebajas.</p>
    </div>
  )
}

export function DeleteOpeningBalanceDialog({
  balance,
  open,
  onOpenChange,
}: {
  balance: PurchaseDetail
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const router = useRouter()
  const remove = useDeleteOpeningBalance(balance.id)
  const [serverError, setServerError] = useState<string | null>(null)

  const handleDelete = async () => {
    if (remove.isPending) return
    setServerError(null)
    try {
      await remove.mutateAsync()
      toast.success("Saldo inicial borrado. Ya no suma a lo que debes.")
      onOpenChange(false)
      router.push("/dashboard/suppliers")
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "No se pudo borrar el saldo inicial")
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>¿Borrar este saldo inicial?</DialogTitle>
          <DialogDescription className="text-foreground">
            Deja de sumar <strong>{formatPurchaseMoney(balance.balance)}</strong> a lo que le debes a {balance.supplier.name}.
          </DialogDescription>
        </DialogHeader>
        {serverError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        )}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button variant="destructive" onClick={handleDelete} disabled={remove.isPending}>
            {remove.isPending ? "Borrando..." : "Sí, borrar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
