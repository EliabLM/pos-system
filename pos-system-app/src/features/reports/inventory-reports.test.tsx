import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type {
  InventoryRotationReport,
  InventoryValuationReport,
  StockMovementsReport,
  StockStatusReport,
} from '@pos/dto-types';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import * as Sharing from 'expo-sharing';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, PASSWORD } from '../../../test/stubs/fake-api';

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(async () => true),
  shareAsync: jest.fn(async () => undefined),
}));
jest.mock('expo-file-system', () => {
  class Directory {
    uri = 'file:///cache/reportes';
    exists = false;
    create() {}
    delete() {}
  }
  class File extends Directory {
    write() {}
  }
  return { Directory, File, Paths: { cache: { uri: 'file:///cache' } } };
});

const share = jest.mocked(Sharing.shareAsync);
const STORE = { id: 's-centro', name: 'Tienda Centro' };

let api: ReturnType<typeof fakeApi>;

type StockRow = StockStatusReport['data'][number];

const stocked = (name: string, fields: Partial<StockRow> = {}): StockRow => ({
  productId: `p-${name}`,
  productName: name,
  sku: 'SKU-1',
  currentStock: 40,
  category: 'Granos',
  brand: 'Del Campo',
  unitMeasure: 'und',
  minStock: 10,
  costPrice: 1000,
  stockValue: 40000,
  status: 'OK',
  ...fields,
});

const stockStatus = (): StockStatusReport => {
  const out = stocked('Aceite', { currentStock: 0, stockValue: 0, status: 'OUT', minStock: 12, category: null });
  const low = stocked('Huevos', { currentStock: 2, stockValue: 9900000, status: 'LOW', category: 'Despensa' });
  const fine = stocked('Arroz', { currentStock: 115, stockValue: 11400000 });
  return {
    summary: {
      totalProducts: 212,
      totalStockValue: 48920000,
      lowStockCount: 9,
      outOfStockCount: 2,
      averageStockLevel: 37.6,
    },
    data: [out, fine, low],
    alerts: [out, low],
  };
};

const movement = (
  name: string,
  type: 'IN' | 'OUT' | 'ADJUSTMENT',
  quantity: number,
  date: string,
  previousStock: number,
  newStock: number,
  reason = '',
): StockMovementsReport['data'][number] => ({
  movementId: `m-${name}-${date}`,
  productId: `p-${name}`,
  productName: name,
  type,
  quantity,
  previousStock,
  newStock,
  reason,
  date,
  userName: 'Sandra Ríos',
});

const movements = (): StockMovementsReport => ({
  summary: { totalMovements: 1204, totalIn: 3880, totalOut: 2946, totalAdjustments: 14 },
  data: [
    movement('Arroz', 'OUT', 3, '2026-12-21T02:41:00.000Z', 118, 115, 'Venta #1052'),
    movement('Aceite', 'ADJUSTMENT', 12, '2026-12-19T19:47:00.000Z', 14, 12),
    movement('Café', 'IN', 48, '2026-12-17T14:15:00.000Z', 6, 54, 'Compra #214'),
  ],
});

type ValuedRow = InventoryValuationReport['data'][number];

const valued = (name: string, totalValue: number, fields: Partial<ValuedRow> = {}): ValuedRow => ({
  productId: `p-${name}`,
  productName: name,
  sku: 'SKU-1',
  currentStock: 115,
  category: 'Granos',
  brand: 'Del Campo',
  unitMeasure: 'und',
  costPrice: 2300,
  totalValue,
  ...fields,
});

const valuation = (): InventoryValuationReport => ({
  summary: {
    totalInventoryValue: 1000000,
    totalProducts: 4,
    valueByCategory: { Aseo: 50000, Granos: 400000, Despensa: 200000, Bebidas: 150000, Mecato: 100000, Hogar: 60000, Otros: 40000 },
    valueByBrand: { 'Sin Marca': 100000, 'Del Campo': 600000, Trapiche: 300000 },
  },
  data: [valued('Arroz', 600000), valued('Café', 300000), valued('Panela', 100000, { category: null, brand: null })],
});

type RotationRow = InventoryRotationReport['data'][number];

const rotating = (name: string, rotationRate: number, classification: 'A' | 'B' | 'C'): RotationRow => ({
  productId: `p-${name}`,
  productName: name,
  sku: 'SKU-1',
  currentStock: 40,
  category: 'Granos',
  brand: 'Del Campo',
  unitMeasure: 'und',
  totalSold: 162,
  daysInInventory: rotationRate > 0 ? 24 : 0,
  rotationRate,
  classification,
});

