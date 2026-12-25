import type { DueNotice, DueNoticeBlock, DueNoticeItem } from '@pos/core/due-notice';

export const ACCOUNTS_PAYABLE_PATH = '/dashboard/accounts-payable';

export interface DueNoticeEmailInput {
  organizationName: string;
  recipientName: string;
  notice: DueNotice;
  webUrl: string;
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

const longDate = new Intl.DateTimeFormat('es-CO', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });

const dateOf = (day: string) => longDate.format(new Date(`${day}T00:00:00.000Z`));

function pesos(amount: number): string {
  const cents = Math.round(amount * 100) % 100 !== 0;
  const digits = cents ? 2 : 0;
  return `$${new Intl.NumberFormat('es-CO', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount)}`;
}

const installments = (count: number) => `${count} ${count === 1 ? 'cuota' : 'cuotas'}`;

const itemLine = (item: DueNoticeItem, overdue: boolean) =>
  `${item.supplierName}, ${item.kind === 'OPENING_BALANCE' ? 'saldo inicial' : 'compra'} ${item.purchaseNumber}: falta ${pesos(item.pending)}, ${overdue ? 'venció' : 'vence'} el ${dateOf(item.dueDate)}`;

interface Section {
  heading: string;
  empty: string | null;
  lines: string[];
  more: string | null;
}

function sectionOf(title: string, block: DueNoticeBlock, overdue: boolean, empty: string): Section {
  return {
    heading: block.count === 0 ? `${title}: $0` : `${title}: ${pesos(block.total)} (${installments(block.count)})`,
    empty: block.count === 0 ? empty : null,
    lines: block.items.map((item) => itemLine(item, overdue)),
    more: block.more > 0 ? `Y ${installments(block.more)} más.` : null,
  };
}

export const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function sectionText(section: Section): string[] {
  return [
    section.heading,
    ...(section.empty ? [section.empty] : []),
    ...section.lines.map((line) => `- ${line}`),
    ...(section.more ? [section.more] : []),
  ];
}

function sectionHtml(section: Section): string {
  const list = section.lines.length
    ? `<ul style="margin:0 0 8px;padding-left:20px">${section.lines.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>`
    : '';
  return [
    `<h2 style="font-size:16px;margin:24px 0 8px">${escapeHtml(section.heading)}</h2>`,
    section.empty ? `<p style="margin:0 0 8px">${escapeHtml(section.empty)}</p>` : '',
    list,
    section.more ? `<p style="margin:0 0 8px">${escapeHtml(section.more)}</p>` : '',
  ].join('');
}

export function renderDueNoticeEmail({ organizationName, recipientName, notice, webUrl }: DueNoticeEmailInput): RenderedEmail {
  const link = new URL(ACCOUNTS_PAYABLE_PATH, webUrl).toString();
  const title = `Aviso de vencimientos de ${organizationName}`;
  const greeting = `Buenos días, ${recipientName}. Estas son las cuotas que su negocio debe a sus proveedores.`;
  const footer = `Recibe este correo porque es propietario de ${organizationName} en POS Ágil.`;
  const sections = [
    sectionOf('Vencido', notice.overdue, true, 'No tiene cuotas vencidas.'),
    sectionOf(`Próximos 7 días, hasta el ${dateOf(notice.upcoming.to)}`, notice.upcoming, false, 'No tiene cuotas por vencer en estos días.'),
  ];

  const text = [
    title,
    '',
    greeting,
    '',
    ...sectionText(sections[0]!),
    '',
    ...sectionText(sections[1]!),
    '',
    `Ver Cuentas por pagar: ${link}`,
    '',
    footer,
  ].join('\n');

  const html = [
    '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>',
    '<body style="margin:0;padding:16px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1f2937">',
    '<div style="max-width:560px;margin:0 auto">',
    `<h1 style="font-size:20px;margin:0 0 16px">${escapeHtml(title)}</h1>`,
    `<p style="margin:0 0 8px">${escapeHtml(greeting)}</p>`,
    ...sections.map(sectionHtml),
    `<p style="margin:24px 0"><a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 20px;background:#1f2937;color:#ffffff;text-decoration:none;border-radius:6px">Ver Cuentas por pagar</a></p>`,
    `<p style="margin:0;font-size:13px;color:#6b7280">${escapeHtml(footer)}</p>`,
    '</div></body></html>',
  ].join('');

  return { subject: `${organizationName}: ${installments(notice.installments)} por pagar a proveedores`, text, html };
}
