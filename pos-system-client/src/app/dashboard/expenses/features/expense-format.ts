const money = new Intl.NumberFormat("es-CO", {
  style: "currency",
  currency: "COP",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
})

export const formatExpenseMoney = (value: number): string => money.format(value)

export const formatExpenseDay = (day: string): string => {
  const [year, month, date] = day.split("-")
  return `${date}/${month}/${year}`
}

export const WHOLE_BUSINESS = "Todo el negocio"
