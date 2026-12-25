import { describe, expect, it } from 'vitest';
import type { DueNotice } from '@pos/core/due-notice';
import { renderDueNoticeEmail } from './due-notice-email.js';

const notice: DueNotice = {
  day: '2027-01-05',
  reasons: ['DUE_YESTERDAY'],
  installments: 1,
  overdue: {
    total: 600_000,
    count: 1,
    items: [{ supplierName: '<b>Sabana</b> & "Cía"', purchaseNumber: "COMP-'1'", kind: 'PURCHASE', dueDate: '2027-01-04', pending: 600_000 }],
    more: 0,
  },
  upcoming: { from: '2027-01-05', to: '2027-01-12', total: 0, count: 0, items: [], more: 0 },
};

describe('correo del Aviso de vencimientos', () => {
  it('escapa en el HTML los nombres que vienen del negocio', () => {
    const { html, text, subject } = renderDueNoticeEmail({
      organizationName: 'Tienda <script>alert(1)</script>',
      recipientName: 'Ana & "Pepe"',
      notice,
      webUrl: 'https://pos.ejemplo.test',
    });
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>Sabana</b>');
    expect(html).toContain('Tienda &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;b&gt;Sabana&lt;/b&gt; &amp; &quot;Cía&quot;');
    expect(html).toContain('COMP-&#39;1&#39;');
    expect(html).toContain('Ana &amp; &quot;Pepe&quot;');
    expect(text).toContain('- <b>Sabana</b> & "Cía", compra COMP-\'1\': falta $600.000, venció el 4 de enero de 2027');
    expect(subject).toBe('Tienda <script>alert(1)</script>: 1 cuota por pagar a proveedores');
  });
});
