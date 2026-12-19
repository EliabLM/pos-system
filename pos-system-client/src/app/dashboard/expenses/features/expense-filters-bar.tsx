"use client"

import { IconFilterOff } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useExpenseCategories } from "@/hooks/useExpenses"
import { useStores } from "@/hooks/useStores"
import { DateRangePicker } from "../../reports/components/date-range-picker"
import { daysToRange, rangeDays } from "../../reports/components/report-range"
import { NO_STORE, type ExpenseFilters } from "./expense-filters"

const ALL = "all"

export default function ExpenseFiltersBar({
  filters,
  active,
  onChange,
  onClear,
}: {
  filters: ExpenseFilters
  active: boolean
  onChange: (filters: ExpenseFilters) => void
  onClear: () => void
}) {
  const { data: categories } = useExpenseCategories("all")
  const { data: stores } = useStores(undefined, true)

  return (
    <div className="space-y-4 rounded-md border p-4" data-testid="expense-filters">
      <div className="space-y-2">
        <p className="text-sm font-medium">Período</p>
        <DateRangePicker
          value={daysToRange(filters)}
          onChange={(range) => onChange({ ...filters, ...rangeDays(range) })}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0 space-y-1">
          <Label htmlFor="expense-filter-category">Categoría</Label>
          <Select
            value={filters.categoryId ?? ALL}
            onValueChange={(value) => onChange({ ...filters, categoryId: value === ALL ? undefined : value })}
          >
            <SelectTrigger id="expense-filter-category" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todas las categorías</SelectItem>
              {categories?.map((category) => (
                <SelectItem key={category.id} value={category.id}>
                  {category.isActive ? category.name : `${category.name} (desactivada)`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-0 space-y-1">
          <Label htmlFor="expense-filter-store">Tienda</Label>
          <Select
            value={filters.storeId ?? ALL}
            onValueChange={(value) => onChange({ ...filters, storeId: value === ALL ? undefined : value })}
          >
            <SelectTrigger id="expense-filter-store" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todas las tiendas</SelectItem>
              <SelectItem value={NO_STORE}>Todo el negocio (sin tienda)</SelectItem>
              {stores?.map((store) => (
                <SelectItem key={store.id} value={store.id}>
                  {store.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      {active && (
        <Button type="button" variant="outline" size="sm" onClick={onClear}>
          <IconFilterOff className="mr-2 h-4 w-4" />
          Quitar filtros
        </Button>
      )}
    </div>
  )
}
