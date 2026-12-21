import { describe, expect, it } from 'vitest';

import { count, percent } from './format';

describe('cifras de los reportes', () => {
  it('el porcentaje lleva un decimal y coma', () => {
    expect(percent(26.12)).toBe('26,1 %');
    expect(percent(9)).toBe('9,0 %');
  });

  it('dice una sola en singular', () => {
    expect(count(1, 'venta', 'ventas')).toBe('1 venta');
    expect(count(2946, 'artículo', 'artículos')).toBe('2.946 artículos');
  });
});
