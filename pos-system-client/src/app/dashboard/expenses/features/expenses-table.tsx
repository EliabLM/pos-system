"use client"

import { IconDotsVertical, IconEdit, IconTrash } from "@tabler/icons-react"
import type { ExpenseView } from "@/hooks/useExpenses"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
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

const COLUMNS = 7

interface ExpensesTableProps {
  data: ExpenseView[]
  loading: boolean
  refreshing: boolean
  emptyMessage: string
  onEdit: (expense: ExpenseView) => void
  onDelete: (expense: ExpenseView) => void
}

export default function ExpensesTable({ data, loading, refreshing, emptyMessage, onEdit, onDelete }: ExpensesTableProps) {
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
            <TableHead className="w-12">
              <span className="sr-only">Acciones</span>
            </TableHead>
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
                <TableCell>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" aria-label="Acciones del gasto">
                        <IconDotsVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => onEdit(expense)}>
                        <IconEdit className="mr-2 h-4 w-4" />
                        Editar
                      </DropdownMenuItem>
                      <DropdownMenuItem variant="destructive" onSelect={() => onDelete(expense)}>
                        <IconTrash className="mr-2 h-4 w-4" />
                        Borrar
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))
          ) : (
            <TableRow>
              <TableMessageCell colSpan={COLUMNS} className="h-24 text-center">
                {emptyMessage}
              </TableMessageCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  )
}
