import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cancelledOnCloseNotice, pendingStatusLabel } from './pending-sale-status';

// #326: what the administrator reads of its venta pendiente de aprobación.
test('cada estado de la venta pendiente se lee en español', () => {
  assert.equal(pendingStatusLabel('PENDING'), 'Pendiente de aprobación');
  assert.equal(pendingStatusLabel('APPROVED'), 'Aprobada');
  assert.equal(pendingStatusLabel('REJECTED'), 'Rechazada por el propietario');
  assert.equal(pendingStatusLabel('CANCELLED'), 'Cancelada');
});

// #329: what the close of a shift says about the ones it cancelled.
test('el cierre avisa cuántas ventas pendientes canceló, y calla si no hubo', () => {
  assert.equal(cancelledOnCloseNotice(0), null);
  assert.equal(cancelledOnCloseNotice(1), 'Se canceló 1 venta pendiente de aprobación');
  assert.equal(cancelledOnCloseNotice(3), 'Se cancelaron 3 ventas pendientes de aprobación');
});
