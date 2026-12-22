import test from 'node:test';
import assert from 'node:assert/strict';
import { toAssistantConnection } from './assistant';

const found = {
  id: 'c1',
  assistant: { name: 'Claude', domain: 'claude.ai' },
  organization: { id: 'o1', name: 'Tienda Demo' },
  access: 'OPERATE' as const,
  connectedAt: '2026-12-10T13:30:00.000Z',
  lastUsedAt: '2026-12-11T09:00:00.000Z',
};

test('una conexión de la API llega a la pantalla con sus fechas como fechas', () => {
  const connection = toAssistantConnection(found);

  assert.equal(connection.connectedAt.toISOString(), found.connectedAt);
  assert.equal(connection.lastUsedAt?.toISOString(), found.lastUsedAt);
  assert.equal(connection.access, 'OPERATE');
  assert.deepEqual(connection.assistant, found.assistant);
});

test('una conexión sin uso conserva lastUsedAt en null', () => {
  assert.equal(toAssistantConnection({ ...found, lastUsedAt: null }).lastUsedAt, null);
});
