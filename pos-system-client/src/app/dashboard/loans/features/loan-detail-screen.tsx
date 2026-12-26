"use client"

import { useState, type ReactNode } from "react"
import Link from "next/link"
import { IconArrowLeft, IconCheck, IconChevronDown, IconCoins, IconMinus, IconPencil, IconPigMoney, IconTrash } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Skeleton } from "@/components/ui/skeleton"
import { usePaymentReceiptsEnabled } from "@/hooks/usePaymentReceipts"
import { useLoan, type LoanPaymentView, type LoanView } from "@/hooks/useLoans"
import type { AdjustmentKind } from "./loan-adjustments"
import LoanAdjustmentDialog from "./loan-adjustment-dialog"
import LoanDiscountsCard from "./loan-discounts-card"
import UndoLoanAdjustmentDialog, { type UndoTarget } from "./undo-loan-adjustment-dialog"
import { cn } from "@/lib/utils"
import DeleteLoanDialog from "./delete-loan-dialog"
import DeleteLoanPaymentDialog from "./delete-loan-payment-dialog"
import LoanPaymentDialog, { type PaymentDialogMode } from "./loan-payment-dialog"
import LoanPaymentsCard from "./loan-payments-card"
import { LoanPaymentReceiptsDialog, LoanReceiptsCard } from "./loan-receipts"
import LoanInstallmentsCard from "./loan-installments-card"
import LoanPlanDialog from "./loan-plan-dialog"
import { loanHeadline } from "./loan-plan-draft"
import LoanNotFound from "./loan-not-found"
import LoanStatusBadge from "./loan-status-badge"
import { formatLoanMoney, shortDay } from "./loan-format"

function Row({ label, children, strong }: { label: string; children: ReactNode; strong?: boolean }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-4 border-b py-2.5 last:border-b-0", strong && "py-3")}>
      <dt className={cn("text-sm", strong ? "font-semibold" : "text-muted-foreground")}>{label}</dt>
      <dd className={cn("text-right text-sm tabular-nums", strong && "text-lg font-bold")}>{children}</dd>
    </div>
  )
}

function Summary({ loan }: { loan: LoanView }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Resumen</CardTitle>
      </CardHeader>
      <CardContent>
        <dl>
          <Row label="Prestado">{formatLoanMoney(loan.principal)}</Row>
          <Row label="Capital pagado">{formatLoanMoney(loan.capitalPaid)}</Row>
          {loan.discounted > 0 && <Row label="Rebajas">{formatLoanMoney(loan.discounted)}</Row>}
          <Row label="Capital que debes" strong>
            <span data-testid="loan-detail-outstanding">{formatLoanMoney(loan.outstanding)}</span>
          </Row>
          {loan.plan && loan.status === "OPEN" && (
            <Row label="Falta con intereses">
              <span data-testid="loan-detail-remaining">{formatLoanMoney(loan.plan.remaining)}</span>
            </Row>
          )}
          {loan.plan && loan.plan.overdue > 0 && (
            <div className="flex items-baseline justify-between gap-4 border-b py-2.5 text-destructive last:border-b-0">
              <dt className="text-sm">Vencido</dt>
              <dd className="text-right text-sm font-bold tabular-nums" data-testid="loan-detail-overdue">
                {formatLoanMoney(loan.plan.overdue)}
              </dd>
            </div>
          )}
          <Row label="Intereses pagados">
            <span data-testid="loan-detail-interest">{formatLoanMoney(loan.interestPaid)}</span>
          </Row>
        </dl>
      </CardContent>
    </Card>
  )
}

function Facts({ loan }: { loan: LoanView }) {
  const disbursement = loan.disbursement
  return (
    <Card>
      <CardHeader>
        <CardTitle>Préstamo</CardTitle>
      </CardHeader>
      <CardContent>
        <dl>
          <Row label="Estado">
            <LoanStatusBadge loan={loan} />
          </Row>
          <Row label="Fecha">{shortDay(loan.loanDate, true)}</Row>
          <Row label="Entró al negocio">
            <span data-testid="loan-detail-entry">
              {disbursement ? `${shortDay(disbursement.date)} · ${disbursement.paymentMethod.name}` : "No"}
            </span>
          </Row>
          {loan.plan?.monthlyRate != null && (
            <Row label="Tasa">{`${loan.plan.monthlyRate.toLocaleString("es-CO")} % mensual (dato)`}</Row>
          )}
          {disbursement && disbursement.deducted > 0 && (
            <>
              <Row label="Te entregaron">{formatLoanMoney(disbursement.amount)}</Row>
              <Row label="Descontado al desembolsar">{formatLoanMoney(disbursement.deducted)}</Row>
            </>
          )}
          {loan.notes && (
            <Row label="Nota">
              <span className="break-words">{loan.notes}</span>
            </Row>
          )}
        </dl>
      </CardContent>
    </Card>
  )
}