const rotation = (): InventoryRotationReport => ({
  summary: { averageRotationRate: 7.4, fastMovingCount: 2, slowMovingCount: 2, noMovementCount: 1 },
  data: [
    rotating('Arroz', 31.25, 'A'),
    rotating('Panela', 15.4, 'A'),
    rotating('Galletas', 6.2, 'B'),
    rotating('Velas', 0.8, 'C'),
    rotating('Escoba', 0, 'C'),
  ],
});

const openReport = async (slug: string) => {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: `/reports/${slug}` });
};

const button = (name: string | RegExp) => screen.findByRole('button', { name });
const press = async (name: string | RegExp) => fireEvent.press(await button(name));
const lastQuery = () => api.reportQueries.at(-1)?.query;
const card = async (name: string) => within(await screen.findByLabelText(name));
const expectStats = async (stats: readonly (readonly [string, string | RegExp])[]) => {
  for (const [name, value] of stats) expect((await card(name)).getByText(value)).toBeTruthy();
};
const exportReport = async () => {
  await waitFor(() => expect(screen.getByRole('button', { name: 'Exportar' })).toBeEnabled());
  await press('Exportar');
  await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
};
const noFilters = () => {
  expect(screen.queryByRole('radiogroup', { name: 'Período' })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Tienda:/ })).toBeNull();
};

