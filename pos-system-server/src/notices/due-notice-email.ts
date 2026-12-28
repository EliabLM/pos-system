import type { DueNotice, DueNoticeBlock, DueNoticeItem } from '@pos/core/due-notice';
import type { DueLine, LoansDue } from '@pos/core/loan-due';
import type { ReceivableBlock, ReceivableLine, ReceivablesDue } from '@pos/core/receivables-due';

export const ACCOUNTS_PAYABLE_PATH = '/dashboard/accounts-payable';
export const LOANS_PATH = '/dashboard/loans';
export const ACCOUNTS_RECEIVABLE_PATH = '/dashboard/accounts-receivable';
const LOAN_BLOCK_LIMIT = 10;

export interface DueNoticeEmailInput {
  organizationName: string;
  notice: DueNotice;
  webUrl: string;
  unsubscribeLink: string;
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

interface Day {
  weekday: string;
  day: number;
  month: string;
}

function dayOf(value: string): Day {
  const date = new Date(`${value}T00:00:00.000Z`);
  return { weekday: WEEKDAYS[date.getUTCDay()]!, day: date.getUTCDate(), month: MONTHS[date.getUTCMonth()]! };
}

const short = (value: string, withWeekday: boolean) => {
  const { weekday, day, month } = dayOf(value);
  return `${withWeekday ? `${weekday.slice(0, 3)} ` : ''}${day} ${month.slice(0, 3)}`;
};

const longDay = (value: string) => {
  const { weekday, day, month } = dayOf(value);
  return `${weekday} ${day} de ${month}`;
};

function windowOf(from: string, to: string): string {
  const start = dayOf(from);
  const end = dayOf(to);
  return start.month === end.month
    ? `del ${start.day} al ${end.day} de ${end.month}`
    : `del ${start.day} de ${start.month} al ${end.day} de ${end.month}`;
}

function pesos(amount: number): string {
  const cents = Math.round(amount * 100) % 100 !== 0;
  const digits = cents ? 2 : 0;
  return `$ ${new Intl.NumberFormat('es-CO', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount)}`;
}

const installments = (count: number) => `${count} ${count === 1 ? 'cuota' : 'cuotas'}`;

export const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

interface Row {
  supplier: string;
  detail: string;
  amount: string;
  muted?: boolean;
}

interface Section {
  title: string;
  total: string;
  summary: string;
  rows: Row[];
  more: string | null;
  overdue: boolean;
}

const detailOf = (item: DueNoticeItem, overdue: boolean) =>
  `${item.kind === 'OPENING_BALANCE' ? 'Saldo inicial' : 'Compra'} ${item.purchaseNumber} · ${overdue ? 'venció' : 'vence'} el ${short(item.dueDate, !overdue)}`;

const moreOf = (count: number, overdue: boolean) => {
  if (count === 0) return null;
  const state = overdue ? 'vencida' : 'por vencer';
  return count === 1
    ? `Y 1 cuota más ${state}. Véala en Cuentas por pagar.`
    : `Y ${count} cuotas más ${overdue ? 'vencidas' : state}. Véalas todas en Cuentas por pagar.`;
};

function sectionOf(block: DueNoticeBlock, overdue: boolean, window: string): Section {
  const summary =
    block.count === 0
      ? overdue
        ? 'sin cuotas vencidas'
        : `sin cuotas por vencer, ${window}`
      : overdue
        ? `${installments(block.count)}, primero la más vieja`
        : `${installments(block.count)}, ${window}`;
  return {
    title: overdue ? 'Vencido' : 'Próximos 7 días',
    total: pesos(block.total),
    summary,
    rows: block.items.map((item) => ({ supplier: item.supplierName, detail: detailOf(item, overdue), amount: pesos(item.pending) })),
    more: moreOf(block.more, overdue),
    overdue,
  };
}

const customers = (count: number) => `${count} ${count === 1 ? 'cliente' : 'clientes'}`;

function customersPart(receivables: ReceivablesDue | null): string[] {
  if (!receivables) return [];
  if (receivables.overdue.customers > 0) return [`${customers(receivables.overdue.customers)} con pagos vencidos`];
  if (receivables.upcoming.customers > 0) return [`${customers(receivables.upcoming.customers)} por pagar esta semana`];
  return [];
}

const listOf = (parts: string[]) => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} y ${parts[parts.length - 1]}` : parts.join(''));

function subjectOf(organizationName: string, notice: DueNotice, receivables: ReceivablesDue | null): string {
  const overdueCount = notice.overdue.count + (notice.loans?.overdue.count ?? 0);
  const upcomingCount = notice.upcoming.count + (notice.loans?.upcoming.count ?? 0);
  const parts = [
    ...(overdueCount > 0 ? [`${installments(overdueCount)} ${overdueCount === 1 ? 'vencida' : 'vencidas'}`] : []),
    ...(upcomingCount > 0 ? [overdueCount > 0 ? `${upcomingCount} por vencer` : `${installments(upcomingCount)} por vencer`] : []),
    ...customersPart(receivables),
  ];
  return `${organizationName}: ${listOf(parts)}`;
}

const sales = (count: number) => `${count} ${count === 1 ? 'venta' : 'ventas'}`;

function receivableDetailOf(line: ReceivableLine, overdue: boolean): string {
  const date = short(line.oldestDueDate, !overdue);
  if (line.sales === 1) return `1 venta · ${overdue ? 'venció' : 'vence'} el ${date}`;
  return `${sales(line.sales)} · ${overdue ? 'la más vieja venció' : 'la primera vence'} el ${date}`;
}

function receivableMoreOf(count: number, overdue: boolean): string | null {
  if (count === 0) return null;
  const state = overdue ? 'vencidas' : 'por vencer';
  return count === 1
    ? `Y 1 cliente más con ventas ${state}. Véalo en Cuentas por cobrar.`
    : `Y ${count} clientes más con ventas ${state}. Véalos todos en Cuentas por cobrar.`;
}

function receivableSectionOf(block: ReceivableBlock, overdue: boolean, window: string): Section {
  const count = `${sales(block.sales)} de ${customers(block.customers)}`;
  return {
    title: overdue ? 'Vencido' : 'Próximos 7 días',
    total: pesos(block.total),
    summary: overdue ? `${count}, primero la deuda más vieja` : `${count}, ${window}`,
    rows: block.lines.map((line) => ({
      supplier: line.customerName ?? 'Sin cliente',
      detail: receivableDetailOf(line, overdue),
      amount: pesos(line.balance),
      muted: line.customerName === null,
    })),
    more: receivableMoreOf(block.more, overdue),
    overdue,
  };
}

const RECEIVABLES_TITLE = 'Por cobrar a clientes';
const RECEIVABLES_NOTE = 'Ventas a crédito con saldo, de todas sus tiendas. Una línea por cliente.';
const OWES_TITLE = 'Lo que usted debe';
const OWES_NOTE = 'A proveedores y prestamistas.';

const FREQUENCY: Record<DueLine['frequency'], { one: string; many: string }> = {
  DAILY: { one: 'diaria', many: 'diarias' },
  WEEKLY: { one: 'semanal', many: 'semanales' },
  BIWEEKLY: { one: 'quincenal', many: 'quincenales' },
  MONTHLY: { one: 'mensual', many: 'mensuales' },
};

function rangeOf(from: string, to: string): string {
  const start = dayOf(from);
  const end = dayOf(to);
  return start.month === end.month
    ? `del ${start.day} al ${end.day} ${end.month.slice(0, 3)}`
    : `del ${start.day} ${start.month.slice(0, 3)} al ${end.day} ${end.month.slice(0, 3)}`;
}

function loanDetailOf(line: DueLine, overdue: boolean): string {
  const frequency = FREQUENCY[line.frequency];
  if (line.count === 1) {
    return `Cuota ${frequency.one} · ${overdue ? 'venció' : 'vence'} el ${short(line.firstDate, !overdue)}`;
  }
  const amount = line.installmentAmount === null ? '' : ` de ${pesos(line.installmentAmount)}`;
  return `${line.count} cuotas ${frequency.many}${amount} · ${rangeOf(line.firstDate, line.lastDate)}`;
}

function loanMoreOf(count: number, overdue: boolean): string | null {
  if (count === 0) return null;
  const state = overdue ? 'vencidas' : 'por vencer';
  return count === 1
    ? `Y 1 préstamo más con cuotas ${state}. Véalo en Préstamos.`
    : `Y ${count} préstamos más con cuotas ${state}. Véalos todos en Préstamos.`;
}

const byOldest = (a: DueLine, b: DueLine) => a.firstDate.localeCompare(b.firstDate);

function loanSectionOf(block: LoansDue['overdue'], overdue: boolean, window: string): Section {
  const lines = overdue ? [...block.lines].sort(byOldest) : block.lines;
  const base = sectionOf({ total: block.amount, count: block.count, items: [], more: 0 }, overdue, window);
  return {
    ...base,
    title: `Préstamos · ${overdue ? 'vencido' : 'próximos 7 días'}`,
    rows: lines.slice(0, LOAN_BLOCK_LIMIT).map((line) => ({
      supplier: line.lender,
      detail: loanDetailOf(line, overdue),
      amount: pesos(line.amount),
    })),
    more: loanMoreOf(Math.max(block.lines.length - LOAN_BLOCK_LIMIT, 0), overdue),
  };
}

function sectionText(section: Section): string[] {
  return [
    `${section.title.toUpperCase()}: ${section.total} (${section.summary})`,
    ...section.rows.map((row) => `- ${row.supplier} · ${row.detail} · ${row.amount}`),
    ...(section.more ? [section.more] : []),
  ];
}

const RED = '#b91c1c';
const INK = '#18181b';
const MUTED = '#52525b';
const LINE = '#e4e4e7';
const GREEN = '#15803d';

const DARK_STYLE = [
  '@media (prefers-color-scheme: dark) {',
  '.bg-page{background:#18181b !important}',
  '.bg-card{background:#27272a !important;border-color:#3f3f46 !important}',
  '.ink{color:#fafafa !important}',
  '.muted{color:#a1a1aa !important}',
  '.red{color:#f87171 !important}',
  '.line{border-color:#3f3f46 !important}',
  '.btn{background:#22c55e !important;color:#052e16 !important}',
  '.btn-outline{border-color:#22c55e !important;color:#22c55e !important}',
  '.logo{background:#22c55e !important}',
  '.rule{border-color:#22c55e !important}',
  '}',
].join('');

function rowHtml(row: Row, overdue: boolean): string {
  const name = row.muted ? `font-size:15px;font-weight:bold;color:${MUTED}` : `font-size:15px;font-weight:bold;color:${INK}`;
  const nameClass = row.muted ? 'muted' : 'ink';
  return [
    `<tr><td class="line" style="padding:12px 0;border-top:1px solid ${LINE}">`,
    `<div class="${nameClass}" style="${name}">${escapeHtml(row.supplier)}</div>`,
    `<div class="muted" style="font-size:13px;color:${MUTED}">${escapeHtml(row.detail)}</div>`,
    `</td><td align="right" valign="top" class="line ${overdue ? 'red' : 'ink'}" style="padding:12px 0 12px 12px;border-top:1px solid ${LINE};white-space:nowrap;font-size:15px;font-weight:bold;color:${overdue ? RED : INK}">${escapeHtml(row.amount)}</td></tr>`,
  ].join('');
}

function sectionHtml(section: Section): string {
  return [
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 28px">',
    `<tr><td style="padding:0 0 8px"><div class="${section.overdue ? 'red' : 'muted'}" style="font-size:13px;font-weight:bold;letter-spacing:.04em;text-transform:uppercase;color:${section.overdue ? RED : MUTED}">${escapeHtml(section.title)}</div>`,
    `<div class="muted" style="font-size:13px;color:${MUTED}">${escapeHtml(section.summary.charAt(0).toUpperCase() + section.summary.slice(1))}</div></td>`,
    `<td align="right" valign="top" class="${section.overdue ? 'red' : 'ink'}" style="padding:0 0 8px 12px;white-space:nowrap;font-size:22px;font-weight:bold;color:${section.overdue ? RED : INK}">${escapeHtml(section.total)}</td></tr>`,
    ...section.rows.map((row) => rowHtml(row, section.overdue)),
    section.more
      ? `<tr><td colspan="2" class="line muted" style="padding:12px 0 0;border-top:1px solid ${LINE};font-size:14px;color:${MUTED}">${escapeHtml(section.more)}</td></tr>`
      : '',
    '</table>',
  ].join('');
}

function headingHtml(title: string, note: string): string {
  return [
    `<div class="rule" style="margin:0 0 16px;padding:0 0 0 12px;border-left:4px solid ${GREEN}">`,
    `<div class="ink" style="font-size:19px;font-weight:bold;color:${INK}">${escapeHtml(title)}</div>`,
    `<div class="muted" style="font-size:13px;color:${MUTED}">${escapeHtml(note)}</div></div>`,
  ].join('');
}

const BUTTON = 'display:block;padding:14px 20px;text-align:center;font-weight:bold;text-decoration:none;border-radius:8px';

interface Link {
  label: string;
  href: string;
}

function buttonHtml(link: Link, primary: boolean): string {
  const style = primary ? `${BUTTON};background:${GREEN};color:#ffffff` : `${BUTTON};margin-top:10px;border:2px solid ${GREEN};color:${GREEN}`;
  return `<a href="${escapeHtml(link.href)}" class="${primary ? 'btn' : 'btn-outline'}" style="${style}">${escapeHtml(link.label)}</a>`;
}

