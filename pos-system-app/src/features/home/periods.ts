export type Period = 'day' | 'week' | 'month' | 'year';

export const PERIODS: { value: Period; label: string }[] = [
  { value: 'day', label: 'Hoy' },
  { value: 'week', label: 'Semana' },
  { value: 'month', label: 'Mes' },
  { value: 'year', label: 'Año' },
];

const WEEKDAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export function axisLabelOf(period: Period, key: string) {
  if (period === 'day') {
    const hour = Number(key.slice(11, 13));
    return `${hour % 12 === 0 ? 12 : hour % 12} ${hour < 12 ? 'a. m.' : 'p. m.'}`;
  }
  const [year = 0, month = 1, day = 1] = key.slice(0, 10).split('-').map(Number);
  if (period === 'year') return MONTHS[month - 1] ?? key;
  return `${WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]} ${day}`;
}

export const SALES_DESCRIPTION: Record<Period, string> = {
  day: 'Ventas de hoy por hora',
  week: 'Ventas de la semana por día',
  month: 'Ventas del mes por día',
  year: 'Ventas del año por mes',
};

export const TOP_DESCRIPTION: Record<Period, string> = {
  day: 'Los productos más vendidos de hoy',
  week: 'Los productos más vendidos esta semana',
  month: 'Los productos más vendidos este mes',
  year: 'Los productos más vendidos este año',
};

export const SALES_CHART_NAME: Record<Period, string> = {
  day: 'de hoy',
  week: 'de la semana',
  month: 'del mes',
  year: 'del año',
};
