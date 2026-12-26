"use client"

import { Fragment, useState } from "react"
import { IconChevronRight } from "@tabler/icons-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import type { LoanDetailView } from "@/hooks/useLoans"
import { businessDayKey } from "@/lib/time"
import { cn } from "@/lib/utils"
import { formatLoanMoney, shortDay } from "./loan-format"
import { interestOnlyWindow, overdueAgo, visibleInstallments } from "./loan-installments"
import { planDescription } from "./loan-plan-draft"

type Installment = LoanDetailView["installments"][number]

const DOT: Record<string, string> = {
  PAID: "bg-green-500",
  OVERDUE: "bg-red-600",
  TODAY: "border-2 border-green-600",
  UPCOMING: "border border-muted-foreground/50",
}

function StateBadge({ installment, today }: { installment: Installment; today: string }) {
  if (installment.status === "PAID")
    return <Badge variant="outline" className="border-transparent bg-green-500/10 text-green-700 dark:text-green-400">Pagada</Badge>
  if (installment.status === "OVERDUE")
    return <Badge variant="outline" className="border-transparent bg-red-500/10 text-red-700 dark:text-red-400">Vencida</Badge>
  if (installment.dueDate === today)
    return <Badge variant="outline" className="border-transparent bg-amber-500/10 text-amber-700 dark:text-amber-300">Hoy</Badge>
  return <Badge variant="outline">Por venir</Badge>
}

const plainNumber = (value: number) => value.toLocaleString("es-CO", { maximumFractionDigits: 2 })

export default function LoanInstallmentsCard({
  loan,
  onEditPlan,
}: {
  loan: LoanDetailView
  onEditPlan: () => void
}) {
  const [showAll, setShowAll] = useState(false)
  const today = businessDayKey(new Date())
  const plan = loan.plan

  if (!plan) {
    return (
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
          <div className="min-w-0 space-y-1.5">
            <CardTitle>Cuotas</CardTitle>
            <CardDescription>Sin plan de cuotas: pagas cuando puedas y nunca sale vencido.</CardDescription>
          </div>
          {loan.status === "OPEN" && (
            <Button variant="outline" onClick={onEditPlan} data-testid="loan-plan-edit">
              Definir plan
            </Button>
          )}
        </CardHeader>
      </Card>
    )
  }

  const interestOnly = plan.kind === "INTEREST_ONLY"
  const windowed = interestOnly && !showAll ? interestOnlyWindow(loan.installments) : null
  const rows = showAll ? loan.installments : windowed ? windowed.rows : visibleInstallments(loan.installments)
  const hidden = loan.installments.length > rows.length
  const lastNumber = loan.installments[loan.installments.length - 1]?.number

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
        <div className="min-w-0 space-y-1.5">
          <CardTitle>Cuotas</CardTitle>
          <CardDescription data-testid="loan-plan-description">{planDescription(plan)}</CardDescription>
        </div>
        <Button variant="outline" className="shrink-0" onClick={onEditPlan} data-testid="loan-plan-edit">
          Corregir plan
        </Button>
      </CardHeader>
      <CardContent className="text-sm">
        {loan.installments.length === 0 ? (
          <p className="text-muted-foreground">El préstamo quedó pagado antes de la primera cuota.</p>
        ) : (
          <>
            <div className="hidden grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1.6fr)] gap-4 border-b px-3 py-2 text-muted-foreground sm:grid">
              <span>Fecha</span>
              <span className="text-right">Valor</span>
              <span className="text-right">Capital + intereses</span>
              <span>Estado</span>
            </div>
            <ul>
              {rows.map((installment, position) => {
                const overdue = installment.status === "OVERDUE"
                const dot = installment.status === "UPCOMING" && installment.dueDate === today ? "TODAY" : installment.status
                const isLast = interestOnly && installment.number === lastNumber && loan.status === "OPEN"
                const gap = windowed && windowed.hiddenBeforeLast > 0 && position === rows.length - 1
                return (
                  <Fragment key={installment.number}>
                  {gap && (
                    <li
                      data-testid="loan-installments-gap"
                      className="flex items-center gap-2 border-b px-3 py-3 text-muted-foreground"
                    >
                      <span className="size-2.5 shrink-0 rounded-full border border-muted-foreground/50" aria-hidden="true" />
                      <span>… {windowed.hiddenBeforeLast} {windowed.hiddenBeforeLast === 1 ? "cuota más" : "cuotas más"}</span>
                    </li>
                  )}
                  <li
                    data-testid="loan-installment"
                    data-status={installment.status}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-b px-3 py-3 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1.6fr)]"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className={cn("size-2.5 shrink-0 rounded-full", DOT[dot])} aria-hidden="true" />
                      <span className="truncate">{shortDay(installment.dueDate, true)}</span>
                    </span>
                    <span className={cn("text-right tabular-nums", overdue && "font-semibold text-destructive")}>
                      {formatLoanMoney(installment.pending > 0 && installment.pending < installment.amount ? installment.pending : installment.amount)}
                      {installment.pending > 0 && installment.pending < installment.amount && (
                        <span className="block text-xs font-normal text-muted-foreground">
                          falta de {formatLoanMoney(installment.amount)}
                        </span>
                      )}
                    </span>
                    <span className="hidden text-right tabular-nums text-muted-foreground sm:block">
                      {interestOnly && installment.capital === 0
                        ? "Solo intereses"
                        : `${plainNumber(installment.capital)} + ${plainNumber(installment.interest)}`}
                    </span>
                    <span className="col-span-2 flex flex-wrap items-center gap-x-3 gap-y-1 sm:col-span-1">
                      <StateBadge installment={installment} today={today} />
                      {overdue && <span className="text-xs text-muted-foreground">{overdueAgo(installment.dueDate, today)}</span>}
                      {isLast && <span className="text-xs text-muted-foreground">Última: capital completo</span>}
                    </span>
                  </li>
                  </Fragment>
                )
              })}
            </ul>
            {hidden && (
              <Button variant="ghost" className="mt-2" onClick={() => setShowAll(true)}>
                Ver las {loan.installments.length} cuotas
                <IconChevronRight className="size-4" aria-hidden="true" />
              </Button>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