const hint = (text: string) => `<p class="muted" style="margin:10px 0 24px;text-align:center;font-size:13px;color:${MUTED}">${escapeHtml(text)}</p>`;

export function renderDueNoticeEmail({ organizationName, notice, webUrl, unsubscribeLink }: DueNoticeEmailInput): RenderedEmail {
  const payableLink = new URL(ACCOUNTS_PAYABLE_PATH, webUrl).toString();
  const loansLink = new URL(LOANS_PATH, webUrl).toString();
  const loans = notice.loans && notice.loans.overdue.count + notice.loans.upcoming.count > 0 ? notice.loans : null;
  const receivables =
    notice.receivables && notice.receivables.overdue.customers + notice.receivables.upcoming.customers > 0 ? notice.receivables : null;
  const hasSuppliers = notice.overdue.count + notice.upcoming.count > 0 || (loans === null && receivables === null);
  const owes = hasSuppliers || loans !== null;
  const owed = hasSuppliers ? (loans ? 'a sus proveedores y de sus préstamos' : 'a sus proveedores') : 'de sus préstamos';
  const lead = !receivables
    ? `Buenos días. Esto es lo que ${organizationName} tiene por pagar ${owed} hoy, `
    : owes
      ? `Buenos días. Esto es lo que ${organizationName} debe y lo que le deben sus clientes hoy, `
      : `Buenos días. Esto es lo que le deben sus clientes a ${organizationName} hoy, `;
  const today = `${longDay(notice.day)}.`;
  const reason = `Le llega este aviso porque es propietario de ${organizationName} en POS Ágil.`;
  const hours = receivables
    ? 'Las cifras son las de hoy a las 7:00 a. m.; si ya pagó o le pagaron algo después, no se ve aquí. No incluye teléfonos ni documentos de sus clientes.'
    : 'Las cifras son las de hoy a las 7:00 a. m.; si ya pagó algo después, no se ve aquí.';
  const window = windowOf(notice.upcoming.from, notice.upcoming.to);
  const sections = [
    ...(hasSuppliers ? [sectionOf(notice.overdue, true, window), sectionOf(notice.upcoming, false, window)] : []),
    ...(loans ? [loanSectionOf(loans.overdue, true, window), loanSectionOf(loans.upcoming, false, window)] : []),
  ];
  const receivableSections = receivables
    ? [
        ...(receivables.overdue.customers > 0 ? [receivableSectionOf(receivables.overdue, true, window)] : []),
        ...(receivables.upcoming.customers > 0
          ? [receivableSectionOf(receivables.upcoming, false, windowOf(receivables.upcoming.from, receivables.upcoming.to))]
          : []),
      ]
    : [];
  const payableLinks: Link[] = [
    ...(hasSuppliers ? [{ label: 'Ver cuentas por pagar', href: payableLink }] : []),
    ...(loans ? [{ label: 'Ver préstamos', href: loansLink }] : []),
  ];
  const receivableLinks: Link[] =
    receivables && receivables.overdue.customers > 0
      ? [{ label: 'Ver cuentas por cobrar', href: new URL(ACCOUNTS_RECEIVABLE_PATH, webUrl).toString() }]
      : [];
  const linesOf = (links: Link[]) => links.map((link) => `${link.label}: ${link.href}`);
  const joined = (parts: string[][]) => parts.flatMap((part, index) => (index > 0 ? ['', ...part] : part));

  const owesText = [
    ...(receivables ? ['== LO QUE USTED DEBE ==', OWES_NOTE, ''] : []),
    ...joined(sections.map(sectionText)),
    ...(payableLinks.length > 0 ? ['', ...linesOf(payableLinks)] : []),
  ];
  const owedText = [
    '== POR COBRAR A CLIENTES ==',
    RECEIVABLES_NOTE,
    '',
    ...joined(receivableSections.map(sectionText)),
    ...(receivableLinks.length > 0 ? ['', ...linesOf(receivableLinks)] : []),
  ];
  const text = [
    [`POS Ágil · Aviso de vencimientos · ${organizationName}`],
    [`${lead}${today}`],
    ...(owes ? [owesText] : []),
    ...(receivables ? [owedText] : []),
    ['--', `${reason} ${hours}`, `Dejar de recibir este aviso: ${unsubscribeLink}`],
  ]
    .map((part) => part.join('\n'))
    .join('\n\n');

  const owesHtml = owes
    ? [
        ...(receivables ? [headingHtml(OWES_TITLE, OWES_NOTE)] : []),
        ...sections.map(sectionHtml),
        ...payableLinks.map((link, index) => buttonHtml(link, index === 0)),
        hint('Abre POS en la web. Si hace falta, le pide entrar.'),
      ]
    : [];
  const owedHtml = receivables
    ? [
        ...(owes ? [`<div class="line" style="margin:0 0 28px;border-top:1px solid ${LINE};height:1px;line-height:1px">&nbsp;</div>`] : []),
        headingHtml(RECEIVABLES_TITLE, RECEIVABLES_NOTE),
        ...receivableSections.map(sectionHtml),
        ...receivableLinks.flatMap((link) => [buttonHtml(link, true), hint('Abre Cuentas por cobrar en la web.')]),
      ]
    : [];

  const html = [
    '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">',
    `<style>${DARK_STYLE}</style>`,
    `<title>${escapeHtml(`Aviso de vencimientos · ${organizationName}`)}</title></head>`,
    `<body class="bg-page" style="margin:0;padding:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:${INK}">`,
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${escapeHtml(`${lead}${today}`)}</div>`,
    '<div style="padding:16px">',
    `<div class="bg-card line ink" style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid ${LINE};border-radius:12px;overflow:hidden">`,
    '<div style="padding:24px 28px 8px">',
    `<p class="ink" style="margin:0 0 20px;font-size:15px;font-weight:bold"><span class="logo" style="display:inline-block;width:22px;height:22px;margin-right:8px;vertical-align:middle;background:${GREEN};border-radius:6px"></span><span style="vertical-align:middle">POS Ágil</span></p>`,
    `<p class="ink" style="margin:0 0 28px;font-size:17px">${escapeHtml(lead)}<strong>${escapeHtml(today.slice(0, -1))}</strong>.</p>`,
    ...owesHtml,
    ...owedHtml,
    '</div>',
    `<div class="line muted" style="padding:16px 28px 20px;border-top:1px solid ${LINE};font-size:12px;line-height:1.5;color:${MUTED}">`,
    `${escapeHtml(reason)} ${escapeHtml(hours)}<br>`,
    `<a href="${escapeHtml(unsubscribeLink)}" class="muted" style="color:${MUTED};text-decoration:underline">Dejar de recibir este aviso</a>`,
    '</div></div></div></body></html>',
  ].join('');

  return { subject: subjectOf(organizationName, notice, receivables), text, html };
}
