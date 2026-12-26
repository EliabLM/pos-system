"use client"

import { IconPencil, IconPhoto, IconTrash } from "@tabler/icons-react"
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
  onReceipts?: (payment: LoanPaymentView) => void
}

function ReceiptCount({ payment, onReceipts }: { payment: LoanPaymentView } & Pick<LoanPaymentsCardProps, "onReceipts">) {
  const count = payment.receipts.length
  const day = shortDay(payment.paymentDate, true)
  if (!onReceipts) return count > 0 ? <span className="text-sm tabular-nums">{count}</span> : <span className="text-muted-foreground">—</span>
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="h-8 gap-1 px-2 text-sm tabular-nums"
      aria-label={count > 0 ? `Ver los ${count} soportes del pago del ${day}` : `Agregar soporte al pago del ${day}`}
      data-testid="loan-payment-receipts"
      onClick={() => onReceipts(payment)}
    >
      {count > 0 ? (
        <>
          <IconPhoto className="size-4" aria-hidden="true" />
          {count}
        </>
      ) : (
        <span className="text-muted-foreground">—</span>
      )}
    </Button>
  )
}

function RowActions({ payment, onEdit, onDelete }: { payment: LoanPaymentView } & Pick<LoanPaymentsCardProps, "onEdit" | "onDelete">) {
  const day = shortDay(payment.paymentDate, true)
  return (
    <div className="flex justify-end gap-1">
      <Button type="button" variant="ghost" size="icon" aria-label={`Corregir el ${payment.kind === "PREPAYMENT" ? "abono" : "pago"} del ${day}`} onClick={() => onEdit(payment)}>
        <IconPencil className="size-4" aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="text-destructive hover:text-destructive"
        aria-label={`Borrar el ${payment.kind === "PREPAYMENT" ? "abono" : "pago"} del ${day}`}
        onClick={() => onDelete(payment)}
      >
        <IconTrash className="size-4" aria-hidden="true" />
      </Button>
    </div>
  )
}

export default function LoanPaymentsCard({ payments, refreshing, onEdit, onDelete, onReceipts }: LoanPaymentsCardProps) {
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
                  <TableHead>Soporte</TableHead>
                  <TableHead className="w-24">
                    <span className="sr-only">Acciones</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody columns={7}>
                {payments.map((payment) => (
                  <TableRow key={payment.id} data-testid="loan-payment-row">
                    <TableCell className="whitespace-nowrap">
                      {shortDay(payment.paymentDate, true)}
                      {payment.notes && <p className="max-w-56 truncate text-xs text-muted-foreground">{payment.notes}</p>}
                    </TableCell>
                    <TableCell>
                      {payment.paymentMethod.name}
                      {payment.kind === "PREPAYMENT" && <p className="text-xs text-muted-foreground">Abono a capital</p>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">{formatLoanMoney(payment.capital)}</TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">{formatLoanMoney(payment.interest)}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{formatLoanMoney(payment.amount)}</TableCell>
                    <TableCell>
                      <ReceiptCount payment={payment} onReceipts={onReceipts} />
                    </TableCell>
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
                  {payment.kind === "PREPAYMENT" && <p className="text-xs text-muted-foreground">Abono a capital</p>}
                  <p className="text-sm text-muted-foreground tabular-nums">
                    {formatLoanMoney(payment.capital)} de capital + {formatLoanMoney(payment.interest)}
                  </p>
                  {payment.notes && <p className="break-words text-xs text-muted-foreground">{payment.notes}</p>}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span className="font-semibold tabular-nums">{formatLoanMoney(payment.amount)}</span>
                  <ReceiptCount payment={payment} onReceipts={onReceipts} />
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
