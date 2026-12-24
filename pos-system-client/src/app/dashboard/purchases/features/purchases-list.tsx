"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { IconPlus } from "@tabler/icons-react"
import { usePurchases } from "@/hooks/usePurchases"
import { cn } from "@/lib/utils"
import { LIST_FILTERS, listQueryOf, type PurchaseListFilter } from "./purchase-payments"
import DataTable from "./data-table"
import ReceivePurchaseDialog from "./receive-purchase-dialog"
import { ReceivedPurchaseDialog, type ReceivedNotice } from "./below-cost-received"

export default function PurchasesList() {
  const router = useRouter()

  const [filter, setFilter] = useState<PurchaseListFilter>("all")
  const { data: purchasesData, isLoading, isFetching } = usePurchases(listQueryOf(filter))

  const purchases = purchasesData?.purchases || []
  const [receivingId, setReceivingId] = useState<string | null>(null)
  const [received, setReceived] = useState<ReceivedNotice | null>(null)

  return (
    <div className="space-y-4 p-8 pt-6">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>Compras</CardTitle>
              <CardDescription>
                Compras a proveedores y su recepción
              </CardDescription>
            </div>
            <Button onClick={() => router.push("/dashboard/purchases/new")}>
              <IconPlus className="mr-2 h-4 w-4" />
              Nueva compra
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar compras">
            {LIST_FILTERS.map((option) => (
              <Button
                key={option.value}
                size="sm"
                variant={filter === option.value ? "default" : "outline"}
                aria-pressed={filter === option.value}
                className={cn(filter === option.value && "pointer-events-none")}
                onClick={() => setFilter(option.value)}
              >
                {option.label}
              </Button>
            ))}
          </div>
          <DataTable
            data={purchases}
            loading={isLoading}
            refreshing={isFetching}
            onReceive={setReceivingId}
          />
        </CardContent>
      </Card>
      {receivingId && (
        <ReceivePurchaseDialog
          purchaseId={receivingId}
          open
          onOpenChange={(open) => !open && setReceivingId(null)}
          onReceived={(products, message) => setReceived({ belowCost: products, message, purchaseId: receivingId })}
        />
      )}
      {received && received.belowCost.length > 0 && (
        <ReceivedPurchaseDialog {...received} onClose={() => setReceived(null)} />
      )}
    </div>
  )
}
