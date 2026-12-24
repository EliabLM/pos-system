"use client"

import { useState } from "react"
import { IconLoader2 } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import type { SupplierAccountView } from "@/hooks/useAccountsPayable"
import { usePurchaseById } from "@/hooks/usePurchases"
import { cn } from "@/lib/utils"
import { openingBalanceTitle } from "../../purchases/features/opening-balance"
import { formatPurchaseMoney } from "../../purchases/features/purchase-payments"
import RecordPaymentDialog from "../../purchases/features/record-payment-dialog"

type Debt = SupplierAccountView["debts"][number]

export const debtTitle = (debt: Pick<Debt, "kind" | "balanceDate" | "purchaseNumber">): string =>
  debt.kind === "OPENING_BALANCE" && debt.balanceDate ? openingBalanceTitle(debt.balanceDate) : debt.purchaseNumber

function PayingDebt({ id, onClose }: { id: string; onClose: () => void }) {
  const purchase = usePurchaseById(id).data
  if (!purchase) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30">
        <IconLoader2 className="size-8 animate-spin text-primary" />
      </div>
    )
  }
  return <RecordPaymentDialog purchase={purchase} open onOpenChange={(open) => !open && onClose()} />
}

export default function PayDebtDialog({
  debts,
  open,
  onOpenChange,
}: {
  debts: Debt[]
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [choice, setChoice] = useState<string | null>(null)
  const [paying, setPaying] = useState<string | null>(null)
  const only = debts.length === 1 ? debts[0] : undefined

  if (paying || (open && only)) {
    const id = paying ?? only?.id ?? ""
    return (
      <PayingDebt
        id={id}
        onClose={() => {
          setPaying(null)
          setChoice(null)
          onOpenChange(false)
        }}
      />
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Registrar pago</DialogTitle>
          <DialogDescription>¿A cuál le pagas? Cada pago va a una compra o saldo inicial.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2" role="radiogroup" aria-label="Compra o saldo inicial a pagar">
          {debts.map((debt) => (
            <button
              key={debt.id}
              type="button"
              role="radio"
              aria-checked={choice === debt.id}
              onClick={() => setChoice(debt.id)}
              className={cn(
                "flex w-full items-center justify-between gap-3 rounded-lg border p-3 text-left text-sm hover:bg-muted/50",
                choice === debt.id && "border-primary bg-primary/5",
              )}
            >
              <span className="min-w-0 truncate font-medium">{debtTitle(debt)}</span>
              <span className="shrink-0 tabular-nums">Saldo {formatPurchaseMoney(debt.balance)}</span>
            </button>
          ))}
        </div>
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="button" disabled={!choice} onClick={() => setPaying(choice)}>
            Continuar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
