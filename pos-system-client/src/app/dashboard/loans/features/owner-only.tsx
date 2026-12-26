"use client"

import { useEffect, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { IconLoader2 } from "@tabler/icons-react"
import { useStore } from "@/store"

export default function OwnerOnly({ children }: { children: ReactNode }) {
  const router = useRouter()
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

  return <>{children}</>
}
