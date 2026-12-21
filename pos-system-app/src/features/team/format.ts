import { shortDay } from '../expenses/format';
import { todayKey } from '../reports/report-range';

const UNITS = [
  { size: 365 * 24 * 60, one: 'año', many: 'años' },
  { size: 30 * 24 * 60, one: 'mes', many: 'meses' },
  { size: 7 * 24 * 60, one: 'semana', many: 'semanas' },
  { size: 24 * 60, one: 'día', many: 'días' },
  { size: 60, one: 'hora', many: 'horas' },
  { size: 1, one: 'minuto', many: 'minutos' },
];

export function lastAccessOf(lastLoginAt: string | null, now = new Date()) {
  if (!lastLoginAt) return 'Nunca entró';
  const minutes = Math.floor((now.getTime() - new Date(lastLoginAt).getTime()) / 60_000);
  const unit = UNITS.find(({ size }) => minutes >= size);
  if (!unit) return 'Último acceso ahora';
  const count = Math.floor(minutes / unit.size);
  return `Último acceso hace ${count} ${count === 1 ? unit.one : unit.many}`;
}

export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join('');

export const ROLE_LABELS = { OWNER: 'Propietario', ADMIN: 'Administrador' } as const;

export const expiryOf = (expiresAt: string) => `vence el ${shortDay(todayKey(new Date(expiresAt)))}`;
