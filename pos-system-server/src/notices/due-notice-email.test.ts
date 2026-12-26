import { describe, expect, it } from 'vitest';
import type { DueNotice, DueNoticeItem } from '@pos/core/due-notice';
import { renderDueNoticeEmail } from './due-notice-email.js';

const WEB_URL = 'https://pos.ejemplo.test';
const UNSUBSCRIBE = 'https://pos.ejemplo.test/avisos/apagar?token=firmado.abc';

const item = (supplierName: string, purchaseNumber: string, dueDate: string, pending: number, kind: DueNoticeItem['kind'] = 'PURCHASE'): DueNoticeItem => ({
  supplierName,
  purchaseNumber,
  kind,
  dueDate,
  pending,
});

const example: DueNotice = {
  day: '2027-01-12',
  reasons: ['DUE_YESTERDAY'],
  installments: 5,
  overdue: {
    total: 1_480_000,
    count: 3,
    items: [
      item('Distribuidora La Sabana', 'C-0214', '2027-01-04', 600_000),
      item('Lácteos Pradera Verde', 'S-0003', '2027-01-09', 280_000, 'OPENING_BALANCE'),
      item('Distribuidora La Sabana', 'C-0214', '2027-01-11', 600_000),
    ],
    more: 0,
  },
  upcoming: {
    from: '2027-01-13',
    to: '2027-01-19',
    total: 1_100_000,
    count: 2,
    items: [item('Granja Alta S.A.S.', 'C-0230', '2027-01-15', 500_000), item('Distribuidora La Sabana', 'C-0214', '2027-01-18', 600_000)],
    more: 0,
  },
};

const render = (notice: DueNotice, organizationName = 'Comercializadora Andrés') =>
  renderDueNoticeEmail({ organizationName, notice, webUrl: WEB_URL, unsubscribeLink: UNSUBSCRIBE });

