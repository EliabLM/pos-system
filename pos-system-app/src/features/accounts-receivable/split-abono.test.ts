import { describe, expect, it } from 'vitest';

import {
  abonoAllocationOf,
  abonoAmountError,
  abonoFailureOf,
  abonoLineNote,
  abonoLineTitle,
  abonoSavedText,
  abonoShiftText,
  abonoSubmitLabel,
  allocationHint,
  owedHint,
} from './split-abono';

const centro = { id: 's-Centro', name: 'Tienda Centro' };
const norte = { id: 's-Norte', name: 'Tienda Norte' };

const sale = (saleNumber: string, dueDate: string | null, balance: number, amount: number, fields = {}) => ({
  kind: 'SALE' as const,
  saleId: `v-${saleNumber}`,
  saleNumber,
  openingBalanceId: null,
  saleDate: '2026-11-20',
  dueDate,
  state: 'LATER' as const,
  store: centro,
  balance,
  amount,
  remaining: balance - amount,
  ...fields,
});

const opening = (dueDate: string | null, balance: number, amount: number) => ({
  kind: 'OPENING_BALANCE' as const,
  saleId: null,
  saleNumber: null,
  openingBalanceId: 'ob-1',
  saleDate: '2026-12-01',
  dueDate,
  state: 'LATER' as const,
  store: centro,
  balance,
  amount,
  remaining: balance - amount,
});

const LINES = [
  sale('V-0961', '2026-12-12', 80_000, 80_000, { state: 'OVERDUE' }),
  sale('V-1002', '2027-01-02', 120_000, 70_000, { store: norte, state: 'UPCOMING' }),
  sale('V-1031', '2027-01-20', 50_000, 0),
];

describe('abono repartido: lo que se manda a la API', () => {
  it('manda solo las partes que reciben algo, en el orden de la vista previa', () => {
    expect(abonoAllocationOf(LINES)).toEqual([
      { saleId: 'v-V-0961', amount: 80_000 },
      { saleId: 'v-V-1002', amount: 70_000 },
    ]);
  });

  it('una parte de un saldo inicial lleva openingBalanceId y no saleId', () => {
    expect(abonoAllocationOf([opening('2027-01-15', 150_000, 50_000)])).toEqual([{ openingBalanceId: 'ob-1', amount: 50_000 }]);
  });
});

describe('abono repartido: textos de la vista previa', () => {
  it('titula cada parte con su número y vencimiento, o saldo inicial', () => {
    expect(abonoLineTitle(LINES[0]!)).toBe('V-0961 · vence 12 dic');
    expect(abonoLineTitle(sale('V-1', null, 10, 0))).toBe('V-1 · sin vencimiento');
    expect(abonoLineTitle(opening('2027-01-15', 150_000, 50_000))).toBe('Saldo inicial · vence 15 ene');
  });

  it('dice si está vencida y cuánto queda', () => {
    expect(abonoLineNote(LINES[0]!)).toMatch(/^Vencida · queda en \$\s?0$/);
    expect(abonoLineNote(LINES[1]!)).toMatch(/^Queda en \$\s?50\.000$/);
  });

  it('el saldo inicial vencido dice vencido, no vencida', () => {
    expect(abonoLineNote({ ...opening('2026-12-01', 10_000, 10_000), state: 'OVERDUE' })).toMatch(/^Vencido · queda en \$\s?0$/);
  });

  it('explica el orden y, con el tope, que lo de otras tiendas lo cobra cada una', () => {
    expect(allocationHint({ capped: false, store: null, lines: LINES })).toBe(
      'Primero lo que vence antes; lo sin vencimiento al final. Queda un abono en cada una.',
    );
    expect(allocationHint({ capped: true, store: centro, lines: LINES })).toBe(
      'Con lo máximo que puedes recibir. Lo de otras tiendas lo cobra cada tienda.',
    );
    expect(allocationHint({ capped: true, store: null, lines: LINES })).toBe('Con lo máximo que puedes recibir.');
  });

  it('con un solo saldo inicial dice que lo debe todo ahí', () => {
    expect(allocationHint({ capped: false, store: null, lines: [opening('2027-01-15', 150_000, 50_000)] })).toBe(
      'Lo debe todo en este saldo inicial.',
    );
  });
});

