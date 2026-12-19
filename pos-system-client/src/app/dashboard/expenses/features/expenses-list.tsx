"use client"

import { useState } from "react"
import type { ExpenseView } from "@/actions/expense"
import { IconPlus } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { useExpenses } from "@/hooks/useExpenses"
import { businessDayKey } from "@/lib/time"
import { formatExpenseMoney } from "./expense-format"
import ExpensesTable from "./expenses-table"
import ExpenseCards from "./expense-cards"
import DeleteExpenseDialog from "./delete-expense-dialog"
import ExpenseDialog from "./expense-dialog"

export default function ExpensesList() {
  const [recording, setRecording] = useState(false)
  const [editing, setEditing] = useState<ExpenseView | null>(null)
  const [deleting, setDeleting] = useState<ExpenseView | null>(null)
  const today = businessDayKey(new Date())
  const { data, isLoading, isFetching, isError, error } = useExpenses({ from: today, to: today })
  const expenses = data?.data ?? []

  return (
    <div className="space-y-4 p-4 pt-6 md:p-8">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Gastos</CardTitle>
              <CardDescription>
                Lo que pagas por operar tu negocio. No pasa por la caja ni pide turno
              </CardDescription>
            </div>
            <Button onClick={() => setRecording(true)}>
              <IconPlus className="mr-2 h-4 w-4" />
              Registrar gasto
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-md border p-4" aria-live="polite">
            <p className="text-sm text-muted-foreground">Total de hoy</p>
            <p className="text-2xl font-semibold tabular-nums" data-testid="expenses-total">
              {data ? formatExpenseMoney(data.summary.total) : "—"}
            </p>
            {data && (
              <p className="text-xs text-muted-foreground">
                {data.summary.count === 1 ? "1 gasto" : `${data.summary.count} gastos`}
              </p>
            )}
          </div>
          {isError && (
            <p className="text-sm text-destructive" role="alert">
              {error instanceof Error ? error.message : "No se pudieron cargar los gastos"}
            </p>
          )}
          <div className="hidden md:block">
            <ExpensesTable
              data={expenses}
              loading={isLoading}
              refreshing={isFetching}
              onEdit={setEditing}
              onDelete={setDeleting}
            />
          </div>
          <div className="md:hidden">
            <ExpenseCards data={expenses} loading={isLoading} onEdit={setEditing} />
          </div>
        </CardContent>
      </Card>
      <ExpenseDialog open={recording} onOpenChange={setRecording} />
      <ExpenseDialog
        open={!!editing}
        expense={editing}
        onOpenChange={(open) => !open && setEditing(null)}
        onDelete={(expense) => {
          setEditing(null)
          setDeleting(expense)
        }}
      />
      <DeleteExpenseDialog expense={deleting} onOpenChange={(open) => !open && setDeleting(null)} />
    </div>
  )
}
