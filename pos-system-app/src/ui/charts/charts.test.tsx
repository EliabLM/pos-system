import { describe, expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';

import { settleChartsAfterEach } from '../../../test/settle-charts';
import { BarChart, LineChart } from './index';
import { niceScale, shortMoney } from './scale';

const points = [
  { label: 'lun 14', value: 1100000 },
  { label: 'mié 16', value: 1000000 },
  { label: 'dom 20', value: 1250000 },
];
settleChartsAfterEach();

const money = (value: number) => `$${value}`;

describe('la escala', () => {
  it('redondea el máximo hacia arriba a un número fácil de leer', () => {
    expect(niceScale(1250000, 3)).toEqual({ max: 1500000, step: 500000 });
    expect(niceScale(340000, 3)).toEqual({ max: 450000, step: 150000 });
    expect(niceScale(0, 3)).toEqual({ max: 3, step: 1 });
  });

  it('escribe los ejes cortos, en pesos', () => {
    expect(shortMoney(0)).toBe('0');
    expect(shortMoney(600000)).toBe('$600 mil');
    expect(shortMoney(2400000)).toBe('$2,4 M');
    expect(shortMoney(1500000)).toBe('$1,5 M');
  });

  it('con ventas bajas no inventa cifras: pesos completos y hasta un decimal en miles', () => {
    expect([0, 200, 400, 600].map(shortMoney)).toEqual(['0', '$200', '$400', '$600']);
    expect([2500, 5000, 7500].map(shortMoney)).toEqual(['$2,5 mil', '$5 mil', '$7,5 mil']);
    expect(shortMoney(1500)).toBe('$1,5 mil');
  });
});

describe.each([
  ['la gráfica de líneas', LineChart],
  ['la gráfica de barras', BarChart],
])('%s', (_name, Chart) => {
  it('dice cada punto en su etiqueta de accesibilidad y pone las etiquetas del eje', async () => {
    await render(<Chart points={points} formatValue={money} accessibilityLabel="Ventas de la semana" />);

    const chart = screen.getByLabelText(/^Ventas de la semana/);
    expect(chart.props.accessibilityLabel).toBe('Ventas de la semana. lun 14: $1100000, mié 16: $1000000, dom 20: $1250000');
    expect(screen.getByText('lun 14')).toBeTruthy();
    expect(screen.getByText('dom 20')).toBeTruthy();
  });

  it('sin puntos dice el texto que se le dio', async () => {
    await render(<Chart points={[]} formatValue={money} accessibilityLabel="Ventas" emptyText="Aún no hay ventas." />);

    expect(screen.getByText('Aún no hay ventas.')).toBeTruthy();
    expect(screen.queryByLabelText(/^Ventas/)).toBeNull();
  });
});
