import { describe, expect, it } from 'vitest';
import {
  AUDIT_EVENTS,
  describeAuditEntry,
  EVENT_LABELS,
  UNKNOWN_EVENT_LABEL,
  type AuditEvent,
} from '@pos/core/audit-queries';
import { EXCEL_REPORT_CODES, EXCEL_REPORTS } from '@pos/core/report-export';

const LICORES = '0194c6a0-0000-7000-8000-000000000001';
const VINOS = '0194c6a0-0000-7000-8000-000000000002';
const CASA = '0194c6a0-0000-7000-8000-000000000003';

const describeWith = (event: AuditEvent, oldValues: object, newValues: object, names: [string, string][] = []) =>
  describeAuditEntry({
    event,
    targetName: 'Ron añejo',
    oldValues,
    newValues,
    names: new Map(names),
  });

describe('la Bitácora describe en español cada código (#602)', () => {
  it('todo código que se escribe tiene su nombre en español, y ninguno se lee «Hizo un cambio»', () => {
    for (const event of AUDIT_EVENTS) {
      expect(EVENT_LABELS[event], event).toMatch(/\S/);
      expect(EVENT_LABELS[event], event).not.toBe(UNKNOWN_EVENT_LABEL);
    }
  });

  it('todo código dice algo sobre lo hecho, salvo entrar y salir, que ya lo dicen todo', () => {
    const silent = AUDIT_EVENTS.filter((event) => describeWith(event, { name: 'B', amount: 1, notes: 'a' }, { name: 'A', amount: 2, notes: 'b' }) === '');

    expect(silent).toEqual(['auth.login', 'auth.logout']);
  });

  it('un cambio de nombre dice el antes y el después, no solo que cambió', () => {
    expect(describeWith('category.updated', { name: 'Gaseosas' }, { name: 'Bebidas' })).toBe(
      'Ron añejo: nombre Gaseosas → Bebidas',
    );
  });

  it('un cambio de categoría o de marca dice los nombres de hoy', () => {
    const description = describeWith(
      'product.updated',
      { categoryId: LICORES, brandId: null, minStock: 2 },
      { categoryId: VINOS, brandId: CASA, minStock: 5 },
      [
        [LICORES, 'Licores'],
        [VINOS, 'Vinos'],
        [CASA, 'Casa Sol'],
      ],
    );

    expect(description).toBe('Ron añejo: categoría Licores → Vinos, marca — → Casa Sol, stock mínimo 2 → 5');
  });

  it('un dato personal que cambió dice qué cambió, sin valores', () => {
    expect(describeWith('seller.updated', { name: '***' }, { name: '***' })).toBe('Ron añejo: nombre cambiado');
  });

  it('cuando no se encuentra lo afectado, un dato personal no sale como asteriscos', () => {
    const describeMissing = (event: AuditEvent, oldValues: object, newValues: object) =>
      describeAuditEntry({ event, targetName: null, oldValues, newValues, names: new Map() });

    expect(describeMissing('seller.updated', { name: '***' }, { name: '***' })).toBe('Dato personal: nombre cambiado');
    expect(describeMissing('seller.created', {}, { name: '***', isActive: true })).toBe('Dato personal');
    expect(describeMissing('seller.deleted', { name: '***' }, {})).toBe('Dato personal');
    expect(describeMissing('category.deleted', { name: 'Gaseosas' }, {})).toBe('Gaseosas');
  });

  it('activar y desactivar se lee como tal', () => {
    expect(describeWith('product.updated', { isActive: true }, { isActive: false })).toBe('Ron añejo: desactivado');
  });

  it('el motivo de un intento fallido y el reporte exportado tienen nombre en español', () => {
    const failures = {
      INVALID_CREDENTIALS: 'Clave equivocada',
      ACCESS_DENIED: 'Acceso negado: la cuenta, el negocio o la tienda no están activos',
      UNKNOWN_USER: 'Correo que no es de ninguna persona',
    };
    for (const [reason, label] of Object.entries(failures)) {
      expect(describeWith('auth.login_failed', {}, { reason })).toBe(label);
    }
    expect(describeWith('auth.login_failed', {}, { reason: 'OTRO' })).toBe('Intento fallido');
    expect(EXCEL_REPORT_CODES).toHaveLength(16);
    for (const report of EXCEL_REPORT_CODES) {
      const label = EXCEL_REPORTS[report].label;
      expect(label).not.toBe(report);
      expect(describeWith('report.exported', {}, { report, filters: {} })).toContain(label);
    }
  });
});

