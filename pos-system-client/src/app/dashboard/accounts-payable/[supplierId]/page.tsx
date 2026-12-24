"use client"

import { useEffect } from "react"
import { useParams, useRouter } from "next/navigation"
import { toast } from "sonner"
import { IconLoader2 } from "@tabler/icons-react"
import { useStore } from "@/store"
import SupplierAccountScreen from "../features/supplier-account-screen"

export default function SupplierAccountPage() {
  const router = useRouter()
  const { supplierId } = useParams<{ supplierId: string }>()
  const user = useStore((state) => state.user)

  useEffect(() => {
    if (user && user.role !== "OWNER") {
      toast.error("No tienes permisos para acceder a esta sección")
      router.push("/dashboard")
    }
  }, [user, router])

  if (!user || user.role !== "OWNER") {
    return (
      <div className="flex h-screen items-center justify-center">
        <IconLoader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }

  return <SupplierAccountScreen supplierId={supplierId} />
}
