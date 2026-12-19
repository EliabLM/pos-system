"use client"

import type { ExpenseView } from "@/actions/expense"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableMessageCell,
  TableRow,
} from "@/components/ui/table"
import { formatExpenseDay, formatExpenseMoney, WHOLE_BUSINESS } from "./expense-format"

const COLUMNS = 6

interface ExpensesTableProps {
  data: ExpenseView[]
  loading: boolean
  refreshing: boolean
}

export default function ExpensesTable({ data, loading, refreshing }: ExpensesTableProps) {
  return (
    <div className="rounded-md border">
      <Table loading={loading} refreshing={refreshing}>
        <TableHeader>
          <TableRow>
            <TableHead>Fecha</TableHead>
            <TableHead>Categoría</TableHead>
            <TableHead className="text-right">Monto</TableHead>
            <TableHead>Medio de pago</TableHead>
            <TableHead>Tienda</TableHead>
            <TableHead>Nota</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody columns={COLUMNS}>
          {data.length ? (
            data.map((expense) => (
              <TableRow key={expense.id} data-testid="expense-row">
                <TableCell>{formatExpenseDay(expense.expenseDate)}</TableCell>
                <TableCell>{expense.category.name}</TableCell>
                <TableCell className="text-right tabular-nums">{formatExpenseMoney(expense.amount)}</TableCell>
                <TableCell>{expense.paymentMethod.name}</TableCell>
                <TableCell>{expense.store?.name ?? WHOLE_BUSINESS}</TableCell>
                <TableCell className="max-w-64 truncate text-muted-foreground">{expense.notes ?? ""}</TableCell>
              </TableRow>
            ))
          ) : (
            <TableRow>
              <TableMessageCell colSpan={COLUMNS} className="h-24 text-center">
                No has registrado gastos hoy.
              </TableMessageCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  )
}
