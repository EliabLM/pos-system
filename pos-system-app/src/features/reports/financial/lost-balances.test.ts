import { describe, expect, it } from 'vitest';

import { lostBalancesView } from './lost-balances';

const spaced = <T extends object>(view: T): T =>
  Object.fromEntries(
    Object.entries(view).map(([key, value]) => [key, typeof value === 'string' ? value.replace(/\u00a0/g, ' ') : value]),
  ) as T;

describe('la línea Saldos perdidos', () => {
  it('diciembre: resta lo dado por perdido y lo dice en rojo', () => {
    expect(spaced(lostBalancesView({ writtenOff: 80000, recovered: 0, lostBalances: -80000 }))).toEqual({
      label: '(-) Saldos perdidos',
      amount: '− $ 80.000',
      writtenOff: '− $ 80.000',
      recovered: '$ 0',
      tone: 'negative',
      recoveredTone: 'neutral',
      detailed: true,
      note: 'Lo dado por perdido en el período, menos lo recuperado.',
    });
  });

  it('febrero: lo recuperado suma, en verde y con signo más', () => {
    const view = spaced(lostBalancesView({ writtenOff: 0, recovered: 50000, lostBalances: 50000 }));
    expect(view.label).toBe('(+) Saldos perdidos');
    expect(view.amount).toBe('+ $ 50.000');
    expect(view.recovered).toBe('+ $ 50.000');
    expect(view.writtenOff).toBe('$ 0');
    expect(view.tone).toBe('positive');
    expect(view.recoveredTone).toBe('positive');
  });

  it('octubre: en cero y sin desglose', () => {
    const view = spaced(lostBalancesView({ writtenOff: 0, recovered: 0, lostBalances: 0 }));
    expect(view.amount).toBe('$ 0');
    expect(view.tone).toBe('neutral');
    expect(view.detailed).toBe(false);
    expect(view.note).toBe('Nada dado por perdido ni recuperado en el período.');
  });

  it('deshecho el mismo día: cero, pero con las dos partes', () => {
    const view = spaced(lostBalancesView({ writtenOff: 80000, recovered: 80000, lostBalances: 0 }));
    expect(view.amount).toBe('$ 0');
    expect(view.detailed).toBe(true);
    expect(view.recovered).toBe('+ $ 80.000');
  });
});
