import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pendingStatusLabel } from './pending-sale-status';

// #326: what the administrator reads of its venta pendiente de aprobación.
test('cada estado de la venta pendiente se lee en español', () => {
  assert.equal(pendingStatusLabel('PENDING'), 'Pendiente de aprobación');
  assert.equal(pendingStatusLabel('APPROVED'), 'Aprobada');
  assert.equal(pendingStatusLabel('REJECTED'), 'Rechazada por el propietario');
  assert.equal(pendingStatusLabel('CANCELLED'), 'Cancelada');
});
