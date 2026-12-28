import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  abonoAllocationOf,
  abonoAmountError,
  abonoChangedText,
  abonoLineSubtitle,
  abonoLineTitle,
  abonoSavedText,
  abonoSubmitLabel,
  abonoShiftText,
  allocationHint,
  owedHint,
  abonoFailureOf,
  bodyToSend,
  frozenAfter,
  type AbonoLine,
} from './split-abono';

const plain = (text: string) => text.replace(/\s/g, ' ');

const centro = { id: 's1', name: 'Tienda Centro' };
const norte = { id: 's2', name: 'Tienda Norte' };

const line = (saleNumber: string, overrides: Partial<AbonoLine> = {}): AbonoLine => ({
  kind: 'SALE',
  saleId: saleNumber,
  saleNumber,
  openingBalanceId: null,
  dueDate: '2026-12-12',
  state: 'OVERDUE',
  store: centro,
  balance: 80_000,
  amount: 80_000,
  remaining: 0,
  ...overrides,
});

const opening = (id: string, overrides: Partial<AbonoLine> = {}): AbonoLine =>
  line('', { kind: 'OPENING_BALANCE', saleId: null, saleNumber: null, openingBalanceId: id, dueDate: '2027-01-15', ...overrides });

test('cada línea del reparto dice la venta, su vencimiento, la tienda y si está vencida', () => {
  assert.equal(abonoLineTitle(line('V-0961')), 'V-0961 · vence 12 dic 2026');
  assert.equal(abonoLineTitle(line('V-0970', { dueDate: null })), 'V-0970 · sin vencimiento');
  assert.equal(abonoLineSubtitle(line('V-0961')), 'Tienda Centro · vencida');
  assert.equal(abonoLineSubtitle(line('V-1002', { state: 'UPCOMING', store: norte })), 'Tienda Norte');
});

test('un saldo inicial se reparte como una venta y se nombra como saldo inicial', () => {
  assert.equal(abonoLineTitle(opening('si1')), 'Saldo inicial · vence 15 ene 2027');
  assert.equal(abonoLineSubtitle(opening('si1', { state: 'OVERDUE' })), 'Tienda Centro · vencido');
  assert.deepEqual(
    abonoAllocationOf([opening('si1', { amount: 80_000 }), line('V-1002', { amount: 70_000 }), line('V-1031', { amount: 0 })]),
    [
      { openingBalanceId: 'si1', amount: 80_000 },
      { saleId: 'V-1002', amount: 70_000 },
    ],
  );
});

test('el monto no pasa de lo que el cliente debe en lo que ve quien cobra', () => {
  assert.equal(abonoAmountError(150_000, 250_000, 'Marta', null), null);
  assert.equal(abonoAmountError(Number.NaN, 250_000, 'Marta', null), null);
  assert.equal(
    plain(abonoAmountError(150_000, 130_000, 'Marta', centro) ?? ''),
    'En Tienda Centro Marta debe $ 130.000. Escribe $ 130.000 o menos.',
  );
  assert.equal(plain(abonoAmountError(300_000, 250_000, 'Marta', null) ?? ''), 'Marta te debe $ 250.000. Escribe $ 250.000 o menos.');
  assert.equal(abonoAmountError(0, 250_000, 'Marta', null), 'Escribe un monto mayor que cero.');
});

test('debajo del monto dice cuánto debe, y el reparto explica el tope', () => {
  assert.equal(plain(owedHint('Marta', 250_000, null)), 'Marta te debe $ 250.000');
  assert.equal(plain(owedHint('Marta', 130_000, centro)), 'Marta te debe $ 130.000 en Tienda Centro');
  assert.equal(
    allocationHint(false, null),
    'Primero lo que vence antes; lo que no tiene vencimiento va al final. Queda un abono en cada venta o saldo inicial.',
  );
  assert.equal(allocationHint(true, centro), 'Con lo máximo que puedes recibir. Lo de otras tiendas lo cobra cada tienda.');
  assert.equal(allocationHint(true, null), 'Con lo máximo que puedes recibir.');
});

test('el turno donde entra el abono', () => {
  assert.equal(
    plain(abonoShiftText({ openedAt: '2026-12-28T12:02:00.000Z', cashRegister: { name: 'Caja 1', store: centro } })),
    'Tu turno: Caja 1 · Tienda Centro, abierto a las 7:02 a. m.',
  );
});

test('el botón dice cuánto se recibe y confirma tras un cambio', () => {
  assert.equal(abonoSubmitLabel(Number.NaN, false), 'Recibir abono');
  assert.equal(plain(abonoSubmitLabel(150_000, false)), 'Recibir $ 150.000');
  assert.equal(plain(abonoSubmitLabel(150_000, true)), 'Confirmar $ 150.000');
});

