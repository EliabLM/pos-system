import test from 'node:test';
import assert from 'node:assert/strict';
import { runCancelSalePreConfirm } from './cancel-sale-prompt';

function setup(cancel: (reason: string) => Promise<unknown>, reason = 'Cliente desistió') {
  const shown: string[] = [];
  const promise = runCancelSalePreConfirm({
    cancel,
    showValidationMessage: (m) => shown.push(m),
    reason,
  });
  return { shown, promise };
}

test('on success it cancels without showing a message', async () => {
  const { shown, promise } = setup(async () => undefined);
  await promise;
  assert.deepEqual(shown, []);
});

test('a 403/409 rejection shows the server message verbatim and does not throw', async () => {
  const msg = 'No puedes anular una venta de un turno cerrado. Pídeselo al propietario';
  const { shown, promise } = setup(async () => {
    throw new Error(msg);
  });
  await promise;
  assert.deepEqual(shown, [msg]);
});

test('an error without text falls back to a generic message', async () => {
  const { shown, promise } = setup(async () => {
    throw new Error('');
  });
  await promise;
  assert.deepEqual(shown, ['Ha ocurrido un error al cancelar la venta']);
});

test('a non-Error rejection falls back to a generic message', async () => {
  const { shown, promise } = setup(async () => Promise.reject('boom'));
  await promise;
  assert.deepEqual(shown, ['Ha ocurrido un error al cancelar la venta']);
});

for (const reason of ['', '   \n ']) {
  test(`without a reason (${JSON.stringify(reason)}) it asks for it and does not cancel`, async () => {
    const calls: string[] = [];
    const { shown, promise } = setup(async (r) => calls.push(r), reason);
    assert.equal(await promise, false);
    assert.deepEqual(shown, ['Escribe el motivo']);
    assert.deepEqual(calls, []);
  });
}

test('it cancels with the reason trimmed', async () => {
  const calls: string[] = [];
  const { promise } = setup(async (r) => calls.push(r), '  Cliente desistió ');
  assert.equal(await promise, true);
  assert.deepEqual(calls, ['Cliente desistió']);
});
