"use client"

import type { ExpenseView } from "@/hooks/useExpenses"
import { formatExpenseDay, formatExpenseMoney, WHOLE_BUSINESS } from "./expense-format"

interface ExpenseCardsProps {
  data: ExpenseView[]
  loading: boolean
  emptyMessage: string
  onEdit: (expense: ExpenseView) => void
}

export default function ExpenseCards({ data, loading, emptyMessage, onEdit }: ExpenseCardsProps) {
  if (!data.length) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground" aria-busy={loading}>
        {loading ? "Cargando gastos…" : emptyMessage}
      </p>
    )
  }
  return (
    <ul className="space-y-2" aria-busy={loading}>
      {data.map((expense) => (
        <li key={expense.id} data-testid="expense-card">
          <button
            type="button"
            className="w-full rounded-md border p-3 text-left active:bg-muted/50"
            aria-label={`Editar gasto de ${expense.category.name}`}
            onClick={() => onEdit(expense)}
          >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-medium">{expense.category.name}</p>
              <p className="text-xs text-muted-foreground">
                {formatExpenseDay(expense.expenseDate)} · {expense.paymentMethod.name}
              </p>
            </div>
            <p className="shrink-0 font-semibold tabular-nums">{formatExpenseMoney(expense.amount)}</p>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">{expense.store?.name ?? WHOLE_BUSINESS}</p>
          {expense.notes && <p className="mt-1 break-words text-sm">{expense.notes}</p>}
          </button>
        </li>
      ))}
    </ul>
  )
}
