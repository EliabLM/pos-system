import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiClientError } from '@pos/api-client';
import {
  SaleStockError,
  toCreateSaleRequest,
  toSaleListQuery,
  toSaleNotice,
  toUpdateSalePaymentRequest,
} from './sales';

const STORE = '11111111-1111-4111-8111-111111111111';
const SELLER = '22222222-2222-4222-8222-222222222222';
const PRODUCT = '33333333-3333-4333-8333-333333333333';
const UNIT = '44444444-4444-4444-8444-444444444444';
const CASH = '55555555-5555-4555-8555-555555555555';

test('una venta de contado de la web va a la API con su tienda, la unidad de cada línea y sus pagos', () => {
  const saleDate = new Date(2026, 11, 21, 9, 30);
  assert.deepEqual(
    toCreateSaleRequest({
      saleData: { storeId: STORE, sellerId: SELLER, customerId: null, status: 'PAID', saleDate, dueDate: null, notes: null },
      saleItems: [{ productId: PRODUCT, unitMeasureId: UNIT, quantity: 2, unitPrice: 2500 }],
      salePayments: [{ paymentMethodId: CASH, amount: 5000, reference: null, notes: null, paymentDate: new Date() }],
    }),
    {
      storeId: STORE,
      sellerId: SELLER,
      customerId: null,
      status: 'PAID',
      saleDate: saleDate.toISOString(),
      dueDate: null,
      notes: null,
      items: [{ productId: PRODUCT, unitMeasureId: UNIT, quantity: 2, unitPrice: 2500 }],
      payments: [{ paymentMethodId: CASH, amount: 5000, reference: null }],
    },
  );
});

test('una venta pendiente de la web es a crédito, con el día de vencimiento que se escogió', () => {
  const request = toCreateSaleRequest({
    saleData: { storeId: STORE, sellerId: SELLER, status: 'PENDING', dueDate: new Date(2027, 0, 15) },
    saleItems: [{ productId: PRODUCT, quantity: 1 }],
    approveWithoutStock: true,
  });
  assert.equal(request.status, 'CREDIT');
  assert.equal(request.dueDate, '2027-01-15');
  assert.deepEqual(request.payments, []);
  assert.equal(request.approveWithoutStock, true);
  assert.equal(request.saleDate, undefined);
});

test('los filtros de la lista de ventas se traducen a los de la API, de 50 en 50; Pendiente es a crédito', () => {
  assert.deepEqual(
    toSaleListQuery(
      {
        search: 'Ana',
        status: 'PENDING',
        storeId: STORE,
        customerId: SELLER,
        dateFrom: '2026-12-01',
        dateTo: '2026-12-21',
        minAmount: 1000,
        maxAmount: 50000,
      },
      'cursor-1',
    ),
    {
      search: 'Ana',
      status: 'CREDIT',
      storeId: STORE,
      customerId: SELLER,
      from: '2026-12-01',
      to: '2026-12-21',
      minTotal: 1000,
      maxTotal: 50000,
      cursor: 'cursor-1',
      limit: 50,
    },
  );
  assert.deepEqual(toSaleListQuery(undefined, undefined), { limit: 50 });
  assert.deepEqual(toSaleListQuery({ status: 'OVERDUE', search: '' }, undefined), { status: 'OVERDUE', limit: 50 });
});

test('corregir un abono manda monto, referencia, notas y fecha', () => {
  const paymentDate = new Date('2026-12-01T20:30:00.000Z');
  assert.deepEqual(toUpdateSalePaymentRequest({ amount: 3000, reference: 'TRF-9', notes: 'Tarde', paymentDate }), {
    amount: 3000,
    reference: 'TRF-9',
    notes: 'Tarde',
    paymentDate: '2026-12-01T20:30:00.000Z',
  });
  assert.deepEqual(toUpdateSalePaymentRequest({ amount: 3000, reference: null, notes: null }), {
    amount: 3000,
    reference: null,
    notes: null,
  });
});

const problem = (status: number, detail: string, extra: object = {}) =>
  new ApiClientError({ type: 'urn:pos-agil:problem:x', title: detail, status, detail, ...extra });

test('sin stock, el aviso trae lo que falta por producto', () => {
  const shortages = [{ productId: PRODUCT, productName: 'Arroz', requested: 5, available: 2 }];
  const notice = toSaleNotice(problem(409, 'No hay stock suficiente', { shortages }));
  assert.ok(notice instanceof SaleStockError);
  assert.equal(notice.message, 'No hay stock suficiente');
  assert.deepEqual(notice.shortages, shortages);
});

test('otro error de la API se ve con su mensaje en español; uno de red, con el aviso genérico de hoy', () => {
  const rule = toSaleNotice(problem(409, 'Este turno está en cierre'));
  assert.ok(!(rule instanceof SaleStockError));
  assert.equal(rule.message, 'Este turno está en cierre');
  assert.equal(
    toSaleNotice(new TypeError('Failed to fetch')).message,
    'Ha ocurrido un error inesperado, intente nuevamente o consulte con soporte.',
  );
});
