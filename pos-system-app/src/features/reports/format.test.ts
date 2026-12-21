import { describe, expect, it } from 'vitest';

import { compactPrice, count, percent } from './format';

describe('cifras de los reportes', () => {
  it('los pesos cortos de las barras van en mil y millones', () => {
    expect(compactPrice(575_000)).toBe('$575 mil');
    expect(compactPrice(2_240_000)).toBe('$2,2 M');
    expect(compactPrice(999_960)).toBe('$1 M');
    expect(compactPrice(850)).toBe('$850');
    expect(compactPrice(-12_000)).toBe('-$12 mil');
  });

  it('el porcentaje lleva un decimal y coma', () => {
    expect(percent(26.12)).toBe('26,1 %');
    expect(percent(9)).toBe('9,0 %');
  });

  it('dice una sola en singular', () => {
    expect(count(1, 'venta', 'ventas')).toBe('1 venta');
    expect(count(2946, 'artículo', 'artículos')).toBe('2.946 artículos');
  });
});
