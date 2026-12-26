"use client"

import Link from "next/link"
import { IconBuildingBank, IconChevronRight, IconFileTypeXls, IconLoader2, IconPlus } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { useLoans, useLoansExcel, type LoanView } from "@/hooks/useLoans"
import LoanStatusBadge from "./loan-status-badge"
import { formatLoanMoney, loanSubtitle, nextInstallmentText, openCountText } from "./loan-format"
import { overdueHint, upcomingHint } from "./loan-due-text"
import { cn } from "@/lib/utils"

const ROW_GRID = "md:grid-cols-[minmax(0,2fr)_9rem_10rem_minmax(0,1fr)_7rem_1.5rem]"

function Loading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Cargando préstamos">
      <div className="grid gap-4 md:grid-cols-3">
        <Skeleton className="h-28 w-full" />
      </div>
      <Skeleton className="h-64 w-full" />
    </div>
  )
}

function Empty() {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-4 px-4 py-10 text-center sm:py-14">
        <div className="flex size-12 items-center justify-center rounded-full bg-muted">
          <IconBuildingBank className="size-6" aria-hidden="true" />
        </div>
        <div className="max-w-md space-y-2">
          <h2 className="text-lg font-semibold">Todavía no tienes préstamos</h2>
          <p className="text-sm text-muted-foreground">
            Anota la plata que te prestó un banco, un familiar o un prestamista. POS te dice cuánto debes. Si ya venías
            pagando uno, anótalo con el capital que debes hoy.
          </p>
        </div>
        <Button asChild>
          <Link href="/dashboard/loans/new">
            <IconPlus className="h-4 w-4" />
            Registrar préstamo
          </Link>
        </Button>
      </CardContent>
    </Card>
  )
}

