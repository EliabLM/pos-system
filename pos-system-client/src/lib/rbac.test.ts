import test from 'node:test';
import assert from 'node:assert/strict';
import { hasRouteAccess } from './rbac';

test('Mi perfil lo abren el propietario y el administrador', () => {
  assert.equal(hasRouteAccess('OWNER', '/dashboard/profile'), true);
  assert.equal(hasRouteAccess('ADMIN', '/dashboard/profile'), true);
});

test('el administrador sigue sin entrar a lo que no es suyo', () => {
  assert.equal(hasRouteAccess('ADMIN', '/dashboard/accounts-payable'), false);
  assert.equal(hasRouteAccess('ADMIN', '/dashboard/loans'), false);
  assert.equal(hasRouteAccess('ADMIN', '/dashboard/loans/new'), false);
  assert.equal(hasRouteAccess('ADMIN', '/dashboard/profile-otro'), false);
});

test('Cuentas por cobrar la abren el propietario y el administrador', () => {
  assert.equal(hasRouteAccess('OWNER', '/dashboard/accounts-receivable'), true);
  assert.equal(hasRouteAccess('ADMIN', '/dashboard/accounts-receivable'), true);
});
