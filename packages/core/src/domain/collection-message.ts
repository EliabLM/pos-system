import { addDaysToBusinessDay, businessDayKey } from './business-day.js';

export type CollectionWarningKind = 'SUNDAY' | 'HOLIDAY' | 'OUT_OF_HOURS' | 'ALREADY_OPENED';

export interface CollectionWarning {
  kind: CollectionWarningKind;
  title: string;
  detail: string;
}

const MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];
const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

const BOGOTA_OFFSET_MS = 5 * 60 * 60 * 1000;

const weekdayOf = (day: string): number => new Date(`${day}T00:00:00.000Z`).getUTCDay();

export function collectionDayLabel(day: string): string {
  const [, month, date] = day.split('-');
  return `${Number(date)} de ${MONTHS[Number(month) - 1]}`;
}

export function collectionPhoneOf(phone: string | null | undefined): string | null {
  if (!phone) return null;
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('0057')) digits = digits.slice(4);
  else if (digits.length === 12 && digits.startsWith('57')) digits = digits.slice(2);
  return /^3\d{9}$/.test(digits) ? `57${digits}` : null;
}

export function collectionPhoneLabel(wa: string): string {
  return `+57 ${wa.slice(2, 5)} ${wa.slice(5, 8)} ${wa.slice(8)}`;
}

function easterOf(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const date = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(date).padStart(2, '0')}`;
}

const toMonday = (day: string): string => addDaysToBusinessDay(day, (8 - weekdayOf(day)) % 7);

export function colombianHolidays(year: number): ReadonlyMap<string, string> {
  const fixed = (month: string, date: string, name: string): [string, string] => [`${year}-${month}-${date}`, name];
  const moved = (month: string, date: string, name: string): [string, string] => [toMonday(`${year}-${month}-${date}`), name];
  const easter = easterOf(year);
  const after = (days: number) => addDaysToBusinessDay(easter, days);
  const entries: [string, string][] = [
    fixed('01', '01', 'Año Nuevo'),
    moved('01', '06', 'Reyes Magos'),
    moved('03', '19', 'San José'),
    [after(-3), 'Jueves Santo'],
    [after(-2), 'Viernes Santo'],
    fixed('05', '01', 'Día del Trabajo'),
    [toMonday(after(39)), 'Ascensión del Señor'],
    [toMonday(after(60)), 'Corpus Christi'],
    [toMonday(after(68)), 'Sagrado Corazón'],
    moved('06', '29', 'San Pedro y San Pablo'),
    fixed('07', '20', 'Día de la Independencia'),
    fixed('08', '07', 'Batalla de Boyacá'),
    moved('08', '15', 'Asunción de la Virgen'),
    moved('10', '12', 'Día de la Raza'),
    moved('11', '01', 'Todos los Santos'),
    moved('11', '11', 'Independencia de Cartagena'),
    fixed('12', '08', 'Inmaculada Concepción'),
    fixed('12', '25', 'Navidad'),
  ];
  return new Map(entries.sort(([a], [b]) => a.localeCompare(b)));
}

function clockLabel(minutes: number): string {
  const hour = Math.floor(minutes / 60);
  const rest = String(minutes % 60).padStart(2, '0');
  return `${hour % 12 === 0 ? 12 : hour % 12}:${rest} ${hour < 12 ? 'a. m.' : 'p. m.'}`;
}

const minutesOfDay = (date: Date): number => {
  const local = new Date(date.getTime() - BOGOTA_OFFSET_MS);
  return local.getUTCHours() * 60 + local.getUTCMinutes();
};

const NO_SUNDAYS_DETAIL =
  'La ley de cobranza no permite cobrar domingos ni festivos. Puedes abrirlo y enviarlo el próximo día hábil.';
const HOURS_DETAIL =
  'La ley de cobranza (Ley 2300 de 2023) permite cobrar de lunes a viernes de 7:00 a. m. a 7:00 p. m. y los sábados de 8:00 a. m. a 3:00 p. m. Puedes abrirlo y enviarlo más tarde.';

export function collectionScheduleWarning(now: Date): CollectionWarning | null {
  const day = businessDayKey(now);
  const weekday = weekdayOf(day);
  if (weekday === 0) return { kind: 'SUNDAY', title: 'Hoy es domingo.', detail: NO_SUNDAYS_DETAIL };
  if (colombianHolidays(Number(day.slice(0, 4))).has(day)) {
    return { kind: 'HOLIDAY', title: `Hoy es festivo (${collectionDayLabel(day)}).`, detail: NO_SUNDAYS_DETAIL };
  }
  const minutes = minutesOfDay(now);
  const [from, to] = weekday === 6 ? [8 * 60, 15 * 60] : [7 * 60, 19 * 60];
  if (minutes >= from && minutes < to) return null;
  return { kind: 'OUT_OF_HOURS', title: `Es ${WEEKDAYS[weekday]}, ${clockLabel(minutes)}`, detail: HOURS_DETAIL };
}

export function collectionRepeatWarning(input: { firstName: string; openedAt: Date; openedBy: string }): CollectionWarning {
  return {
    kind: 'ALREADY_OPENED',
    title: `Hoy ya se abrió un mensaje para ${input.firstName}.`,
    detail: `A las ${clockLabel(minutesOfDay(input.openedAt))} (${input.openedBy}). La ley permite cobrar una vez al día.`,
  };
}

function pesos(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  const cents = Math.round(Math.abs(amount) * 100);
  const whole = Math.floor(cents / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const fraction = cents % 100;
  return `${sign}$${whole}${fraction === 0 ? '' : `,${String(fraction).padStart(2, '0')}`}`;
}

export interface CollectionMessageInput {
  business: string;
  firstName: string;
  balance: number;
  overdue: number;
  overdueSince: string | null;
  nextDue: string | null;
}

export function collectionMessageOf(input: CollectionMessageInput): string {
  const head = `Hola, ${input.firstName}. Le escribimos de ${input.business}. Tiene un saldo de ${pesos(input.balance)}`;
  if (input.overdue > 0 && input.overdueSince) {
    return `${head}; ${pesos(input.overdue)} están vencidos desde el ${collectionDayLabel(input.overdueSince)}.`;
  }
  if (input.nextDue) return `${head}; el próximo pago vence el ${collectionDayLabel(input.nextDue)}.`;
  return `${head}.`;
}

export function collectionLinkOf(wa: string, text: string): string {
  return `https://wa.me/${wa}?text=${encodeURIComponent(text)}`;
}
