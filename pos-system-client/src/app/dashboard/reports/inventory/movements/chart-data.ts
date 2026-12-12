import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import type { StockMovementData } from '@/interfaces/reports';
import { parseLocalDateStart } from '@/lib/date-utils';
import { businessDayKey } from '@/lib/time';

export interface MovementsChartBar {
  date: string;
  entradas: number;
  salidas: number;
  ajustes: number;
}

export function buildMovementsChartData(
  movements: Pick<StockMovementData, 'date' | 'type' | 'quantity'>[]
): MovementsChartBar[] {
  const dateMap = new Map<string, { in: number; out: number; adjustment: number }>();

  for (const movement of movements) {
    const dateKey = businessDayKey(new Date(movement.date));
    const existing = dateMap.get(dateKey) || { in: 0, out: 0, adjustment: 0 };

    if (movement.type === 'IN') {
      existing.in += movement.quantity;
    } else if (movement.type === 'OUT') {
      existing.out += movement.quantity;
    } else {
      existing.adjustment += Math.abs(movement.quantity);
    }

    dateMap.set(dateKey, existing);
  }

  const days = Array.from(dateMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-30);
  const spansYears = new Set(days.map(([day]) => day.slice(0, 4))).size > 1;
  const labelFormat = spansYears ? 'dd MMM yyyy' : 'dd MMM';

  return days.map(([day, values]) => ({
    date: format(parseLocalDateStart(day), labelFormat, { locale: es }),
    entradas: values.in,
    salidas: values.out,
    ajustes: values.adjustment,
  }));
}
