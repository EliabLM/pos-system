import test from 'node:test';
import assert from 'node:assert/strict';
import { newestFirst, toUserStatus, toWebUser } from './team';

const member = {
  id: 'u1',
  name: 'Ana Pérez',
  email: 'ana@pos.test',
  role: 'ADMIN' as const,
  status: 'ACTIVE' as const,
  emailVerified: true,
  store: { id: 's1', name: 'Central' },
  lastLoginAt: '2026-12-20T15:00:00.000Z',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-02T10:00:00.000Z',
  passwordChangedAt: null,
};

test('toWebUser: la persona de la API con las fechas, el estado y la tienda que usa la pantalla', () => {
  const user = toWebUser(member);

  assert.equal(user.isActive, true);
  assert.equal(user.isDeleted, false);
  assert.equal(user.storeId, 's1');
  assert.deepEqual(user.store, { id: 's1', name: 'Central' });
  assert.equal(user.lastLoginAt?.toISOString(), member.lastLoginAt);
  assert.equal(user.passwordChangedAt, null);
  assert.equal(user.createdAt.toISOString(), member.createdAt);
});

test('toWebUser: desactivada y dada de baja no están activas, y sin tienda no hay storeId', () => {
  const inactive = toWebUser({ ...member, status: 'INACTIVE', store: null, lastLoginAt: null });
  assert.deepEqual([inactive.isActive, inactive.isDeleted, inactive.storeId, inactive.lastLoginAt], [false, false, null, null]);
  const removed = toWebUser({ ...member, status: 'DELETED' });
  assert.deepEqual([removed.isActive, removed.isDeleted], [false, true]);
});

test('toUserStatus: sin filtro de estado la API trae activas y desactivadas', () => {
  assert.equal(toUserStatus(undefined), undefined);
  assert.equal(toUserStatus(true), 'active');
  assert.equal(toUserStatus(false), 'inactive');
});

test('newestFirst: el alta más reciente primero, como la lista de hoy', () => {
  const older = toWebUser({ ...member, id: 'a', createdAt: '2026-01-01T00:00:00.000Z' });
  const newer = toWebUser({ ...member, id: 'b', createdAt: '2026-06-01T00:00:00.000Z' });
  assert.deepEqual(newestFirst([older, newer]).map((user) => user.id), ['b', 'a']);
});
