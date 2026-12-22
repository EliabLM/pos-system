import test from 'node:test';
import assert from 'node:assert/strict';
import { toPendingSaleRequest } from './pending-sales';

const STORE = '11111111-1111-4111-8111-111111111111';
const SELLER = '22222222-2222-4222-8222-222222222222';
const PRODUCT = '33333333-3333-4333-8333-333333333333';

test('la solicitud de aprobación lleva la venta sin fecha ni la marca de aprobar sin stock', () => {
  const request = toPendingSaleRequest({
    saleData: { storeId: STORE, sellerId: SELLER, status: 'PENDING', saleDate: new Date(2026, 11, 21), dueDate: new Date(2027, 0, 15) },
    saleItems: [{ productId: PRODUCT, quantity: 3 }],
    approveWithoutStock: true,
  });
  assert.equal(request.status, 'CREDIT');
  assert.equal(request.dueDate, '2027-01-15');
  assert.deepEqual(request.items, [{ productId: PRODUCT, unitMeasureId: undefined, quantity: 3, unitPrice: undefined }]);
  assert.equal('saleDate' in request, false);
  assert.equal('approveWithoutStock' in request, false);
});
