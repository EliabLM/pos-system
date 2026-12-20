import type { AuditLogEntry } from '@pos/dto-types';

export type AuditTheme = NonNullable<AuditLogEntry['theme']>;

export const THEMES: { value: AuditTheme; label: string }[] = [
  { value: 'SALES', label: 'Ventas' },
  { value: 'CASH', label: 'Caja' },
  { value: 'INVENTORY', label: 'Inventario' },
  { value: 'PURCHASES', label: 'Compras' },
  { value: 'EXPENSES', label: 'Gastos' },
  { value: 'CATALOG', label: 'Catálogo' },
  { value: 'USERS', label: 'Usuarios' },
  { value: 'BUSINESS', label: 'Negocio' },
];

export const UNKNOWN_EVENT = 'Hizo un cambio';

const TIME_ZONE = 'America/Bogota';

const dayParts = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export const time = new Intl.DateTimeFormat('es-CO', { timeZone: TIME_ZONE, hour: 'numeric', minute: '2-digit' });

export const dateTime = new Intl.DateTimeFormat('es-CO', {
  timeZone: TIME_ZONE,
  dateStyle: 'long',
  timeStyle: 'short',
});

const longDay = new Intl.DateTimeFormat('es-CO', {
  timeZone: 'UTC',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

export const dayKey = (date: Date): string => dayParts.format(date);

export function dayHeading(day: string, today: string): string {
  if (day === today) return 'Hoy';
  const yesterday = dayKey(new Date(Date.parse(`${today}T12:00:00Z`) - 86_400_000));
  if (day === yesterday) return 'Ayer';
  return longDay.format(new Date(`${day}T12:00:00Z`));
}

export function groupByDay<Entry extends { createdAt: string }>(
  entries: Entry[],
): { day: string; entries: Entry[] }[] {
  const groups: { day: string; entries: Entry[] }[] = [];
  for (const entry of entries) {
    const day = dayKey(new Date(entry.createdAt));
    const last = groups.at(-1);
    if (last?.day === day) last.entries.push(entry);
    else groups.push({ day, entries: [entry] });
  }
  return groups;
}

interface Who {
  event: string | null;
  user: { id: string; name: string } | null;
  assistant: { name: string; domain: string | null } | null;
}

export function whoOf({ event, user, assistant }: Who): string {
  const person = user?.name ?? (event === 'auth.login_failed' ? 'Alguien sin sesión' : 'Persona eliminada');
  if (!assistant) return person;
  return `${person} · Asistente (${assistant.name}${assistant.domain ? `, ${assistant.domain}` : ''})`;
}

export const eventLabelOf = (entry: { eventLabel: string | null }): string => entry.eventLabel ?? UNKNOWN_EVENT;
