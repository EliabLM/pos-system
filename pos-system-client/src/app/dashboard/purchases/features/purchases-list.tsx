"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { IconPlus } from "@tabler/icons-react"
import { usePurchases } from "@/hooks/usePurchases"
import type { ReceivedBelowCostProduct } from "@pos/core/purchases"
import DataTable from "./data-table"
import ReceivePurchaseDialog from "./receive-purchase-dialog"
import { ReceivedPurchaseDialog } from "./below-cost-received"

export default function PurchasesList() {
  const router = useRouter()

  const { data: purchasesData, isLoading, isFetching } = usePurchases()

  const purchases = purchasesData?.purchases || []
  const [receivingId, setReceivingId] = useState<string | null>(null)
  const [belowCost, setBelowCost] = useState<ReceivedBelowCostProduct[]>([])

  return (
    <div className="space-y-4 p-8 pt-6">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>Compras</CardTitle>
              <CardDescription>
                Gestiona las órdenes de compra de tu organización
              </CardDescription>
            </div>
            <Button onClick={() => router.push("/dashboard/purchases/new")}>
              <IconPlus className="mr-2 h-4 w-4" />
              Crear nueva compra
            </Button>
          </div>
        </CardHeader>
        <CardContent>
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
          onReceived={setBelowCost}
        />
      )}
      {belowCost.length > 0 && (
        <ReceivedPurchaseDialog belowCost={belowCost} onClose={() => setBelowCost([])} />
      )}
    </div>
  )
}
