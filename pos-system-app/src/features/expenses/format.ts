const MONTHS = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];
const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

export const WHOLE_BUSINESS = 'Todo el negocio';

export const expenseMoney = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export const typedAmount = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 });

export const expensesCount = (count: number) => (count === 1 ? '1 gasto' : `${count} gastos`);

const partsOf = (day: string) => {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number);
  return { year, month, date, weekday: new Date(Date.UTC(year, month - 1, date)).getUTCDay() };
};

export const typedDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;

export function shortDay(day: string): string {
  const { year, month, date } = partsOf(day);
  return `${date} ${MONTHS[month - 1]?.slice(0, 3)} ${year}`;
}

export function dayTitle(day: string, today: string): string {
  const { year, month, date, weekday } = partsOf(day);
  const name = `${WEEKDAYS[weekday]} ${date} de ${MONTHS[month - 1]}`;
  if (day === today) return `Hoy, ${name}`;
  return year === partsOf(today).year ? name : `${name} de ${year}`;
}

export function rangeText({ from, to }: DayRange, today: string): string {
  if (from === to) return from === today ? `Hoy, ${shortDay(from)}` : shortDay(from);
  const start = from.slice(0, 4) === to.slice(0, 4) ? shortDay(from).slice(0, -5) : shortDay(from);
  return `${start} – ${shortDay(to)}`;
}

export interface DayRange {
  from: string;
  to: string;
}

export type Period = 'today' | 'week' | 'month' | 'lastMonth' | 'custom';

export const PERIODS: { value: Period; label: string }[] = [
  { value: 'today', label: 'Hoy' },
  { value: 'week', label: '7 días' },
  { value: 'month', label: 'Este mes' },
  { value: 'lastMonth', label: 'Mes pasado' },
  { value: 'custom', label: 'Rango' },
];

const shiftDay = (day: string, days: number) =>
  new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export function periodRange(period: Exclude<Period, 'custom'>, today: string): DayRange {
  if (period === 'today') return { from: today, to: today };
  if (period === 'week') return { from: shiftDay(today, -6), to: today };
  const monthStart = `${today.slice(0, 8)}01`;
  if (period === 'month') return { from: monthStart, to: today };
  const end = shiftDay(monthStart, -1);
  return { from: `${end.slice(0, 8)}01`, to: end };
}

const FIRST_DAY = '2000-01-01';

export function rangeErrors(
  { from, to }: { from: string | null; to: string | null },
  today: string,
): { from?: string; to?: string } {
  const errors: { from?: string; to?: string } = {};
  if (!from) errors.from = 'Elige la fecha inicial';
  else if (from < FIRST_DAY) errors.from = 'Escribe una fecha válida';
  if (!to) errors.to = 'Elige la fecha final';
  else if (to < FIRST_DAY) errors.to = 'Escribe una fecha válida';
  else if (to > today) errors.to = 'No puede ser posterior a hoy';
  else if (!errors.from && from && to < from) errors.to = 'No puede ser anterior a la fecha inicial';
  return errors;
}
