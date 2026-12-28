import assert from 'node:assert/strict';
import { test } from 'node:test';
import { safeReturnPath } from './return-path';

test('acepta una vista del panel con su filtro', () => {
  assert.equal(safeReturnPath('/dashboard/sales?status=OVERDUE'), '/dashboard/sales?status=OVERDUE');
  assert.equal(safeReturnPath('/dashboard/accounts-receivable'), '/dashboard/accounts-receivable');
  assert.equal(safeReturnPath('/dashboard'), '/dashboard');
});

test('rechaza todo lo que saldría del panel', () => {
  for (const value of [
    'https://malo.example/dashboard',
    '//malo.example',
    '/dashboard//malo.example',
    '/dashboardx',
    '/auth/login',
    '/\\malo.example',
    '/dashboard\\..\\x',
    '/dashboard/sales\n',
    '',
    undefined,
    ['/dashboard'],
  ]) {
    assert.equal(safeReturnPath(value), null, String(value));
  }
});
