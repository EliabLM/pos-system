import { AUDIT_THEMES, type AuditTheme } from '@pos/core/audit';
import { businessDayKey } from '@/lib/time';

export const ASSISTANT = 'assistant';

export interface AuditScreenFilters {
  theme?: AuditTheme;
  who?: string;
  from?: string;
  to?: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const validDay = (value: string | null, today: string): string | undefined => {
  if (!value || !DAY.test(value) || value > today || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) return undefined;
  return value;
};

export function parseAuditFilters(params: URLSearchParams, today: string): AuditScreenFilters {
  const theme = AUDIT_THEMES.find((candidate) => candidate === params.get('theme'));
  const who = params.get('who');
  const from = validDay(params.get('from'), today);
  const to = validDay(params.get('to'), today);
  const reversed = from && to && to < from;
  return {
    ...(theme ? { theme } : {}),
    ...(who === ASSISTANT || (who && UUID.test(who)) ? { who } : {}),
    ...(from && !reversed ? { from } : {}),
    ...(to && !reversed ? { to } : {}),
  };
}

export const hasActiveAuditFilters = (filters: AuditScreenFilters): boolean => Object.keys(filters).length > 0;

export function auditSearch(filters: AuditScreenFilters): string {
  const params = new URLSearchParams();
  if (filters.theme) params.set('theme', filters.theme);
  if (filters.who) params.set('who', filters.who);
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  return params.toString();
}

export function auditApiFilters({ theme, who, from, to }: AuditScreenFilters) {
  return {
    ...(theme ? { theme } : {}),
    ...(who === ASSISTANT ? { channel: 'ASSISTANT' as const } : who ? { userId: who } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  };
}

export function groupByDay<Entry extends { createdAt: Date | string }>(entries: Entry[]): { day: string; entries: Entry[] }[] {
  const groups: { day: string; entries: Entry[] }[] = [];
  for (const entry of entries) {
    const day = businessDayKey(new Date(entry.createdAt));
    const last = groups.at(-1);
    if (last?.day === day) last.entries.push(entry);
    else groups.push({ day, entries: [entry] });
  }
  return groups;
}

const longDay = new Intl.DateTimeFormat('es-CO', {
  timeZone: 'UTC',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

export function dayHeading(day: string, today: string): string {
  if (day === today) return 'Hoy';
  const yesterday = businessDayKey(new Date(Date.parse(`${today}T12:00:00Z`) - 86_400_000));
  if (day === yesterday) return 'Ayer';
  return longDay.format(new Date(`${day}T12:00:00Z`));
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
