"use client"

import { useCallback, useMemo, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import type { ExpenseView } from "@/hooks/useExpenses"
import { IconPlus, IconTags } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { useExpenses } from "@/hooks/useExpenses"
import { businessDayKey } from "@/lib/time"
import { formatExpenseMoney } from "./expense-format"
import ExpensesTable from "./expenses-table"
import ExpenseCards from "./expense-cards"
import DeleteExpenseDialog from "./delete-expense-dialog"
import ExpenseDialog from "./expense-dialog"
import ExpenseCategoriesDialog from "./expense-categories-dialog"
import ExpenseFiltersBar from "./expense-filters-bar"
import { expenseSearch, hasActiveFilters, parseExpenseFilters, type ExpenseFilters } from "./expense-filters"

export default function ExpensesList() {
  const [recording, setRecording] = useState(false)
  const [managing, setManaging] = useState(false)
  const [editing, setEditing] = useState<ExpenseView | null>(null)
  const [deleting, setDeleting] = useState<ExpenseView | null>(null)
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const today = businessDayKey(new Date())
  const filters = useMemo(() => parseExpenseFilters(new URLSearchParams(searchParams.toString()), today), [searchParams, today])
  const filtered = hasActiveFilters(filters, today)
  const apply = useCallback(
    (next: ExpenseFilters) => {
      const search = expenseSearch(next, today)
      router.replace(search ? `${pathname}?${search}` : pathname, { scroll: false })
    },
    [router, pathname, today],
  )
  const { data, isLoading, isFetching, isError, error } = useExpenses(filters)
  const expenses = data?.data ?? []
  const emptyMessage = filtered ? "No hay gastos con estos filtros." : "No has registrado gastos hoy."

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
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setManaging(true)}>
                <IconTags className="mr-2 h-4 w-4" />
                Categorías
              </Button>
              <Button onClick={() => setRecording(true)}>
                <IconPlus className="mr-2 h-4 w-4" />
                Registrar gasto
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <ExpenseFiltersBar
            filters={filters}
            active={filtered}
            onChange={apply}
            onClear={() => apply({ from: today, to: today, categoryId: undefined, storeId: undefined })}
          />
          <div className="rounded-md border p-4" aria-live="polite">
            <p className="text-sm text-muted-foreground">{filtered ? "Total de lo filtrado" : "Total de hoy"}</p>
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
              emptyMessage={emptyMessage}
              onEdit={setEditing}
              onDelete={setDeleting}
            />
          </div>
          <div className="md:hidden">
            <ExpenseCards data={expenses} loading={isLoading} emptyMessage={emptyMessage} onEdit={setEditing} />
          </div>
        </CardContent>
      </Card>
      <ExpenseDialog open={recording} onOpenChange={setRecording} />
      <ExpenseCategoriesDialog open={managing} onOpenChange={setManaging} />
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
