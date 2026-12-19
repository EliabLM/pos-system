import { rangeErrors } from "../../reports/components/report-range"

export interface ExpenseFilters {
  from: string
  to: string
  categoryId: string | undefined
  storeId: string | undefined
}

export const NO_STORE = "none"

const DAY = /^\d{4}-\d{2}-\d{2}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function parseExpenseFilters(params: URLSearchParams, today: string): ExpenseFilters {
  const from = params.get("from") ?? ""
  const to = params.get("to") ?? ""
  const range = DAY.test(from) && DAY.test(to) ? { from, to } : { from: today, to: today }
  const errors = rangeErrors(range, today)
  const valid = !errors.from && !errors.to ? range : { from: today, to: today }
  const category = params.get("category") ?? ""
  const store = params.get("store") ?? ""
  return {
    ...valid,
    categoryId: UUID.test(category) ? category : undefined,
    storeId: store === NO_STORE || UUID.test(store) ? store : undefined,
  }
}

export const hasActiveFilters = (filters: ExpenseFilters, today: string): boolean =>
  filters.from !== today || filters.to !== today || !!filters.categoryId || !!filters.storeId

export function expenseSearch(filters: ExpenseFilters, today: string): string {
  const params = new URLSearchParams()
  if (filters.from !== today || filters.to !== today) {
    params.set("from", filters.from)
    params.set("to", filters.to)
  }
  if (filters.categoryId) params.set("category", filters.categoryId)
  if (filters.storeId) params.set("store", filters.storeId)
  return params.toString()
}