test('si el reparto cambió, dice qué abono entró mientras tanto cuando se puede saber', () => {
  const before = [line('V-0961'), line('V-1002', { balance: 120_000, amount: 70_000, remaining: 50_000 })];
  const after = [line('V-0961', { balance: 50_000, amount: 50_000 }), line('V-1002', { balance: 120_000, amount: 100_000, remaining: 20_000 })];

  assert.equal(plain(abonoChangedText(before, after)), 'Alguien registró un abono de $ 30.000 a V-0961 mientras tanto.');
  assert.equal(abonoChangedText(before, [line('V-1002', { balance: 120_000 })]), 'Alguien registró otro abono mientras tanto.');
  assert.equal(abonoChangedText([], after), 'Alguien registró otro abono mientras tanto.');
  assert.equal(
    plain(abonoChangedText([opening('si1', { balance: 80_000 })], [opening('si1', { balance: 60_000 })])),
    'Alguien registró un abono de $ 20.000 al saldo inicial mientras tanto.',
  );
});

test('al guardar dice cuántos abonos quedaron, cuánto sigue debiendo y qué ventas quedaron pagadas', () => {
  const two = {
    balance: 100_000,
    payments: [
      { saleNumber: 'V-0961', remaining: 0 },
      { saleNumber: 'V-1002', remaining: 50_000 },
    ],
  };
  assert.equal(
    plain(abonoSavedText(two, 'Marta')),
    'Abono recibido: 2 abonos, uno en cada venta. Marta queda debiendo $ 100.000. V-0961 quedó pagada.',
  );
  assert.equal(
    plain(abonoSavedText({ balance: 50_000, payments: [{ saleNumber: 'V-1002', remaining: 50_000 }] }, 'Marta')),
    'Abono recibido. Marta queda debiendo $ 50.000.',
  );
  assert.equal(
    plain(abonoSavedText({ balance: 0, payments: [{ saleNumber: 'V-1031', remaining: 0 }] }, 'Marta', centro)),
    'Abono recibido. Marta quedó al día en Tienda Centro. V-1031 quedó pagada.',
  );
  assert.equal(
    plain(
      abonoSavedText(
        { balance: 0, payments: [{ saleNumber: 'V-0961', remaining: 0 }, { saleNumber: 'V-1031', remaining: 0 }] },
        'Marta',
      ),
    ),
    'Abono recibido: 2 abonos, uno en cada venta. Marta quedó al día. V-0961 y V-1031 quedaron pagadas.',
  );
});

test('al guardar un reparto con un saldo inicial dice que quedó pagado', () => {
  const saved = {
    balance: 50_000,
    payments: [
      { kind: 'OPENING_BALANCE' as const, saleNumber: null, remaining: 0 },
      { kind: 'SALE' as const, saleNumber: 'V-1002', remaining: 50_000 },
    ],
  };
  assert.equal(
    plain(abonoSavedText(saved, 'Marta')),
    'Abono recibido: 2 abonos, uno en cada venta o saldo inicial. Marta queda debiendo $ 50.000. El saldo inicial quedó pagado.',
  );
  assert.equal(
    plain(abonoSavedText({ balance: 100_000, payments: [{ kind: 'OPENING_BALANCE' as const, saleNumber: null, remaining: 100_000 }] }, 'Carmen')),
    'Abono recibido. Carmen queda debiendo $ 100.000.',
  );
});

test('cada respuesta fallida se clasifica: turno, reparto cambiado, rechazo o red', () => {
  assert.equal(abonoFailureOf(409, 'Este turno está en cierre'), 'shift');
  assert.equal(abonoFailureOf(409, 'No tienes un turno abierto. Abre un turno para registrar abonos'), 'shift');
  assert.equal(abonoFailureOf(409, 'El reparto cambió: alguien registró otro abono mientras tanto.'), 'changed');
  assert.equal(abonoFailureOf(422, 'El abono supera lo que debe el cliente: $ 70.000'), 'changed');
  assert.equal(abonoFailureOf(422, 'Este cliente no debe nada'), 'changed');
  assert.equal(abonoFailureOf(422, 'El medio de pago Crédito ya no se usa'), 'rejected');
  assert.equal(abonoFailureOf(500, ''), 'network');
  assert.equal(abonoFailureOf(null, ''), 'network');
});

test('tras un fallo de red el reintento manda el mismo cuerpo aunque la vista previa haya cambiado', () => {
  const sent = { amount: 100_000, paymentMethodId: 'efectivo', notes: null, allocation: [{ saleId: 'v1', amount: 80_000 }, { saleId: 'v2', amount: 20_000 }] };
  const fresh = { ...sent, allocation: [{ saleId: 'v2', amount: 100_000 }] };

  const frozen = frozenAfter('network', sent);
  assert.equal(bodyToSend(frozen, fresh), sent);
  assert.equal(frozenAfter('network', bodyToSend(frozen, fresh)), sent);
  assert.equal(frozenAfter('changed', sent), null);
  assert.equal(frozenAfter('rejected', sent), null);
  assert.equal(bodyToSend(null, fresh), fresh);
});
