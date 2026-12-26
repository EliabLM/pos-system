"use client"

import { IconPencil, IconTrash } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { LoanPaymentView } from "@/hooks/useLoans"
import { formatLoanMoney, shortDay } from "./loan-format"

interface LoanPaymentsCardProps {
  payments: LoanPaymentView[]
  refreshing: boolean
  onEdit: (payment: LoanPaymentView) => void
  onDelete: (payment: LoanPaymentView) => void
}

function RowActions({ payment, onEdit, onDelete }: { payment: LoanPaymentView } & Pick<LoanPaymentsCardProps, "onEdit" | "onDelete">) {
  const day = shortDay(payment.paymentDate, true)
  return (
    <div className="flex justify-end gap-1">
      <Button type="button" variant="ghost" size="icon" aria-label={`Corregir el pago del ${day}`} onClick={() => onEdit(payment)}>
        <IconPencil className="size-4" aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="text-destructive hover:text-destructive"
        aria-label={`Borrar el pago del ${day}`}
        onClick={() => onDelete(payment)}
      >
        <IconTrash className="size-4" aria-hidden="true" />
      </Button>
    </div>
  )
}

export default function LoanPaymentsCard({ payments, refreshing, onEdit, onDelete }: LoanPaymentsCardProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Pagos</CardTitle>
        {payments.length === 0 && (
          <CardDescription>Sin pagos todavía. Cada pago dice cuánto fue de capital y cuánto de intereses.</CardDescription>
        )}
      </CardHeader>
      {payments.length > 0 && (
        <CardContent>
          <div className="hidden md:block">
            <Table loading={false} refreshing={refreshing} data-testid="loan-payments">
              <TableHeader>
                <TableRow>
                  <TableHead>Fecha</TableHead>
                  <TableHead>Medio de pago</TableHead>
                  <TableHead className="text-right">Capital</TableHead>
                  <TableHead className="text-right">Intereses y otros</TableHead>
                  <TableHead className="text-right">Monto</TableHead>
                  <TableHead className="w-24">
                    <span className="sr-only">Acciones</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody columns={6}>
                {payments.map((payment) => (
                  <TableRow key={payment.id} data-testid="loan-payment-row">
                    <TableCell className="whitespace-nowrap">
                      {shortDay(payment.paymentDate, true)}
                      {payment.notes && <p className="max-w-56 truncate text-xs text-muted-foreground">{payment.notes}</p>}
                    </TableCell>
                    <TableCell>{payment.paymentMethod.name}</TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">{formatLoanMoney(payment.capital)}</TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">{formatLoanMoney(payment.interest)}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{formatLoanMoney(payment.amount)}</TableCell>
                    <TableCell>
                      <RowActions payment={payment} onEdit={onEdit} onDelete={onDelete} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <ul className="divide-y md:hidden" data-testid="loan-payments-cards">
            {payments.map((payment) => (
              <li key={payment.id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-medium">
                    {shortDay(payment.paymentDate, true)} · {payment.paymentMethod.name}
                  </p>
                  <p className="text-sm text-muted-foreground tabular-nums">
                    {formatLoanMoney(payment.capital)} de capital + {formatLoanMoney(payment.interest)}
                  </p>
                  {payment.notes && <p className="break-words text-xs text-muted-foreground">{payment.notes}</p>}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span className="font-semibold tabular-nums">{formatLoanMoney(payment.amount)}</span>
                  <RowActions payment={payment} onEdit={onEdit} onDelete={onDelete} />
                </div>
              </li>
            ))}
          </ul>
        </CardContent>
      )}
    </Card>
  )
}
