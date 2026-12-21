import { describe, expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';

import { settleChartsAfterEach } from '../../../test/settle-charts';
import { BarChart, LineChart } from './index';
import { chartScale, groupedBars, niceScale, shortMoney } from './scale';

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

describe('la escala con pérdidas', () => {
  it('baja de cero solo lo necesario y rotula los dos lados', () => {
    expect(chartScale([300000, -80000], 3)).toEqual({
      max: 300000,
      lowest: -100000,
      below: 1,
      labels: ['-$100 mil', '0', '$100 mil', '$200 mil', '$300 mil'],
    });
    expect(chartScale([300000], 3)).toMatchObject({ lowest: 0, below: 0 });
  });
});

describe('las barras agrupadas', () => {
  it('con pocos grupos caben todas en el ancho', () => {
    expect(groupedBars(5, 2, 300)).toMatchObject({ scrolls: false });
  });

  it('con un mes de tres series no se aplastan ni se cortan: se deslizan', () => {
    const { scrolls, barWidth, between } = groupedBars(30, 3, 300);

    expect(scrolls).toBe(true);
    expect(barWidth).toBeGreaterThanOrEqual(8);
    expect(between).toBeGreaterThanOrEqual(8);
  });
});

it('el eje puede tener un tope fijo, para repartir porcentajes hasta 100', () => {
  expect(chartScale([48, 100], 3, (value) => `${Math.round(value)} %`, 100)).toEqual({
    max: 100,
    lowest: 0,
    below: 0,
    labels: ['0 %', '33 %', '67 %', '100 %'],
  });
});

it('el eje puede ir en unidades en vez de pesos', async () => {
  await render(
    <BarChart points={points} formatValue={money} formatAxis={(value) => `${value} u`} accessibilityLabel="Unidades" />,
  );

  expect(screen.getByText('1500000 u')).toBeTruthy();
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

  it('con dos series dice las dos en cada punto y pone la leyenda', async () => {
    await render(
      <Chart
        labels={['1 dic', '2 dic']}
        series={[
          { name: 'Ingresos', color: 'blue', values: [300, 200] },
          { name: 'Ganancia', color: 'green', values: [90, -40] },
        ]}
        formatValue={money}
        accessibilityLabel="Tendencia"
      />,
    );

    expect(screen.getByLabelText(/^Tendencia/).props.accessibilityLabel).toBe(
      'Tendencia. 1 dic: Ingresos $300, Ganancia $90; 2 dic: Ingresos $200, Ganancia $-40',
    );
    expect(screen.getByText('Ingresos')).toBeTruthy();
    expect(screen.getByText('Ganancia')).toBeTruthy();
    expect(screen.getAllByText('1 dic')).toHaveLength(1);
    expect(screen.getByText('-$100')).toBeTruthy();
  });
});
