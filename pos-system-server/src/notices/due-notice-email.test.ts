import { describe, expect, it } from 'vitest';
import type { DueNotice, DueNoticeItem } from '@pos/core/due-notice';
import type { DueLine, LoansDue } from '@pos/core/loan-due';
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

const line = (overrides: Partial<DueLine> & Pick<DueLine, 'loanId' | 'lender' | 'count' | 'amount' | 'firstDate' | 'lastDate'>): DueLine => ({
  frequency: 'DAILY',
  installmentAmount: null,
  ...overrides,
});

const efrain = (overrides: Partial<DueLine> = {}) =>
  line({
    loanId: 'l1',
    lender: 'Don Efraín Rojas',
    count: 8,
    amount: 160_000,
    installmentAmount: 20_000,
    firstDate: '2027-01-13',
    lastDate: '2027-01-20',
    ...overrides,
  });

const loans: LoansDue = {
  withPlan: 2,
  overdue: {
    amount: 1_020_000,
    count: 2,
    lines: [
      line({ loanId: 'b', lender: 'Banco del Valle', frequency: 'MONTHLY', count: 1, amount: 1_000_000, installmentAmount: 1_000_000, firstDate: '2027-01-10', lastDate: '2027-01-10' }),
      efrain({ count: 1, amount: 20_000, firstDate: '2027-01-11', lastDate: '2027-01-11' }),
    ],
  },
  today: { amount: 20_000, count: 1 },
  upcoming: { from: '2027-01-13', to: '2027-01-19', amount: 140_000, count: 7, lines: [efrain({ count: 7, amount: 140_000, lastDate: '2027-01-19' })] },
};

const withLoans = (notice: DueNotice = example, block: LoansDue = loans): DueNotice => ({ ...notice, installments: notice.installments + block.overdue.count + block.upcoming.count, loans: block });