beforeEach(async () => {
  jest.useFakeTimers({
    now: new Date('2026-12-21T03:30:00Z'),
    doNotFake: [
      'hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame',
      'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval',
      'setTimeout', 'clearTimeout',
    ],
  });
  jest.clearAllMocks();
  api = fakeApi();
  api.stores = [STORE];
  api.salesReports.set('inventory/stock-status', stockStatus());
  api.salesReports.set('inventory/movements', movements());
  api.salesReports.set('inventory/valuation', valuation());
  api.salesReports.set('inventory/rotation', rotation());
  serveWith(api);
  await signOut();
  queryClient.clear();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('estado de inventario', () => {
  it('no tiene filtros de fecha ni de tienda: dice que es el stock de hoy', async () => {
    await openReport('inventory-stock-status');

    expect(await screen.findByText('Stock de hoy, 20 dic 2026 · todas las tiendas')).toBeTruthy();
    noFilters();
    expect(lastQuery()).toEqual({});
  });

  it('las cifras de la web', async () => {
    await openReport('inventory-stock-status');

    await expectStats([
      ['Total productos', '212 productos'],
      ['Con bajo stock', '9 productos'],
      ['Agotados', '2 productos'],
      ['Valor total de inventario', /^\$\s48\.920\.000$/],
      ['Stock promedio', '38'],
      ['En buen estado', '201 productos'],
      ['Atención requerida', '11 productos'],
    ]);
    const categories = await card('Valor de inventario por categoría');
    expect(categories.getByText('$11,4 M')).toBeTruthy();
    expect(categories.getByText('$9,9 M')).toBeTruthy();
    expect(categories.getByText('Sin Categoría')).toBeTruthy();
    const alerts = await card('Alertas de inventario');
    expect(alerts.getByText('2 productos')).toBeTruthy();
    expect(alerts.getByText('SKU: SKU-1 · und · Stock: 0 / Min: 12')).toBeTruthy();
    expect(alerts.getByText('Agotado')).toBeTruthy();
    expect(alerts.getByText('Bajo stock')).toBeTruthy();
  });

  it('exporta y comparte su Excel sin filtros', async () => {
    await openReport('inventory-stock-status');
    await exportReport();

    expect(api.exportQueries).toEqual([{ report: 'inventory/stock-status', query: {} }]);
  });
});

describe('movimientos de inventario', () => {
  it('filtra por fechas y no por tienda', async () => {
    await openReport('inventory-movements');

    expect(await screen.findByText('1 – 20 dic 2026')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Tienda:/ })).toBeNull();
    expect(lastQuery()).toEqual({ from: '2026-12-01', to: '2026-12-20' });

    await fireEvent.press(screen.getByRole('radio', { name: 'Hoy' }));
    await waitFor(() => expect(lastQuery()).toEqual({ from: '2026-12-20', to: '2026-12-20' }));
  });

  it('las cifras de la web', async () => {
    await openReport('inventory-movements');

    await expectStats([
      ['Total movimientos', '1.204 movimientos'],
      ['Entradas', '3.880 unidades'],
      ['Salidas', '2.946 unidades'],
      ['Ajustes', '14 unidades'],
      ['Balance neto', '+934 unidades'],
      ['Promedio diario', '60 movimientos'],
    ]);
    const trend = screen.getByLabelText(/^Gráfica de la tendencia de movimientos/).props.accessibilityLabel;
    expect(trend).toContain('17 dic: Entradas 48, Salidas 0, Ajustes 0; 19 dic: Entradas 0, Salidas 0, Ajustes 12');
    expect(trend).toContain('20 dic: Entradas 0, Salidas 3, Ajustes 0');
    const recent = await card('Movimientos recientes');
    expect(recent.getByText('3 de 1.204')).toBeTruthy();
    expect(recent.getByText(/^20 dic 2026 a las 9:41\sp\.\sm\. · Por: Sandra Ríos · Razón: Venta #1052$/)).toBeTruthy();
    expect(recent.getByText('-3 unidades')).toBeTruthy();
    expect(recent.getByText('+48 unidades')).toBeTruthy();
    expect(recent.getByText('12 unidades')).toBeTruthy();
    expect(recent.getByText('118 → 115')).toBeTruthy();
  });

  it('muy pocos movimientos por día se leen como en la web', async () => {
    api.salesReports.set('inventory/movements', {
      summary: { totalMovements: 1, totalIn: 0, totalOut: 1, totalAdjustments: 0 },
      data: [movement('Arroz', 'OUT', 1, '2026-12-02T15:00:00.000Z', 5, 4)],
    } satisfies StockMovementsReport);
    await openReport('inventory-movements');

    await expectStats([
      ['Promedio diario', '<0,1 movimientos'],
      ['Balance neto', '-1 unidades'],
    ]);
  });

  it('sin movimientos lo dice', async () => {
    api.salesReports.set('inventory/movements', {
      summary: { totalMovements: 0, totalIn: 0, totalOut: 0, totalAdjustments: 0 },
      data: [],
    } satisfies StockMovementsReport);
    await openReport('inventory-movements');

    expect(await screen.findByText('No hay datos en este período')).toBeTruthy();
    expect(screen.getByText('Prueba con otras fechas.')).toBeTruthy();
  });

  it('exporta y comparte su Excel con las fechas', async () => {
    await openReport('inventory-movements');
    await exportReport();

    expect(api.exportQueries).toEqual([{ report: 'inventory/movements', query: { from: '2026-12-01', to: '2026-12-20' } }]);
  });
});

describe('valoración de inventario', () => {
  it('no tiene filtros de fecha ni de tienda', async () => {
    await openReport('inventory-valuation');

    expect(await screen.findByText('Stock de hoy, 20 dic 2026 · todas las tiendas')).toBeTruthy();
    noFilters();
    expect(lastQuery()).toEqual({});
  });

  it('las cifras de la web', async () => {
    await openReport('inventory-valuation');

    await expectStats([
      ['Valor total de inventario', /^\$\s1\.000\.000$/],
      ['Total productos', '4 productos'],
      ['Categorías', '7 categorías'],
      ['Marcas', '3 marcas'],
      ['Valor promedio por producto', /^\$\s250\.000$/],
      ['Categoría con mayor valor', 'Granos'],
      ['Marca con mayor valor', 'Del Campo'],
    ]);
    expect((await card('Categoría con mayor valor')).getByText(/^\$\s400\.000$/)).toBeTruthy();
    const distribution = await card('Distribución por categoría');
    expect(distribution.getByText('40,0 %')).toBeTruthy();
    expect(distribution.getByText('Otras 2 categorías')).toBeTruthy();
    expect(distribution.getByText('9,0 %')).toBeTruthy();
    expect((await card('Valor por marca')).getByText('$600 mil')).toBeTruthy();
    const top = await card('Productos con mayor valor en inventario');
    expect(top.getAllByText('SKU: SKU-1 · Stock: 115 unidades · Granos · Del Campo')).toHaveLength(2);
    expect(top.getByText('SKU: SKU-1 · Stock: 115 unidades')).toBeTruthy();
    expect(top.getByText(/^\$\s600\.000$/)).toBeTruthy();
    expect(top.getAllByText(/^Costo promedio\s\$\s2\.300\/unidad$/)).toHaveLength(3);
  });

  it('la lista muestra hasta 15 productos, como la web', async () => {
    api.salesReports.set('inventory/valuation', {
      ...valuation(),
      data: Array.from({ length: 20 }, (_, index) => valued(`Producto ${index + 1}`, 20 - index)),
    } satisfies InventoryValuationReport);
    await openReport('inventory-valuation');
    const top = await card('Productos con mayor valor en inventario');

    await press('Ver los 15 productos');
    expect(top.getAllByText(/^Producto \d/)).toHaveLength(15);
  });

  it('exporta y comparte su Excel sin filtros', async () => {
    await openReport('inventory-valuation');
    await exportReport();

    expect(api.exportQueries).toEqual([{ report: 'inventory/valuation', query: {} }]);
  });
});

describe('rotación de inventario', () => {
  it('abre en los últimos 90 días, como la web, sin filtro de tienda', async () => {
    await openReport('inventory-rotation');

    expect(await screen.findByRole('radio', { name: 'Rango · 90 días' })).toBeChecked();
    expect(screen.getByText('21 sep – 20 dic 2026')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Tienda:/ })).toBeNull();
    expect(lastQuery()).toEqual({ from: '2026-09-21', to: '2026-12-20' });

    await fireEvent.press(screen.getByRole('radio', { name: 'Este mes' }));
    await waitFor(() => expect(lastQuery()).toEqual({ from: '2026-12-01', to: '2026-12-20' }));
  });

  it('las cifras de la web', async () => {
    await openReport('inventory-rotation');

    await expectStats([
      ['Rotación promedio', '7,4x al año'],
      ['Productos rápidos (A)', '2 productos'],
      ['Productos lentos (B/C)', '2 productos'],
      ['Sin movimiento', '1 producto'],
      ['Productos activos', '4'],
      ['Tasa de actividad', '80,0 %'],
      ['Optimización', '3 productos'],
    ]);
    const fastest = await card('Productos con mayor rotación');
    expect(fastest.getByText('31,25x al año')).toBeTruthy();
    expect(fastest.queryByText('Escoba')).toBeNull();
    const abc = await card('Clasificación ABC');
    expect(abc.getByText('A - Rápida')).toBeTruthy();
    expect(abc.getByText('B - Media')).toBeTruthy();
    expect(abc.getByText('C - Lenta')).toBeTruthy();
    expect(abc.getByText('1 producto')).toBeTruthy();
    const all = await card('Productos por clasificación');
    expect(all.getByText('5 productos')).toBeTruthy();
    expect(all.getAllByText('SKU: SKU-1 · Stock: 40 · Vendidos: 162 · Granos · Del Campo')).toHaveLength(5);
    expect(all.getByText('15,4x')).toBeTruthy();
    expect(all.getAllByText('24 días')).toHaveLength(4);
    expect((await card('Análisis ABC - interpretación')).getByText('A · Alta rotación (≥10x/año)')).toBeTruthy();
  });

  it('exporta y comparte su Excel con las fechas', async () => {
    await openReport('inventory-rotation');
    await exportReport();

    expect(api.exportQueries).toEqual([{ report: 'inventory/rotation', query: { from: '2026-09-21', to: '2026-12-20' } }]);
  });
});

describe('los reportes de inventario y los roles', () => {
  it('el propietario los ve en la lista, bajo Inventario', async () => {
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app', { initialUrl: '/reports' });

    expect(await screen.findByRole('header', { name: 'Inventario' })).toBeTruthy();
    expect(screen.getAllByRole('header', { name: /^(Ventas|Inventario|Financieros)$/ }).map((header) => header.props.children)).toEqual([
      'Ventas',
      'Inventario',
      'Financieros',
    ]);
    const names = screen.getAllByRole('button', { name: /de inventario,/ }).map((row) => row.props.accessibilityLabel);
    expect(names.map((name: string) => name.split(',')[0])).toEqual([
      'Estado de inventario',
      'Movimientos de inventario',
      'Valoración de inventario',
      'Rotación de inventario',
    ]);
  });

  it.each(['stock-status', 'movements', 'valuation', 'rotation'])(
    'el administrador que llega a %s vuelve al Inicio y no pide nada',
    async (report) => {
      api.role = 'ADMIN';
      await openReport(`inventory-${report}`);

      expect(await screen.findByLabelText('Portada')).toBeTruthy();
      expect(api.reportQueries).toEqual([]);
    },
  );
});
