import { formatBusinessDateTime } from "@/lib/date-utils"

export const day = (value: string): string =>
  formatBusinessDateTime(value, "shortDay").replace(/\./g, "").replace(/ de /g, " ").replace(/^0/, "")

export const dayAndTime = (value: string): string => `${day(value)}, ${formatBusinessDateTime(value, "time")}`