describe('correo del Aviso de vencimientos', () => {
  it('el asunto lleva el negocio y cuántas cuotas hay, sin montos', () => {
    expect(render(example).subject).toBe('Comercializadora Andrés: 3 cuotas vencidas y 2 por vencer');
    expect(render({ ...example, overdue: { ...example.overdue, count: 1 }, upcoming: { ...example.upcoming, count: 1 } }).subject).toBe(
      'Comercializadora Andrés: 1 cuota vencida y 1 por vencer',
    );
    expect(render({ ...example, overdue: { total: 0, count: 0, items: [], more: 0 } }).subject).toBe('Comercializadora Andrés: 2 cuotas por vencer');
    expect(render({ ...example, upcoming: { ...example.upcoming, total: 0, count: 0, items: [] } }).subject).toBe(
      'Comercializadora Andrés: 3 cuotas vencidas',
    );
    expect(render({ ...example, overdue: { ...example.overdue, total: 600_000, count: 1, items: [] }, upcoming: { ...example.upcoming, count: 0, items: [], total: 0 } }).subject).toBe(
      'Comercializadora Andrés: 1 cuota vencida',
    );
    expect(render(example).subject).not.toContain('$');
  });

  it('la versión en texto plano es la del Design', () => {
    expect(render(example).text).toBe(
      [
        'POS Ágil · Aviso de vencimientos · Comercializadora Andrés',
        '',
        'Buenos días. Esto es lo que Comercializadora Andrés tiene por pagar a sus proveedores hoy, martes 12 de enero.',
        '',
        'VENCIDO: $ 1.480.000 (3 cuotas, primero la más vieja)',
        '- Distribuidora La Sabana · Compra C-0214 · venció el 4 ene · $ 600.000',
        '- Lácteos Pradera Verde · Saldo inicial S-0003 · venció el 9 ene · $ 280.000',
        '- Distribuidora La Sabana · Compra C-0214 · venció el 11 ene · $ 600.000',
        '',
        'PRÓXIMOS 7 DÍAS: $ 1.100.000 (2 cuotas, del 13 al 19 de enero)',
        '- Granja Alta S.A.S. · Compra C-0230 · vence el vie 15 ene · $ 500.000',
        '- Distribuidora La Sabana · Compra C-0214 · vence el lun 18 ene · $ 600.000',
        '',
        `Ver cuentas por pagar: ${WEB_URL}/dashboard/accounts-payable`,
        '',
        '--',
        'Le llega este aviso porque es propietario de Comercializadora Andrés en POS Ágil. Las cifras son las de hoy a las 7:00 a. m.; si ya pagó algo después, no se ve aquí.',
        `Dejar de recibir este aviso: ${UNSUBSCRIBE}`,
      ].join('\n'),
    );
  });

  it('el HTML lleva el botón verde, el enlace para dejar de recibir y se adapta al celular', () => {
    const { html } = render(example);
    expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">');
    expect(html).toContain('max-width:600px');
    expect(html).toContain(`href="${WEB_URL}/dashboard/accounts-payable"`);
    expect(html).toContain('background:#15803d');
    expect(html).toContain('Ver cuentas por pagar');
    expect(html).toContain('Abre POS en la web. Si hace falta, le pide entrar.');
    expect(html).toContain(`href="${UNSUBSCRIBE}"`);
    expect(html).toContain('Dejar de recibir este aviso');
    expect(html).toContain('$ 1.480.000');
    expect(html).toContain('3 cuotas, primero la más vieja');
    expect(html).toContain('2 cuotas, del 13 al 19 de enero');
    expect(html).toContain('Compra C-0214 · venció el 4 ene');
    expect(html).toContain('Saldo inicial S-0003 · venció el 9 ene');
    expect(html).toContain('Compra C-0230 · vence el vie 15 ene');
    expect(html).toContain('Buenos días. Esto es lo que');
  });

  it('con más de 10 cuotas dice cuántas más hay en ese bloque', () => {
    const { text, html } = render({
      ...example,
      overdue: { ...example.overdue, total: 4_100_000, count: 13, more: 3 },
      upcoming: { ...example.upcoming, count: 12, more: 2 },
    });
    expect(text).toContain('VENCIDO: $ 4.100.000 (13 cuotas, primero la más vieja)');
    expect(text).toContain('Y 3 cuotas más vencidas. Véalas todas en Cuentas por pagar.');
    expect(text).toContain('Y 2 cuotas más por vencer. Véalas todas en Cuentas por pagar.');
    expect(html).toContain('Y 3 cuotas más vencidas. Véalas todas en Cuentas por pagar.');
    expect(render({ ...example, overdue: { ...example.overdue, more: 1 } }).text).toContain('Y 1 cuota más vencida. Véala en Cuentas por pagar.');
  });

  it('un bloque sin cuotas lo dice y los centavos se muestran', () => {
    const { text } = render({
      ...example,
      overdue: { total: 0, count: 0, items: [], more: 0 },
      upcoming: { ...example.upcoming, total: 1_150_500.5, count: 1, items: [item('Granja Alta S.A.S.', 'C-0230', '2027-01-15', 1_150_500.5)] },
    });
    expect(text).toContain('VENCIDO: $ 0 (sin cuotas vencidas)');
    expect(text).toContain('PRÓXIMOS 7 DÍAS: $ 1.150.500,50 (1 cuota, del 13 al 19 de enero)');
    expect(text).toContain('· $ 1.150.500,50');
  });

  it('una ventana que cruza de mes dice los dos meses', () => {
    const { text } = render({ ...example, day: '2027-01-27', upcoming: { ...example.upcoming, from: '2027-01-28', to: '2027-02-03' } });
    expect(text).toContain('del 28 de enero al 3 de febrero');
    expect(text).toContain('hoy, miércoles 27 de enero.');
  });

  it('escapa en el HTML los nombres que vienen del negocio', () => {
    const { html, text } = render(
      { ...example, overdue: { ...example.overdue, items: [item('<b>Sabana</b> & "Cía"', "COMP-'1'", '2027-01-04', 600_000)] } },
      'Tienda <script>alert(1)</script>',
    );
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>Sabana</b>');
    expect(html).toContain('Tienda &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;b&gt;Sabana&lt;/b&gt; &amp; &quot;Cía&quot;');
    expect(html).toContain('COMP-&#39;1&#39;');
    expect(text).toContain('- <b>Sabana</b> & "Cía" · Compra COMP-\'1\' · venció el 4 ene · $ 600.000');
  });
});
