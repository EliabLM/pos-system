import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"

export default function LoanNotFound({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="p-4 sm:p-8 sm:pt-6">
      <Card>
        <CardContent className="space-y-3 p-6 text-center">
          <p className="text-sm text-destructive" role="alert">
            No se pudo abrir el préstamo. Puede que lo hayan borrado.
          </p>
          <div className="flex justify-center gap-2">
            <Button variant="outline" onClick={onRetry}>
              Reintentar
            </Button>
            <Button asChild>
              <Link href="/dashboard/loans">Ir a Préstamos</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
