import { Badge } from "@/components/ui/badge"
import type { LoanView } from "@/hooks/useLoans"
import { formatLoanMoney } from "./loan-format"

const TONES = {
  paid: "border-transparent bg-green-500/10 text-green-700 dark:text-green-400",
  overdue: "border-transparent bg-red-500/10 text-red-700 dark:text-red-400",
  none: "border-transparent bg-amber-500/10 text-amber-700 dark:text-amber-300",
}

export default function LoanStatusBadge({ loan }: { loan: Pick<LoanView, "status" | "plan"> }) {
  if (loan.status === "PAID")
    return (
      <Badge variant="outline" className={TONES.paid}>
        Pagado
      </Badge>
    )
  if (!loan.plan)
    return (
      <Badge variant="outline" className={TONES.none}>
        Sin plan
      </Badge>
    )
  if (loan.plan.overdue > 0)
    return (
      <Badge variant="outline" className={TONES.overdue}>
        Vencido {formatLoanMoney(loan.plan.overdue)}
      </Badge>
    )
  return <Badge variant="outline">Al día</Badge>
}