function LoanRows({ loans, today }: { loans: LoanView[]; today: string }) {
  return (
    <div className="text-sm">
      <div className={`hidden gap-4 border-b px-3 py-2 text-muted-foreground md:grid ${ROW_GRID}`}>
        <span>Prestamista</span>
        <span className="text-right">Prestado</span>
        <span className="text-right">Capital que debes</span>
        <span>Próxima cuota</span>
        <span>Estado</span>
        <span className="sr-only">Abrir</span>
      </div>
      {loans.map((loan) => (
        <Link
          key={loan.id}
          href={`/dashboard/loans/${loan.id}`}
          data-testid="loan-row"
          className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-b px-3 py-3 hover:bg-muted/50 ${ROW_GRID}`}
        >
          <div className="min-w-0">
            <p className="truncate font-semibold underline-offset-4 hover:underline">{loan.lender}</p>
            <p className="truncate text-xs text-muted-foreground">{loanSubtitle(loan)}</p>
          </div>
          <p className="hidden text-right tabular-nums text-muted-foreground md:block">{formatLoanMoney(loan.principal)}</p>
          <p className="text-right font-bold tabular-nums" data-testid="loan-outstanding">
            {formatLoanMoney(loan.outstanding)}
          </p>
          <span className="hidden text-muted-foreground md:block" data-testid="loan-next-installment">
            {nextInstallmentText(loan, today)}
          </span>
          <span className="col-span-2 flex items-center gap-2 md:col-span-1">
            <LoanStatusBadge loan={loan} />
            <span className="text-xs text-muted-foreground md:hidden">Prestado {formatLoanMoney(loan.principal)}</span>
          </span>
          {loan.status === "OPEN" && loan.plan?.nextDue && (
            <span
              className="col-span-2 text-xs text-muted-foreground md:hidden"
              data-testid="loan-next-installment-mobile"
            >
              Próxima cuota: {nextInstallmentText(loan, today)}
            </span>
          )}
          <IconChevronRight className="hidden size-4 text-muted-foreground md:block" aria-hidden="true" />
        </Link>
      ))}
    </div>
  )
}

export default function LoansScreen() {
  const loans = useLoans()
  const excel = useLoansExcel()
  const data = loans.data
  const open = data?.data.filter((loan) => loan.status === "OPEN") ?? []
  const paid = data?.data.filter((loan) => loan.status === "PAID") ?? []
  const hasLoans = !!data && data.data.length > 0

  return (
    <div className="space-y-4 p-4 sm:p-8 sm:pt-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Préstamos</h1>
          <p className="text-sm text-muted-foreground">
            La plata que le prestaron al negocio y cómo la devuelves. Los pagos no tocan la caja ni el turno.
          </p>
        </div>
        {hasLoans && (
          <div className="flex shrink-0 flex-wrap gap-2 self-start">
            <Button
              variant="outline"
              data-testid="loans-excel"
              disabled={excel.isDownloading}
              aria-busy={excel.isDownloading}
              onClick={() => void excel.download()}
            >
              {excel.isDownloading ? (
                <IconLoader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <IconFileTypeXls className="h-4 w-4" aria-hidden="true" />
              )}
              {excel.isDownloading ? "Preparando Excel…" : "Descargar Excel"}
            </Button>
            <Button asChild>
              <Link href="/dashboard/loans/new">
                <IconPlus className="h-4 w-4" />
                Registrar préstamo
              </Link>
            </Button>
          </div>
        )}
      </div>

      {loans.isLoading ? (
        <Loading />
      ) : loans.isError || !data ? (
        <Card>
          <CardContent className="space-y-3 p-6 text-center">
            <p className="text-sm text-destructive" role="alert">
              No se pudieron cargar los préstamos.
            </p>
            <Button variant="outline" onClick={() => void loans.refetch()}>
              Reintentar
            </Button>
          </CardContent>
        </Card>
      ) : !hasLoans ? (
        <Empty />
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            <Card className="gap-0 py-0">
              <CardContent className="space-y-1 p-4 sm:p-6">
                <p className="text-sm text-muted-foreground">Capital que debes</p>
                <p data-testid="loans-outstanding" className="text-2xl font-bold tabular-nums sm:text-3xl">
                  {formatLoanMoney(data.summary.outstanding)}
                </p>
                <p className="text-xs text-muted-foreground sm:text-sm">{openCountText(data.summary.open)}</p>
              </CardContent>
            </Card>
            {data.summary.withPlan > 0 && (
              <>
                <Card
                  data-testid="loans-overdue-card"
                  className={cn("gap-0 py-0", data.summary.overdue.amount > 0 && "border-red-500/40 bg-red-500/5")}
                >
                  <CardContent className="space-y-1 p-4 sm:p-6">
                    <p
                      className={cn(
                        "text-sm text-muted-foreground",
                        data.summary.overdue.amount > 0 && "text-red-600 dark:text-red-400"
                      )}
                    >
                      Vencido
                    </p>
                    <p
                      data-testid="loans-overdue"
                      className={cn(
                        "text-2xl font-bold tabular-nums sm:text-3xl",
                        data.summary.overdue.amount > 0 && "text-red-600 dark:text-red-400"
                      )}
                    >
                      {formatLoanMoney(data.summary.overdue.amount)}
                    </p>
                    <p className="text-xs text-muted-foreground sm:text-sm">{overdueHint(data.summary.overdue)}</p>
                  </CardContent>
                </Card>
                <Card data-testid="loans-upcoming-card" className="gap-0 py-0">
                  <CardContent className="space-y-1 p-4 sm:p-6">
                    <p className="text-sm text-muted-foreground">Próximos 7 días</p>
                    <p data-testid="loans-upcoming" className="text-2xl font-bold tabular-nums sm:text-3xl">
                      {formatLoanMoney(data.summary.upcoming.amount)}
                    </p>
                    <p className="text-xs text-muted-foreground sm:text-sm">
                      {upcomingHint(data.summary.upcoming, data.summary.today.count)}
                    </p>
                  </CardContent>
                </Card>
              </>
            )}
          </div>

          {open.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Lo que debes</CardTitle>
                <CardDescription>El capital que falta devolver de cada préstamo, sin intereses.</CardDescription>
              </CardHeader>
              <CardContent>
                <LoanRows loans={open} today={data.summary.upcoming.from} />
              </CardContent>
            </Card>
          )}

          {paid.length > 0 && (
            <Card data-testid="loans-paid">
              <CardHeader>
                <CardTitle>Pagados</CardTitle>
                <CardDescription>Ya no debes nada. Quedan para consultar.</CardDescription>
              </CardHeader>
              <CardContent>
                <LoanRows loans={paid} today={data.summary.upcoming.from} />
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  )
}
