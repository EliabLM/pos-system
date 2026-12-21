import type { StockMovement, StockMovementDetail } from '@pos/dto-types';

import { dayKey, time } from '@/features/audit/format';
import { dayTitle, shortDay } from '@/features/expenses/format';

export type MovementType = StockMovement['type'];

export const KINDS = [
  {
    type: 'IN',
    label: 'Entrada',
    caption: 'Suma',
    help: 'Suma la cantidad al stock actual.',
    quantityLabel: 'Unidades que entran',
    saved: 'Entrada registrada',
  },
  {
    type: 'OUT',
    label: 'Salida',
    caption: 'Resta',
    help: 'Resta la cantidad del stock actual: mercancía dañada, vencida o consumida.',
    quantityLabel: 'Unidades que salen',
    saved: 'Salida registrada',
  },
  {
    type: 'ADJUSTMENT',
    label: 'Ajuste',
    caption: 'Lo contado',
    help: 'El stock queda en la cantidad que contaste.',
    quantityLabel: 'Cantidad contada',
    saved: 'Ajuste registrado',
  },
] as const satisfies readonly { type: MovementType; [text: string]: string }[];

export const TYPES: { value: MovementType; label: string }[] = KINDS.map(({ type, label }) => ({ value: type, label }));

export const typeLabel = (type: MovementType) => TYPES.find((option) => option.value === type)?.label ?? type;

export const changeOf = ({ previousStock, newStock }: StockMovement) => newStock - previousStock;

export const signed = (change: number) => (change > 0 ? `+${change}` : `${change}`);

export const units = (count: number) => (Math.abs(count) === 1 ? 'unidad' : 'unidades');

export const movementsCount = (count: number) => (count === 1 ? '1 movimiento' : `${count} movimientos`);

export const timeOf = (movement: StockMovement) => time.format(new Date(movement.createdAt));

export const momentOf = (movement: StockMovement) =>
  `${shortDay(dayKey(new Date(movement.createdAt)))}, ${timeOf(movement)}`;

export const referenceOf = ({ source, reference }: StockMovementDetail) => {
  if (!source) return reference ?? '—';
  return `${source.type === 'sale' ? 'Venta' : 'Compra'} ${source.number}`;
};

function headingOf(day: string, today: string): string {
  const yesterday = dayKey(new Date(Date.parse(`${today}T12:00:00Z`) - 86_400_000));
  const title = dayTitle(day, today);
  return day === yesterday ? `Ayer, ${title}` : title;
}

export function byDay(movements: StockMovement[], today: string) {
  const days: { day: string; title: string; data: StockMovement[] }[] = [];
  for (const movement of movements) {
    const day = dayKey(new Date(movement.createdAt));
    const last = days.at(-1);
    if (last?.day === day) last.data.push(movement);
    else days.push({ day, title: headingOf(day, today), data: [movement] });
  }
  return days;
}
