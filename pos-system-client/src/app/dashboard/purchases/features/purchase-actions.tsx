"use client"

import Link from "next/link"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { IconDots, IconEye, IconCheck, IconX } from "@tabler/icons-react"
import type { PurchaseRow } from "@/hooks/usePurchases"
import CancelBlockedDialog from "./cancel-blocked-dialog"
import { useCancelPurchaseFlow } from "./use-cancel-purchase-flow"

type PurchaseWithRelations = PurchaseRow

interface PurchaseActionsProps {
  purchase: PurchaseWithRelations
  onReceive: (purchaseId: string) => void
}

export default function PurchaseActions({ purchase, onReceive }: PurchaseActionsProps) {
  const cancelFlow = useCancelPurchaseFlow()

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className="h-8 w-8 p-0">
            <span className="sr-only">Abrir menú</span>
            <IconDots className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem asChild>
            <Link href={`/dashboard/purchases/${purchase.id}`}>
              <IconEye className="mr-2 h-4 w-4" />
              Ver Detalle
            </Link>
          </DropdownMenuItem>
          {purchase.status === "PENDING" && (
            <>
              <DropdownMenuItem onClick={() => onReceive(purchase.id)}>
                <IconCheck className="mr-2 h-4 w-4" />
                Recibir Compra
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => cancelFlow.start(purchase)}
                className="text-red-600"
              >
                <IconX className="mr-2 h-4 w-4" />
                Cancelar
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <CancelBlockedDialog purchase={cancelFlow.blocked} onClose={cancelFlow.closeBlocked} />
    </>
  )
}
