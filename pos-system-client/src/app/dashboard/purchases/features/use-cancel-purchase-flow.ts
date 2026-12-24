"use client"

import { useState } from "react"
import Swal from "sweetalert2"
import { useCancelPurchase } from "@/hooks/usePurchases"

interface Cancellable {
  id: string
  purchaseNumber: string
  paid: number
}

export function useCancelPurchaseFlow() {
  const cancelMutation = useCancelPurchase()
  const [blocked, setBlocked] = useState<Cancellable | null>(null)

  const start = async (purchase: Cancellable) => {
    if (purchase.paid > 0) {
      setBlocked(purchase)
      return
    }
    const result = await Swal.fire({
      title: "¿Cancelar compra?",
      text: "Esta acción no se puede deshacer",
      icon: "warning",
      showCancelButton: true,
      confirmButtonColor: "#ef4444",
      cancelButtonColor: "#6b7280",
      confirmButtonText: "Sí, cancelar",
      cancelButtonText: "No, mantener",
    })
    if (result.isConfirmed) {
      cancelMutation.mutate({ purchaseId: purchase.id, reason: "Cancelada por el usuario" })
    }
  }

  return { start, blocked, closeBlocked: () => setBlocked(null), cancelling: cancelMutation.isPending }
}
