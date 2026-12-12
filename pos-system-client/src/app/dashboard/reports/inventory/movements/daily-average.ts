import type { DateRangeFilter, StockMovementData } from '@/interfaces/reports';
import { businessDayKey } from '@/lib/time';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const daysBetween = (first: Date, last: Date): number =>
  (Date.parse(businessDayKey(last)) - Date.parse(businessDayKey(first))) / MS_PER_DAY + 1;

function movementsSpan(movements: Pick<StockMovementData, 'date'>[]): DateRangeFilter | undefined {
  if (movements.length === 0) return undefined;
  const times = movements.map((movement) => new Date(movement.date).getTime());
  return {
    startDate: new Date(Math.min(...times)),
    endDate: new Date(Math.max(...times)),
  };
}

export function formatDailyAverage({
  totalMovements,
  dateRange,
  movements,
}: {
  totalMovements: number;
  dateRange: DateRangeFilter | undefined;
  movements: Pick<StockMovementData, 'date'>[];
}): string {
  const range = dateRange ?? movementsSpan(movements);
  if (!range || totalMovements === 0) return '0';

  const average = totalMovements / daysBetween(range.startDate, range.endDate);
  if (average >= 1) return String(Math.round(average));
  if (average < 0.1) return '<0,1';
  return average.toLocaleString('es-CO', { maximumFractionDigits: 1 });
}