describe('la Bitácora nombra la compra de un pago o una rebaja (#803)', () => {
  const COMPRA = { purchaseNumber: 'COMP-20261201-0003', kind: 'PURCHASE', date: '2026-12-01' };
  const SALDO = { purchaseNumber: 'SALDO-20260501-0001', kind: 'OPENING_BALANCE', date: '2026-05-01' };
  const describePurchase = (event: AuditEvent, oldValues: object, newValues: object, purchase: typeof COMPRA | null) =>
    describeAuditEntry({ event, targetName: null, oldValues, newValues, names: new Map(), purchase }).replace(/\s/g, ' ');

  it('un pago modificado dice el número de la compra antes del cambio', () => {
    expect(describePurchase('supplier_payment.updated', { amount: 5000 }, { amount: 7000 }, COMPRA)).toBe(
      'COMP-20261201-0003 · monto $ 5.000 → $ 7.000',
    );
  });

  it('una rebaja modificada dice el número de la compra antes del cambio', () => {
    expect(describePurchase('supplier_discount.updated', { amount: 2000, reason: 'Merma' }, { amount: 3000, reason: 'Vencido' }, COMPRA)).toBe(
      'COMP-20261201-0003 · monto $ 2.000 → $ 3.000, motivo Merma → Vencido',
    );
  });

  it('en un saldo inicial dice Saldo inicial y su fecha, no el número SALDO', () => {
    expect(describePurchase('supplier_payment.updated', { amount: 5000 }, { amount: 7000 }, SALDO)).toBe(
      'Saldo inicial 2026-05-01 · monto $ 5.000 → $ 7.000',
    );
    expect(describePurchase('supplier_discount.updated', { amount: 2000 }, { amount: 3000 }, SALDO)).toBe(
      'Saldo inicial 2026-05-01 · monto $ 2.000 → $ 3.000',
    );
  });

  it('registrar y borrar un pago o una rebaja de un saldo inicial dicen Saldo inicial y su fecha', () => {
    const payment = { purchaseNumber: 'SALDO-20260501-0001', amount: 5000, paymentDate: '2026-12-02', paymentMethod: 'Efectivo' };
    expect(describePurchase('supplier_payment.created', {}, payment, SALDO)).toBe(
      'Saldo inicial 2026-05-01 por $ 5.000 · 2026-12-02 · Efectivo',
    );
    expect(describePurchase('supplier_payment.deleted', payment, {}, SALDO)).toBe(
      'Saldo inicial 2026-05-01 por $ 5.000 · 2026-12-02 · Efectivo',
    );
    const discount = { purchaseNumber: 'SALDO-20260501-0001', amount: 2000, reason: 'Merma' };
    expect(describePurchase('supplier_discount.created', {}, discount, SALDO)).toBe('Saldo inicial 2026-05-01 por $ 2.000 · Merma');
    expect(describePurchase('supplier_discount.deleted', discount, {}, SALDO)).toBe('Saldo inicial 2026-05-01 por $ 2.000 · Merma');
  });

  it('el plan de pagos de un saldo inicial también dice Saldo inicial', () => {
    const plan = { purchaseNumber: 'SALDO-20260501-0001', frequency: 'ONCE', firstDate: '2026-12-30' };
    expect(describePurchase('payment_plan.created', {}, plan, SALDO)).toBe('Saldo inicial 2026-05-01 · Una sola vez el 2026-12-30');
    expect(describePurchase('payment_plan.removed', plan, {}, SALDO)).toBe('Saldo inicial 2026-05-01');
  });

  it('si la compra ya no se encuentra, un pago registrado conserva el número guardado y uno modificado solo el cambio', () => {
    expect(describePurchase('supplier_payment.created', {}, { purchaseNumber: 'COMP-1', amount: 5000 }, null)).toMatch(/^COMP-1 por \$ 5\.000/);
    expect(describePurchase('supplier_payment.updated', { amount: 5000 }, { amount: 7000 }, null)).toBe('monto $ 5.000 → $ 7.000');
  });
});
