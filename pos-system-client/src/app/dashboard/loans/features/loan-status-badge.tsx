import { Badge } from "@/components/ui/badge"
import type { LoanView } from "@/hooks/useLoans"

export default function LoanStatusBadge({ loan }: { loan: Pick<LoanView, "status"> }) {
  return loan.status === "PAID" ? (
    <Badge variant="outline" className="border-transparent bg-green-500/10 text-green-700 dark:text-green-400">
      Pagado
    </Badge>
  ) : (
    <Badge variant="outline" className="border-transparent bg-amber-500/10 text-amber-700 dark:text-amber-300">
      Sin plan
    </Badge>
  )
}
