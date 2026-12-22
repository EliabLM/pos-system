import test from 'node:test';
import assert from 'node:assert/strict';
import { AUDIT_PAGE_SIZE, toAuditQuery } from './audit';

test('la primera página de la Bitácora no manda cursor y trae el tamaño de página', () => {
  assert.deepEqual(toAuditQuery({}, undefined), { limit: AUDIT_PAGE_SIZE });
});

test('los filtros y el cursor van a la consulta; los vacíos no', () => {
  assert.deepEqual(
    toAuditQuery({ theme: 'SALES', userId: 'u1', channel: 'ASSISTANT', from: '2026-12-01', to: '2026-12-20' }, 'abc'),
    { theme: 'SALES', userId: 'u1', channel: 'ASSISTANT', from: '2026-12-01', to: '2026-12-20', cursor: 'abc', limit: AUDIT_PAGE_SIZE },
  );
  assert.deepEqual(toAuditQuery({ theme: undefined }, ''), { limit: AUDIT_PAGE_SIZE });
});