describe('abono repartido: monto y tope', () => {
  it('no deja un monto en cero o negativo', () => {
    expect(abonoAmountError(0, 250_000, 'Marta', null)).toBe('Escribe un monto mayor que cero.');
    expect(abonoAmountError(-5, 250_000, 'Marta', null)).toBe('Escribe un monto mayor que cero.');
  });

  it('acepta hasta lo que debe, exacto al centavo', () => {
    expect(abonoAmountError(250_000, 250_000, 'Marta', null)).toBeNull();
    expect(abonoAmountError(250_000.01, 250_000, 'Marta', null)).not.toBeNull();
  });

  it('el administrador lee el tope de su tienda', () => {
    expect(abonoAmountError(150_000, 130_000, 'Marta', centro)).toMatch(
      /^En Tienda Centro Marta debe \$\s?130\.000\. Escribe \$\s?130\.000 o menos\.$/,
    );
  });

  it('el propietario lee el tope de todo lo que debe', () => {
    expect(abonoAmountError(300_000, 250_000, 'Marta', null)).toMatch(/^Marta te debe \$\s?250\.000\. Escribe \$\s?250\.000 o menos\.$/);
  });

  it('un monto sin escribir no marca error', () => {
    expect(abonoAmountError(Number.NaN, 250_000, 'Marta', null)).toBeNull();
  });

  it('dice cuánto debe el cliente, con la tienda del administrador', () => {
    expect(owedHint('Marta', 250_000, null)).toMatch(/^Marta te debe \$\s?250\.000$/);
    expect(owedHint('Marta', 130_000, centro)).toMatch(/^Marta te debe \$\s?130\.000 en Tienda Centro$/);
  });
});

describe('abono repartido: botón y turno', () => {
  it('el botón dice cuánto se recibe y cambia a Confirmar si el reparto cambió', () => {
    expect(abonoSubmitLabel(150_000, false)).toMatch(/^Recibir \$\s?150\.000$/);
    expect(abonoSubmitLabel(150_000, true)).toMatch(/^Confirmar \$\s?150\.000$/);
    expect(abonoSubmitLabel(Number.NaN, false)).toBe('Recibir abono');
  });

  it('dice en qué caja y tienda entra', () => {
    expect(abonoShiftText({ cashRegister: { name: 'Caja 1' }, store: centro })).toBe('Entra en tu turno: Caja 1 · Tienda Centro.');
  });
});

describe('abono repartido: abono guardado', () => {
  it('con dos abonos dice cuántos y lo que queda debiendo', () => {
    expect(abonoSavedText({ balance: 100_000, payments: [{}, {}] }, 'Marta', null)).toMatch(
      /^Abono recibido: 2 abonos\. Marta queda debiendo \$\s?100\.000\.$/,
    );
  });

  it('un solo abono que deja al cliente sin deuda dice que quedó al día, con la tienda del administrador', () => {
    expect(abonoSavedText({ balance: 0, payments: [{}] }, 'Carmen', centro)).toBe('Abono recibido. Carmen quedó al día en Tienda Centro.');
  });
});

describe('abono repartido: qué falló', () => {
  it('sin respuesta o con 5xx no se sabe si se guardó', () => {
    expect(abonoFailureOf(null, '')).toBe('network');
    expect(abonoFailureOf(503, 'x')).toBe('network');
  });

  it('un 409 que habla del turno es el turno', () => {
    expect(abonoFailureOf(409, 'No tienes un turno abierto. Abre un turno para registrar abonos')).toBe('shift');
    expect(abonoFailureOf(409, 'Este turno está en cierre')).toBe('shift');
  });

  it('otro 409 y los 422 de tope son que el reparto cambió', () => {
    expect(abonoFailureOf(409, 'El reparto cambió: alguien registró otro abono mientras tanto')).toBe('changed');
    expect(abonoFailureOf(422, 'El abono supera lo que debe el cliente: $ 130.000')).toBe('changed');
    expect(abonoFailureOf(422, 'Este cliente no debe nada')).toBe('changed');
  });

  it('cualquier otro rechazo se muestra tal cual', () => {
    expect(abonoFailureOf(422, 'El medio de pago no existe o está inactivo')).toBe('rejected');
    expect(abonoFailureOf(403, 'No tienes permiso')).toBe('rejected');
  });
});
