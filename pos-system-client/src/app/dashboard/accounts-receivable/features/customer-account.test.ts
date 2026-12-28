import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  accountErrorTextOf,
  accountSubtitle,
  accountTitle,
  debtDueText,
  debtStateOf,
  debtSubtitle,
  noDebtsText,
  paymentDay,
  salesInStoresText,
  summaryBadges,
  WITHOUT_CUSTOMER_PATH,
  accountPathOf,
  paymentDebtLabel,
} from './customer-account';
import { formatPurchaseMoney as money } from '../../purchases/features/purchase-payments';

const marta = {
  id: 'c1',
  firstName: 'Marta',
  lastName: 'Gómez',
  document: '1047392115',
  documentType: 'CC',
  phone: '300 482 1937',
  isActive: true,
  createdAt: '2025-03-10T15:00:00.000Z',
};
const centro = { id: 's1', name: 'Tienda Centro' };

test('el título es el nombre y «Sin cliente» cuando no hay cliente', () => {
  assert.equal(accountTitle(marta), 'Marta Gómez');
  assert.equal(accountTitle(null), 'Sin cliente');
});

test('el subtítulo junta documento, teléfono y desde cuándo es cliente', () => {
  assert.equal(accountSubtitle(marta), 'CC 1047392115 · 300 482 1937 · Cliente desde 2025');
  assert.equal(accountSubtitle({ ...marta, document: null, documentType: null, phone: null }), 'Sin teléfono · Cliente desde 2025');
  assert.equal(accountSubtitle(null), 'Ventas viejas a crédito que se hicieron sin escoger cliente');
});

test('cuántas ventas y en cuántas tiendas, o en la tienda del administrador', () => {
  assert.equal(salesInStoresText({ salesCount: 3, storesCount: 2 }, null), '3 ventas en 2 tiendas');
  assert.equal(salesInStoresText({ salesCount: 1, storesCount: 1 }, null), '1 venta en 1 tienda');
  assert.equal(salesInStoresText({ salesCount: 2, storesCount: 1 }, centro), '2 ventas en Tienda Centro');
  assert.equal(salesInStoresText({ salesCount: 0, storesCount: 0 }, null), '');
  assert.equal(salesInStoresText({ salesCount: 0, openingBalancesCount: 1, storesCount: 1 }, null), '1 saldo inicial en 1 tienda');
  assert.equal(salesInStoresText({ salesCount: 2, openingBalancesCount: 1, storesCount: 2 }, null), '2 ventas y 1 saldo inicial en 2 tiendas');
});

test('las etiquetas del saldo: vencido y próximos 7 días solo si hay monto', () => {
  const summary = { overdue: 80_000, upcoming: { amount: 120_000 } };
  assert.deepEqual(summaryBadges(summary).map((badge) => badge.text), [`Vencido ${money(80_000)}`, `Próximos 7 días: ${money(120_000)}`]);
  assert.deepEqual(summaryBadges({ overdue: 80_000, upcoming: { amount: 0 } }).map((badge) => badge.text), [`Vencido ${money(80_000)}`]);
  assert.deepEqual(summaryBadges({ overdue: 120_000, upcoming: { amount: 0 } }, 80_000), [
    { text: `Vencido ${money(120_000)}`, tone: 'danger' },
    { text: `Perdido ${money(80_000)}`, tone: 'muted' },
  ]);
  assert.deepEqual(summaryBadges({ overdue: 0, upcoming: { amount: 0 } }, 0), []);
  assert.deepEqual(summaryBadges({ overdue: 0, upcoming: { amount: 0 } }), []);
});

test('el estado de cada venta', () => {
  assert.equal(debtStateOf('OVERDUE').label, 'Vencida');
  assert.equal(debtStateOf('UPCOMING').label, 'Vence pronto');
  assert.equal(debtStateOf('LATER').label, 'Al día');
  assert.equal(debtStateOf('UNDATED').label, 'Sin vencimiento');
});

test('el vencimiento y la línea de cada venta', () => {
  assert.equal(debtDueText({ dueDate: '2026-12-12' }), '12 dic 2026');
  assert.equal(debtDueText({ dueDate: null }), 'Sin vencimiento');
  assert.equal(debtSubtitle({ saleDate: '2026-11-28', store: centro }), 'Venta del 28 nov 2026 · Tienda Centro');
  assert.equal(debtSubtitle({ kind: 'OPENING_BALANCE', saleDate: '2026-12-20', store: centro }), 'Saldo inicial · Tienda Centro');
});

test('el día de un abono es el de Colombia, no el de UTC', () => {
  assert.equal(paymentDay('2026-12-05T16:00:00.000Z'), '5 dic 2026');
  assert.equal(paymentDay('2026-12-06T03:30:00.000Z'), '5 dic 2026');
});

test('el texto de una cuenta sin deudas dice la tienda del administrador', () => {
  assert.equal(noDebtsText(marta, null), 'Marta Gómez no te debe nada.');
  assert.equal(noDebtsText(marta, centro), 'Marta Gómez no te debe nada en Tienda Centro.');
  assert.equal(noDebtsText(null, null), 'No hay ventas sin cliente con saldo.');
});

test('la ruta de la cuenta: el id del cliente o sin-cliente', () => {
  assert.equal(accountPathOf(marta), '/dashboard/accounts-receivable/c1');
  assert.equal(accountPathOf(null), `/dashboard/accounts-receivable/${WITHOUT_CUSTOMER_PATH}`);
});

test('los textos de error', () => {
  assert.equal(accountErrorTextOf({ status: 404 }).title, 'No encontramos a ese cliente');
  assert.equal(accountErrorTextOf({ status: 422 }).title, 'No encontramos a ese cliente');
  assert.equal(accountErrorTextOf({ status: 403 }).title, 'No tienes una tienda asignada');
  assert.equal(accountErrorTextOf(new Error('x')).title, 'No se pudo cargar la cuenta');
});

test('un abono dice a qué se aplicó: la venta o el saldo inicial', () => {
  assert.equal(paymentDebtLabel({ sale: { saleNumber: 'V-0961' }, openingBalance: null, allocationId: null }), 'V-0961');
  assert.equal(paymentDebtLabel({ sale: null, openingBalance: { id: 'b1' }, allocationId: null }), 'Saldo inicial');
});

test('el abono de un reparto lo dice entre paréntesis, también en un saldo inicial', () => {
  const allocationId = '0198a3c4-7d11-7c0e-9a52-4f6b2d1e8a90';
  assert.equal(paymentDebtLabel({ sale: { saleNumber: 'V-0961' }, openingBalance: null, allocationId }), 'V-0961 (repartido)');
  assert.equal(paymentDebtLabel({ sale: null, openingBalance: { id: 'b1' }, allocationId }), 'Saldo inicial (repartido)');
});
