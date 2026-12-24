"use client"

import Link from "next/link"
import { IconChevronRight, IconWallet } from "@tabler/icons-react"
import { useSupplierAccount } from "@/hooks/useAccountsPayable"
import { Skeleton } from "@/components/ui/skeleton"
import { formatPurchaseMoney } from "../../purchases/features/purchase-payments"

export default function SupplierAccountLink({ supplierId }: { supplierId: string }) {
  const { data, isLoading } = useSupplierAccount(supplierId)

  return (
    <section className="space-y-3 sm:space-y-4">
      <h3 className="flex items-center gap-2 text-base font-semibold sm:text-lg">
        <IconWallet className="size-4 shrink-0 text-muted-foreground sm:size-5" aria-hidden="true" />
        Cuentas por pagar
      </h3>
      {isLoading ? (
        <Skeleton className="h-16 w-full" />
      ) : (
        <Link
          href={`/dashboard/accounts-payable/${supplierId}`}
          className="flex items-center justify-between gap-3 rounded-lg bg-muted/50 p-3 hover:bg-muted sm:p-4"
        >
          <div className="min-w-0">
            <p className="text-sm font-medium sm:text-base">
              {data && data.balance > 0 ? `Le debes ${formatPurchaseMoney(data.balance)}` : "No le debes nada"}
            </p>
            <p className="text-xs text-muted-foreground sm:text-sm">
              Ve sus saldos, planes y pagos, y anota un saldo inicial.
            </p>
          </div>
          <IconChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </Link>
      )}
    </section>
  )
}