export default function LoanDetailScreen({ loanId }: { loanId: string }) {
  const loan = useLoan(loanId)
  const [deleting, setDeleting] = useState(false)
  const [paying, setPaying] = useState<PaymentDialogMode | null>(null)
  const [removing, setRemoving] = useState<LoanPaymentView | null>(null)
  const [receiptsOf, setReceiptsOf] = useState<string | null>(null)
  const receiptsEnabled = usePaymentReceiptsEnabled()
  const [planning, setPlanning] = useState(false)
  const [adjusting, setAdjusting] = useState<AdjustmentKind | null>(null)
  const [undoing, setUndoing] = useState<UndoTarget | null>(null)

  if (loan.isLoading) {
    return (
      <div className="space-y-4 p-4 sm:p-8 sm:pt-6" aria-busy="true" aria-label="Cargando préstamo">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    )
  }
  if (!loan.data) return <LoanNotFound onRetry={() => void loan.refetch()} />
  const data = loan.data
  const open = data.status === "OPEN"
  const subtitle = data.plan
    ? loanHeadline({ principal: data.principal, plan: data.plan })
    : [
        formatLoanMoney(data.principal),
        data.disbursement ? `entró el ${shortDay(data.disbursement.date)}` : "sin entrada de dinero",
        "sin plan de cuotas",
      ].join(" · ")
  const payInstallment = open && !!data.plan?.nextInstallment

  return (
    <div className="space-y-4 p-4 sm:p-8 sm:pt-6">
      <Link
        href="/dashboard/loans"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <IconArrowLeft className="size-4" aria-hidden="true" />
        Préstamos
      </Link>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <h1 className="break-words text-2xl font-bold tracking-tight sm:text-3xl">{data.lender}</h1>
          <p className="text-sm text-muted-foreground">{subtitle}</p>
        </div>
        <div className="flex shrink-0 gap-2 self-start">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" data-testid="loan-actions">
                Más acciones
                <IconChevronDown className="size-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={!open} onSelect={() => setAdjusting("prepayment")} data-testid="loan-prepay">
                <IconPigMoney className="size-4" aria-hidden="true" />
                Abonar a capital
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!open} onSelect={() => setPaying({ kind: "payOff" })}>
                <IconCheck className="size-4" aria-hidden="true" />
                Pagar todo
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!open} onSelect={() => setAdjusting("discount")} data-testid="loan-discount">
                <IconMinus className="size-4" aria-hidden="true" />
                Registrar rebaja
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link href={`/dashboard/loans/${data.id}/edit`}>
                  <IconPencil className="size-4" aria-hidden="true" />
                  Editar préstamo
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!data.canDelete}
                className="text-destructive focus:text-destructive"
                onSelect={() => setDeleting(true)}
              >
                <IconTrash className="size-4" aria-hidden="true" />
                {data.canDelete ? "Borrar préstamo" : data.payments.length > 0 ? "Borrar (tiene pagos)" : "Borrar (tiene rebajas)"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            disabled={!open}
            onClick={() => setPaying({ kind: payInstallment ? "installment" : "new" })}
            data-testid="loan-pay"
          >
            <IconCoins className="size-4" aria-hidden="true" />
            {payInstallment ? "Pagar cuota" : "Registrar pago"}
          </Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <LoanInstallmentsCard loan={data} onEditPlan={() => setPlanning(true)} />
          <LoanPaymentsCard
            payments={data.payments}
            refreshing={loan.isFetching}
            onEdit={(payment) => setPaying({ kind: "edit", payment })}
            onDelete={(payment) =>
              payment.kind === "PREPAYMENT" ? setUndoing({ kind: "prepayment", payment }) : setRemoving(payment)
            }
            onReceipts={receiptsEnabled ? (payment) => setReceiptsOf(payment.id) : undefined}
          />
          <LoanDiscountsCard discounts={data.discounts} onDelete={(discount) => setUndoing({ kind: "discount", discount })} />
        </div>
        <div className="space-y-4">
          <Summary loan={data} />
          <Facts loan={data} />
          <LoanReceiptsCard loan={data} />
        </div>
      </div>

      <DeleteLoanDialog loan={data} open={deleting} onOpenChange={setDeleting} />
      <LoanPlanDialog loan={data} open={planning} onOpenChange={setPlanning} />
      <LoanPaymentDialog loan={data} mode={paying} onOpenChange={(next) => !next && setPaying(null)} />
      <LoanPaymentReceiptsDialog
        loan={data}
        payment={data.payments.find((payment) => payment.id === receiptsOf) ?? null}
        onOpenChange={(next) => !next && setReceiptsOf(null)}
      />
      <LoanAdjustmentDialog loan={data} kind={adjusting} onOpenChange={(next) => !next && setAdjusting(null)} />
      <UndoLoanAdjustmentDialog loan={data} target={undoing} onOpenChange={(next) => !next && setUndoing(null)} />
      <DeleteLoanPaymentDialog loanId={data.id} payment={removing} onOpenChange={(next) => !next && setRemoving(null)} />
    </div>
  )
}
