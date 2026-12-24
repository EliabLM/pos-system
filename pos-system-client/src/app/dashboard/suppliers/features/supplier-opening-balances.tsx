"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { IconFileInvoice, IconPlus } from "@tabler/icons-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { usePurchases } from "@/hooks/usePurchases"
import OpeningBalanceDialog from "../../purchases/features/opening-balance-dialog"
import { openingBalanceTitle } from "../../purchases/features/opening-balance"
import { formatPurchaseMoney, purchaseStateOf } from "../../purchases/features/purchase-payments"

export default function SupplierOpeningBalances({ supplier }: { supplier: { id: string; name: string } }) {
  const router = useRouter()
  const [creating, setCreating] = useState(false)
  const { data, isLoading } = usePurchases({ kind: "OPENING_BALANCE", supplierId: supplier.id })
  const balances = data?.purchases ?? []

  return (
    <section className="space-y-3 sm:space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-base font-semibold sm:text-lg">
          <IconFileInvoice className="size-4 shrink-0 text-muted-foreground sm:size-5" aria-hidden="true" />
          Saldos iniciales
        </h3>
        <Button variant="outline" size="sm" onClick={() => setCreating(true)}>
          <IconPlus className="h-4 w-4" />
          Anotar saldo inicial
        </Button>
      </div>
      {isLoading ? (
        <Skeleton className="h-16 w-full" />
      ) : balances.length === 0 ? (
        <div className="rounded-lg bg-muted/50 p-3 text-sm text-muted-foreground sm:p-4">
          ¿Le debías algo antes de usar POS? Anótalo con su monto y su fecha; después registras los pagos igual que en una
          compra.
        </div>
      ) : (
        <div className="space-y-2">
          {balances.map((balance) => {
            const state = purchaseStateOf(balance)
            return (
              <Link
                key={balance.id}
                href={`/dashboard/purchases/${balance.id}`}
                className="flex items-center justify-between gap-3 rounded-lg bg-muted/50 p-3 hover:bg-muted sm:p-4"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium sm:text-base">
                    {balance.balanceDate ? openingBalanceTitle(balance.balanceDate) : "Saldo inicial"}
                  </p>
                  <p className="text-xs text-muted-foreground sm:text-sm">
                    Monto {formatPurchaseMoney(balance.total)} · pagado {formatPurchaseMoney(balance.paid)}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm font-bold tabular-nums sm:text-base">{formatPurchaseMoney(balance.balance)}</p>
                  <Badge variant="outline" className={state.className}>
                    {state.label}
                  </Badge>
                </div>
              </Link>
            )
          })}
        </div>
      )}
      <OpeningBalanceDialog
        supplier={supplier}
        open={creating}
        onOpenChange={setCreating}
        onCreated={(created) => router.push(`/dashboard/purchases/${created.id}`)}
      />
    </section>
  )
}