describe('correo del Aviso de vencimientos con préstamos', () => {
  it('el asunto cuenta las cuotas de proveedores y de préstamos, sin montos', () => {
    expect(render(withLoans()).subject).toBe('Comercializadora Andrés: 5 cuotas vencidas y 9 por vencer');
    expect(render(withLoans()).subject).not.toContain('$');
  });

  it('un bloque de préstamos aparte, con su enlace, en texto plano', () => {
    expect(render(withLoans()).text).toBe(
      [
        'POS Ágil · Aviso de vencimientos · Comercializadora Andrés',
        '',
        'Buenos días. Esto es lo que Comercializadora Andrés tiene por pagar a sus proveedores y de sus préstamos hoy, martes 12 de enero.',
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
        'PRÉSTAMOS · VENCIDO: $ 1.020.000 (2 cuotas, primero la más vieja)',
        '- Banco del Valle · Cuota mensual · venció el 10 ene · $ 1.000.000',
        '- Don Efraín Rojas · Cuota diaria · venció el 11 ene · $ 20.000',
        '',
        'PRÉSTAMOS · PRÓXIMOS 7 DÍAS: $ 140.000 (7 cuotas, del 13 al 19 de enero)',
        '- Don Efraín Rojas · 7 cuotas diarias de $ 20.000 · del 13 al 19 ene · $ 140.000',
        '',
        `Ver cuentas por pagar: ${WEB_URL}/dashboard/accounts-payable`,
        `Ver préstamos: ${WEB_URL}/dashboard/loans`,
        '',
        '--',
        'Le llega este aviso porque es propietario de Comercializadora Andrés en POS Ágil. Las cifras son las de hoy a las 7:00 a. m.; si ya pagó algo después, no se ve aquí.',
        `Dejar de recibir este aviso: ${UNSUBSCRIBE}`,
      ].join('\n'),
    );
  });

  it('el HTML trae el bloque de préstamos y los dos enlaces', () => {
    const { html } = render(withLoans());
    expect(html).toContain('Préstamos · vencido');
    expect(html).toContain('Préstamos · próximos 7 días');
    expect(html).toContain('Don Efraín Rojas');
    expect(html).toContain('7 cuotas diarias de $ 20.000 · del 13 al 19 ene');
    expect(html).toContain('$ 1.020.000');
    expect(html).toContain(`href="${WEB_URL}/dashboard/loans"`);
    expect(html).toContain(`href="${WEB_URL}/dashboard/accounts-payable"`);
    expect(html).toContain('Ver préstamos');
    expect(html).toContain('Ver cuentas por pagar');
  });

  it('solo con préstamos no habla de proveedores', () => {
    const only = render({
      day: '2027-01-12',
      reasons: ['DUE_YESTERDAY'],
      installments: 9,
      overdue: { total: 0, count: 0, items: [], more: 0 },
      upcoming: { from: '2027-01-13', to: '2027-01-19', total: 0, count: 0, items: [], more: 0 },
      loans,
    });
    expect(only.subject).toBe('Comercializadora Andrés: 2 cuotas vencidas y 7 por vencer');
    expect(only.text).toContain('tiene por pagar de sus préstamos hoy, martes 12 de enero.');
    expect(only.text).not.toContain('proveedores');
    expect(only.text).not.toContain('Ver cuentas por pagar');
    expect(only.text).not.toContain('\nVENCIDO');
    expect(only.text).toContain(`Ver préstamos: ${WEB_URL}/dashboard/loans`);
    expect(only.html).not.toContain('accounts-payable');
  });

  it('un bloque de préstamos sin cuotas lo dice, con préstamos que se pagan semanal, quincenal o mensual', () => {
    const { text } = render(
      withLoans(example, {
        ...loans,
        overdue: { amount: 0, count: 0, lines: [] },
        upcoming: {
          from: '2027-01-13',
          to: '2027-01-19',
          amount: 550_000,
          count: 2,
          lines: [
            line({ loanId: 'w', lender: 'Doña Marta', frequency: 'WEEKLY', count: 1, amount: 250_000, installmentAmount: 250_000, firstDate: '2027-01-15', lastDate: '2027-01-15' }),
            line({ loanId: 'q', lender: 'Cooperativa', frequency: 'BIWEEKLY', count: 1, amount: 300_000, installmentAmount: 300_000, firstDate: '2027-01-18', lastDate: '2027-01-18' }),
          ],
        },
      }),
    );
    expect(text).toContain('PRÉSTAMOS · VENCIDO: $ 0 (sin cuotas vencidas)');
    expect(text).toContain('- Doña Marta · Cuota semanal · vence el vie 15 ene · $ 250.000');
    expect(text).toContain('- Cooperativa · Cuota quincenal · vence el lun 18 ene · $ 300.000');
  });

  it('una línea con cuotas de distinto valor no inventa el valor y el rango cruza de mes', () => {
    const { text } = render(
      withLoans(example, {
        ...loans,
        overdue: { amount: 55_000, count: 3, lines: [efrain({ count: 3, amount: 55_000, installmentAmount: null, firstDate: '2027-01-28', lastDate: '2027-02-03' })] },
      }),
    );
    expect(text).toContain('- Don Efraín Rojas · 3 cuotas diarias · del 28 ene al 3 feb · $ 55.000');
  });

  it('con más de 10 préstamos dice cuántos más hay', () => {
    const many = Array.from({ length: 12 }, (_, index) =>
      line({ loanId: `p${index}`, lender: `Prestamista ${index + 1}`, frequency: 'MONTHLY', count: 1, amount: 100_000, installmentAmount: 100_000, firstDate: '2027-01-10', lastDate: '2027-01-10' }),
    );
    const { text } = render(withLoans(example, { ...loans, overdue: { amount: 1_200_000, count: 12, lines: many } }));
    expect(text).toContain('PRÉSTAMOS · VENCIDO: $ 1.200.000 (12 cuotas, primero la más vieja)');
    expect(text).toContain('Prestamista 10');
    expect(text).not.toContain('Prestamista 11');
    expect(text).toContain('Y 2 préstamos más con cuotas vencidas. Véalos todos en Préstamos.');
  });

  it('lo vencido sale con la cuota más vieja primero, no la de más plata', () => {
    const bankLine = line({ loanId: 'b', lender: 'Banco del Valle', frequency: 'MONTHLY', count: 1, amount: 1_000_000, installmentAmount: 1_000_000, firstDate: '2027-01-11', lastDate: '2027-01-11' });
    const oldDaily = efrain({ count: 14, amount: 280_000, firstDate: '2026-12-29', lastDate: '2027-01-11' });
    const { text } = render(withLoans(example, { ...loans, overdue: { amount: 1_280_000, count: 15, lines: [bankLine, oldDaily] } }));
    expect(text.indexOf('Don Efraín Rojas · 14 cuotas')).toBeGreaterThan(-1);
    expect(text.indexOf('Don Efraín Rojas · 14 cuotas')).toBeLessThan(text.indexOf('Banco del Valle · Cuota mensual'));
  });

  it('con más de 10 préstamos vencidos el corte deja fuera los más recientes, no el más viejo', () => {
    const recent = Array.from({ length: 11 }, (_, index) =>
      line({ loanId: `r${index}`, lender: `Reciente ${index + 1}`, frequency: 'MONTHLY', count: 1, amount: 5_000_000, installmentAmount: 5_000_000, firstDate: '2027-01-11', lastDate: '2027-01-11' }),
    );
    const oldest = efrain({ lender: 'Viejo Chico', count: 5, amount: 100_000, firstDate: '2026-12-20', lastDate: '2026-12-24' });
    const { text } = render(withLoans(example, { ...loans, overdue: { amount: 55_100_000, count: 16, lines: [...recent, oldest] } }));
    expect(text).toContain('Viejo Chico · 5 cuotas diarias de $ 20.000 · del 20 al 24 dic');
    expect(text).not.toContain('Reciente 11');
    expect(text).toContain('Y 2 préstamos más con cuotas vencidas. Véalos todos en Préstamos.');
  });

  it('escapa en el HTML el nombre de quien prestó', () => {
    const { html } = render(withLoans(example, { ...loans, overdue: { amount: 20_000, count: 1, lines: [efrain({ lender: '<i>Efraín</i>', count: 1, amount: 20_000 })] } }));
    expect(html).not.toContain('<i>Efraín</i>');
    expect(html).toContain('&lt;i&gt;Efraín&lt;/i&gt;');
  });
});
