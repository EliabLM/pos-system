import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type {
  CashFlowReport,
  ProfitabilityReport,
  ProfitLossReport,
  SalesByCategoryReport,
  SalesByPaymentMethodReport,
  SalesByProductReport,
  SalesBySellerReport,
  SalesReport,
} from '@pos/dto-types';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import * as Sharing from 'expo-sharing';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, PASSWORD } from '../../../test/stubs/fake-api';

const mockFiles = new Map<string, Uint8Array>();
jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(async () => true),
  shareAsync: jest.fn(async () => undefined),
}));
jest.mock('expo-file-system', () => {
  class Directory {
    uri: string;
    exists = true;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/');
    }
    create() {}
    delete() {
      for (const uri of mockFiles.keys()) if (uri.startsWith(this.uri)) mockFiles.delete(uri);
    }
  }
  class File extends Directory {
    write(bytes: Uint8Array) {
      mockFiles.set(this.uri, bytes);
    }
  }
  return { Directory, File, Paths: { cache: { uri: 'file:///cache' } } };
});

const share = jest.mocked(Sharing.shareAsync);
const STORE = { id: 's-centro', name: 'Tienda Centro' };
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

let api: ReturnType<typeof fakeApi>;

const detailed: SalesReport = {
  summary: {
    totalSales: 812,
    totalRevenue: 28640000.4,
    totalCost: 21160000,
    totalProfit: 7480000,
    profitMargin: 26.12,
    averageTicket: 35270.93,
    totalItems: 2946,
  },
  data: [
    { period: '2026-12-01', salesCount: 400, revenue: 14000000, cost: 10000000, profit: 4000000, profitMargin: 28.57, itemsSold: 1400 },
    { period: '2026-12-02', salesCount: 412, revenue: 14640000.4, cost: 11160000, profit: 3480000, profitMargin: 23.77, itemsSold: 1546 },
  ],
};

const soldProduct = (
  name: string,
  revenue: number,
  fields: Partial<SalesByProductReport['data'][number]> = {},
): SalesByProductReport['data'][number] => ({
  productId: `p-${name}`,
  productName: name,
  quantity: 10,
  revenue,
  cost: revenue / 2,
  profit: revenue / 2,
  profitMargin: 50,
  category: 'Granos',
  brand: null,
  unitMeasure: 'und',
  volume: null,
  alcoholGrade: null,
  size: null,
  color: null,
  ...fields,
});

const category = (name: string, percentage: number): SalesByCategoryReport['data'][number] => ({
  categoryId: `c-${name}`,
  categoryName: name,
  salesCount: 7,
  revenue: percentage * 1000,
  cost: percentage * 750,
  profit: percentage * 250,
  profitMargin: 25,
  percentage,
});

const openReport = async (slug: string) => {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: `/reports/${slug}` });
};

const button = (name: string | RegExp) => screen.findByRole('button', { name });
const press = async (name: string | RegExp) => fireEvent.press(await button(name));
const lastQuery = () => api.reportQueries.at(-1)?.query;
const pullToRefresh = () =>
  act(async () => {
    screen.getByTestId('report').props.refreshControl.props.onRefresh();
  });
const exportButton = () => screen.getByRole('button', { name: 'Exportar' });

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
  mockFiles.clear();
  api = fakeApi();
  api.stores = [STORE];
  api.salesReports.set('sales/detailed', detailed);
  serveWith(api);
  await signOut();
  queryClient.clear();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('quién ve Reportes', () => {
  it('el propietario los abre desde Más, agrupados como en la web', async () => {
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app');
    await press(/^Más, tab/);
    await press(/^Reportes/);

    expect(await screen.findByRole('header', { name: 'Ventas' })).toBeTruthy();
    const names = screen.getAllByRole('button', { name: /^Ventas (detalladas|por)/ }).map((row) => row.props.accessibilityLabel);
    expect(names.map((name: string) => name.split(',')[0])).toEqual([
      'Ventas detalladas',
      'Ventas por producto',
      'Ventas por categoría',
      'Ventas por método de pago',
      'Ventas por vendedor',
    ]);

    expect(screen.getByRole('header', { name: 'Financieros' })).toBeTruthy();
    const financial = screen
      .getAllByRole('button', { name: /^(Estado de resultados|Análisis de rentabilidad|Entradas y salidas de dinero)/ })
      .map((row) => row.props.accessibilityLabel.split(',')[0]);
    expect(financial).toEqual(['Estado de resultados', 'Análisis de rentabilidad', 'Entradas y salidas de dinero']);

    await press(/^Ventas detalladas/);
    expect(await screen.findByText('812 ventas')).toBeTruthy();
  });

  it('el administrador no los ve en Más', async () => {
    api.role = 'ADMIN';
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app');
    await press(/^Más, tab/);

    expect(await button(/^Mi perfil/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Reportes/ })).toBeNull();
  });

  it.each(['/reports', '/reports/sales-detailed', '/reports/profit-loss', '/reports/profitability', '/reports/cash-flow'])('el administrador que llega a %s vuelve al Inicio y no pide nada', async (initialUrl) => {
    api.role = 'ADMIN';
    await signIn(ME.user.email, PASSWORD);

    await renderRouter('./src/app', { initialUrl });

    expect(await screen.findByLabelText('Portada')).toBeTruthy();
    expect(screen.queryByText('Ventas detalladas')).toBeNull();
    expect(api.reportQueries).toEqual([]);
  });

  it('una dirección de un reporte que no existe lleva a la lista', async () => {
    await openReport('no-existe');

    expect(await button(/^Ventas detalladas/)).toBeTruthy();
  });
});

describe('plantilla de reporte: fechas y tienda', () => {
  it('abre en Este mes, con los días de Colombia', async () => {
    await openReport('sales-detailed');

    expect(await screen.findByText('812 ventas')).toBeTruthy();
    expect(lastQuery()).toEqual({ from: '2026-12-01', to: '2026-12-20' });
    expect(screen.getByRole('radio', { name: 'Este mes' })).toBeChecked();
    expect(screen.getByText('1 – 20 dic 2026')).toBeTruthy();
  });

  it.each([
    ['Hoy', '2026-12-20', '2026-12-20'],
    ['7 días', '2026-12-14', '2026-12-20'],
    ['Mes pasado', '2026-11-01', '2026-11-30'],
  ])('%s pide sus días', async (name, from, to) => {
    await openReport('sales-detailed');
    await fireEvent.press(await screen.findByRole('radio', { name }));

    await waitFor(() => expect(lastQuery()).toEqual({ from, to }));
    expect(screen.getByRole('radio', { name })).toBeChecked();
  });

  it('Rango se escoge en el calendario y se lee en el botón', async () => {
    await openReport('sales-detailed');
    await fireEvent.press(await screen.findByRole('radio', { name: 'Rango' }));

    expect(await screen.findByText('Diciembre 2026')).toBeTruthy();
    expect(screen.getByRole('button', { name: '21 dic 2026' })).toBeDisabled();
    await press('Mes anterior');
    await press('28 nov 2026');
    await press('Mes siguiente');
    await press('15 dic 2026');
    await press('Ver 28 nov al 15 dic');

    await waitFor(() => expect(lastQuery()).toEqual({ from: '2026-11-28', to: '2026-12-15' }));
    expect(screen.getByRole('radio', { name: 'Rango · 28 nov – 15 dic' })).toBeChecked();
  });

  it('un rango más largo de lo que lee la API no se puede aplicar', async () => {
    await openReport('sales-detailed');
    await fireEvent.press(await screen.findByRole('radio', { name: 'Rango' }));
    for (let month = 0; month < 13; month += 1) await press('Mes anterior');
    await press('1 nov 2025');

    expect(screen.getByText(/como máximo 366 días/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Ver / })).toBeDisabled();
  });

  it('Cancelar deja el filtro como estaba', async () => {
    await openReport('sales-detailed');
    await fireEvent.press(await screen.findByRole('radio', { name: 'Rango' }));
    await press('5 dic 2026');
    await press('Cancelar');

    expect(screen.getByRole('radio', { name: 'Este mes' })).toBeChecked();
    expect(screen.queryByText('Escoger fechas')).toBeNull();
  });

  it('la tienda se escoge como en el Inicio', async () => {
    await openReport('sales-detailed');
    await press('Tienda: Todas las tiendas. Cambiar');
    await press(STORE.name);

    await waitFor(() => expect(lastQuery()).toEqual({ from: '2026-12-01', to: '2026-12-20', storeId: STORE.id }));
  });
});

describe('plantilla de reporte: sin red y sin datos', () => {
  it('sin red avisa, no deja exportar y Reintentar lo trae', async () => {
    api.offlinePaths.add('/api/v1/reports/sales/detailed');
    await openReport('sales-detailed');

    expect(await screen.findByText(OFFLINE_MESSAGE, {}, { timeout: 5000 })).toBeTruthy();
    expect(exportButton()).toBeDisabled();

    api.offlinePaths.clear();
    await press('Reintentar');
    expect(await screen.findByText('812 ventas')).toBeTruthy();
  });

  it('un período sin ventas lo dice', async () => {
    api.salesReports.set('sales/detailed', {
      summary: { totalSales: 0, totalRevenue: 0, totalCost: 0, totalProfit: 0, profitMargin: 0, averageTicket: 0, totalItems: 0 },
      data: [],
    });
    await openReport('sales-detailed');

    expect(await screen.findByText('No hay datos en este período')).toBeTruthy();
    expect(screen.queryByText('0 ventas')).toBeNull();
  });
});

describe('exportar y compartir', () => {
  it('baja el Excel con los filtros del reporte y abre el menú de compartir', async () => {
    await openReport('sales-detailed');
    await screen.findByText('812 ventas');
    await press('Tienda: Todas las tiendas. Cambiar');
    await press(STORE.name);
    await waitFor(() => expect(exportButton()).toBeEnabled());

    await press('Exportar');

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(api.exportQueries).toEqual([
      { report: 'sales/detailed', query: { from: '2026-12-01', to: '2026-12-20', storeId: STORE.id } },
    ]);
    const [uri, options] = share.mock.calls[0] ?? [];
    expect(uri).toMatch(/\/sales-detailed-2026-12-01_2026-12-20\.xlsx$/);
    expect(options).toMatchObject({ mimeType: XLSX });
    expect([...(mockFiles.get(uri ?? '') ?? [])]).toEqual([80, 75, 3, 4]);
  });

  it('está desactivado mientras el reporte carga y mientras se exporta', async () => {
    let load = () => {};
    let release = () => {};
    api.holdReports = new Promise((resolve) => {
      load = resolve;
    });
    api.holdExports = new Promise((resolve) => {
      release = resolve;
    });
    await openReport('sales-detailed');
    expect(await screen.findByLabelText('Cargando el reporte')).toBeTruthy();
    expect(exportButton()).toBeDisabled();
    await act(async () => load());
    await screen.findByText('812 ventas');

    await press('Exportar');
    await waitFor(() => expect(exportButton()).toBeBusy());
    expect(exportButton()).toBeDisabled();

    await act(async () => release());
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(exportButton()).toBeEnabled());
  });

  it('si falla avisa sin quitar el reporte y Reintentar lo comparte', async () => {
    api.offlinePaths.add('/api/v1/reports/sales/detailed/export');
    await openReport('sales-detailed');
    await screen.findByText('812 ventas');
    await press('Exportar');

    expect(await screen.findByText('No se pudo generar el Excel. Revisa tu conexión e inténtalo de nuevo.')).toBeTruthy();
    expect(screen.getByText('812 ventas')).toBeTruthy();
    expect(share).not.toHaveBeenCalled();

    api.offlinePaths.clear();
    await press('Reintentar');
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText(/No se pudo generar el Excel/)).toBeNull());
  });

  it('el aviso se cierra y no culpa a la conexión cuando falla el servidor', async () => {
    api.failExports = true;
    await openReport('sales-detailed');
    await screen.findByText('812 ventas');
    await press('Exportar');

    expect(await screen.findByText('No se pudo generar el Excel. Error interno')).toBeTruthy();
    await press('Cerrar');
    await waitFor(() => expect(screen.queryByText(/No se pudo generar el Excel/)).toBeNull());
  });

  it('si el teléfono no abre el menú de compartir también avisa', async () => {
    share.mockRejectedValueOnce(new Error('no activity'));
    await openReport('sales-detailed');
    await screen.findByText('812 ventas');
    await press('Exportar');

    expect(await screen.findByText('No se pudo compartir el Excel. Inténtalo de nuevo.')).toBeTruthy();
  });

  it('si cambian los filtros a mitad de la exportación no comparte el archivo de los filtros anteriores', async () => {
    let release = () => {};
    api.holdExports = new Promise((resolve) => {
      release = resolve;
    });
    await openReport('sales-detailed');
    await screen.findByText('812 ventas');
    await press('Exportar');
    await waitFor(() => expect(api.exportQueries).toHaveLength(1));

    await fireEvent.press(screen.getByRole('radio', { name: 'Hoy' }));
    await act(async () => release());

    await waitFor(() => expect(exportButton()).toBeEnabled());
    expect(share).not.toHaveBeenCalled();
  });

  it('si la persona sale del reporte no le abre el menú en otra pantalla', async () => {
    let release = () => {};
    api.holdExports = new Promise((resolve) => {
      release = resolve;
    });
    await openReport('sales-detailed');
    await screen.findByText('812 ventas');
    await press('Exportar');
    await waitFor(() => expect(api.exportQueries).toHaveLength(1));

    await act(async () => router.replace('/reports'));
    await act(async () => release());

    expect(await button(/^Ventas por producto/)).toBeTruthy();
    expect(share).not.toHaveBeenCalled();
  });
});

describe('reportes de ventas: las cifras que manda la API, en pesos sin centavos', () => {
  it('ventas detalladas', async () => {
    await openReport('sales-detailed');

    for (const [name, value] of [
      ['Total ventas', '812 ventas'],
      ['Ingresos totales', /^\$\s28\.640\.000$/],
      ['Ganancia neta', /^\$\s7\.480\.000$/],
      ['Ticket promedio', /^\$\s35\.271$/],
      ['Margen de ganancia', '26,1 %'],
      ['Artículos vendidos', '2.946'],
      ['Costo total', /^\$\s21\.160\.000$/],
    ] as const) {
      expect(within(await screen.findByLabelText(name)).getByText(value)).toBeTruthy();
    }
    const trend = screen.getByLabelText(/^Gráfica de la tendencia de ventas/).props.accessibilityLabel;
    expect(trend).toMatch(/1 dic: Ingresos \$\s14\.000\.000, Ganancia \$\s4\.000\.000; 2 dic: Ingresos \$\s14\.640\.000/);
  });

  it('ventas por producto: totales, los 3 primeros, los 10 primeros y el detalle completo', async () => {
    api.salesReports.set('sales/by-product', {
      data: Array.from({ length: 12 }, (_, index) => soldProduct(`Producto ${index + 1}`, 1200000 - index * 100000)),
    } satisfies SalesByProductReport);
    await openReport('sales-by-product');

    expect(within(await screen.findByLabelText('Productos vendidos')).getByText('12 productos')).toBeTruthy();
    expect(within(screen.getByLabelText('Ingresos totales')).getByText(/^\$\s7\.800\.000$/)).toBeTruthy();
    expect(within(screen.getByLabelText('Ganancia total')).getByText(/^\$\s3\.900\.000$/)).toBeTruthy();
    expect(within(screen.getByLabelText('Los 3 productos con más ingresos')).getAllByText(/^Producto/)).toHaveLength(3);
    expect(within(screen.getByLabelText('Los 10 productos con más ingresos')).getAllByText(/^Producto/)).toHaveLength(10);
    const list = within(screen.getByLabelText('Detalle de productos'));
    expect(list.getAllByText(/^Producto/)).toHaveLength(5);

    await press('Ver los 12 productos');
    expect(list.getAllByText(/^Producto/)).toHaveLength(12);
  });

  it('un detalle muy largo se abre por partes', async () => {
    api.salesReports.set('sales/by-product', {
      data: Array.from({ length: 107 }, (_, index) => soldProduct(`Producto ${index + 1}`, 1000)),
    } satisfies SalesByProductReport);
    await openReport('sales-by-product');
    const list = within(await screen.findByLabelText('Detalle de productos'));

    await press('Ver 100 más');
    expect(list.getAllByText(/^Producto/)).toHaveLength(105);
    await press('Ver los 107 productos');
    expect(list.getAllByText(/^Producto/)).toHaveLength(107);
    await press('Ver menos');
    expect(list.getAllByText(/^Producto/)).toHaveLength(5);
  });

  it.each([
    ['liquor_store', /750 ml · 35 % alcohol/],
    ['shoe_store', /Talla 40 · Color Negro/],
  ] as const)('ventas por producto dice lo propio del giro %s', async (businessType, text) => {
    api.businessType = businessType;
    api.salesReports.set('sales/by-product', {
      data: [soldProduct('Uno', 1000, { volume: 750, alcoholGrade: 35, size: '40', color: 'Negro' })],
    } satisfies SalesByProductReport);
    await openReport('sales-by-product');

    expect(await within(await screen.findByLabelText('Detalle de productos')).findByText(text)).toBeTruthy();
  });

  it('ventas por categoría: junta las pequeñas en la distribución y las lista todas', async () => {
    api.salesReports.set('sales/by-category', {
      data: [30, 20, 15, 12, 10, 8, 5].map((percentage, index) => category(`Categoría ${index + 1}`, percentage)),
    } satisfies SalesByCategoryReport);
    await openReport('sales-by-category');

    const distribution = within(await screen.findByLabelText('Distribución por categoría'));
    expect(distribution.getByText('30,0 %')).toBeTruthy();
    expect(distribution.getByText('Otras 2 categorías')).toBeTruthy();
    expect(distribution.getByText('13,0 %')).toBeTruthy();
    expect(within(screen.getByLabelText('Categorías')).getByText('7 categorías')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ver las 7 categorías' })).toBeTruthy();
    const comparison = screen.getByLabelText(/^Gráfica de la comparación de categorías/).props.accessibilityLabel;
    expect(comparison).toMatch(/Categoría 1: Ingresos \$\s30\.000, Ganancia \$\s7\.500/);
    expect(comparison).toContain('Categoría 5');
    expect(comparison).not.toContain('Categoría 6');
  });

  it('ventas por método de pago', async () => {
    api.salesReports.set('sales/by-payment-method', {
      data: [
        { paymentMethodId: 'm1', paymentMethodName: 'Nequi', paymentType: 'TRANSFER', transactionCount: 3, totalAmount: 60000, averageTicket: 20000, percentage: 60 },
        { paymentMethodId: 'm2', paymentMethodName: 'Billetes', paymentType: 'CASH', transactionCount: 1, totalAmount: 40000, averageTicket: 40000, percentage: 40 },
      ],
    } satisfies SalesByPaymentMethodReport);
    await openReport('sales-by-payment-method');

    expect(within(await screen.findByLabelText('Métodos de pago')).getByText('2 métodos')).toBeTruthy();
    expect(within(screen.getByLabelText('Transacciones')).getByText('4 pagos')).toBeTruthy();
    expect(within(screen.getByLabelText('Monto total')).getByText(/^\$\s100\.000$/)).toBeTruthy();
    const list = within(screen.getByLabelText('Detalle de métodos de pago'));
    expect(list.getByText(/^Transferencia · 3 transacciones · Ticket \$\s20\.000$/)).toBeTruthy();
    expect(list.getByText(/^Efectivo · 1 transacción · Ticket \$\s40\.000$/)).toBeTruthy();
  });

  it('ventas por vendedor', async () => {
    api.salesReports.set('sales/by-seller', {
      data: [
        { sellerId: 'v1', sellerName: 'Sandra Ríos', salesCount: 3, totalRevenue: 90000, averageTicket: 30000, totalItems: 9 },
        { sellerId: 'v2', sellerName: 'Julián Peña', salesCount: 1, totalRevenue: 10000, averageTicket: 10000, totalItems: 1 },
      ],
    } satisfies SalesBySellerReport);
    await openReport('sales-by-seller');

    expect(within(await screen.findByLabelText('Vendedores')).getByText('2 vendedores')).toBeTruthy();
    expect(within(screen.getByLabelText('Total ventas')).getByText('4 ventas')).toBeTruthy();
    expect(within(screen.getByLabelText('Artículos vendidos')).getByText('10 artículos')).toBeTruthy();
    expect(within(screen.getByLabelText('Puesto de los vendedores por ingresos')).getByText('1 venta')).toBeTruthy();
    expect(
      within(screen.getByLabelText('Detalle de vendedores')).getByText(/^3 ventas · 9 artículos · Ticket \$\s30\.000$/),
    ).toBeTruthy();
  });

  it('al deslizar para actualizar sale también el vendedor nuevo', async () => {
    const seller = (sellerName: string, totalRevenue: number): SalesBySellerReport['data'][number] => ({
      sellerId: sellerName, sellerName, salesCount: 1, totalRevenue, averageTicket: totalRevenue, totalItems: 1,
    });
    const data = [seller('Sandra Ríos', 90000), seller('Julián Peña', 10000)];
    api.salesReports.set('sales/by-seller', { data } satisfies SalesBySellerReport);
    await openReport('sales-by-seller');
    expect(within(await screen.findByLabelText('Detalle de vendedores')).queryByText('Marta Gil')).toBeNull();

    api.salesReports.set('sales/by-seller', { data: [...data, seller('Marta Gil', 5000)] } satisfies SalesBySellerReport);
    await pullToRefresh();

    expect(await within(screen.getByLabelText('Detalle de vendedores')).findByText('Marta Gil')).toBeTruthy();
  });

  it('un detalle abierto completo sigue completo al actualizar', async () => {
    const data = [30, 20, 15, 12, 10, 8].map((percentage, index) => category(`Categoría ${index + 1}`, percentage));
    api.salesReports.set('sales/by-category', { data } satisfies SalesByCategoryReport);
    await openReport('sales-by-category');
    await press('Ver las 6 categorías');

    api.salesReports.set('sales/by-category', { data: [...data, category('Categoría 7', 5)] } satisfies SalesByCategoryReport);
    await pullToRefresh();

    expect(await within(screen.getByLabelText('Detalle de categorías')).findByText('Categoría 7')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ver menos' })).toBeTruthy();
  });
});

const profitLoss: ProfitLossReport = {
  summary: {
    totalRevenue: 28640000,
    costOfGoodsSold: 21160000,
    grossProfit: 7480000,
    grossMargin: 26.12,
    operatingExpenses: 4285000,
    expensesByCategory: [
      { categoryId: 'e1', categoryName: 'Arriendo', amount: 1800000 },
      { categoryId: 'e2', categoryName: 'Nómina', amount: 1650000 },
      { categoryId: 'e3', categoryName: 'Servicios públicos', amount: 835000 },
    ],
    loanInterest: 0,
    writtenOff: 0,
    recovered: 0,
    lostBalances: 0,
    netProfit: 3195000,
    netMargin: 11.16,
  },
  data: [
    { period: '2026-11-30', revenue: 9000000, cogs: 6700000, grossProfit: 2300000, operatingExpenses: 1600000, loanInterest: 0, lostBalances: 0, netProfit: 700000 },
    { period: '2026-12-07', revenue: 9800000, cogs: 7200000, grossProfit: 2600000, operatingExpenses: 1300000, loanInterest: 0, lostBalances: 0, netProfit: 1300000 },
    { period: '2026-12-14', revenue: 9840000, cogs: 7260000, grossProfit: 2580000, operatingExpenses: 1385000, loanInterest: 0, lostBalances: 0, netProfit: 1195000 },
  ],
};

const lossMaking: ProfitLossReport = {
  summary: {
    totalRevenue: 100000,
    costOfGoodsSold: 80000,
    grossProfit: 20000,
    grossMargin: 20,
    operatingExpenses: 95000,
    expensesByCategory: [{ categoryId: 'e1', categoryName: 'Arriendo', amount: 95000 }],
    loanInterest: 0,
    writtenOff: 0,
    recovered: 0,
    lostBalances: 0,
    netProfit: -75000,
    netMargin: -75,
  },
  data: [{ period: '2026-12-20', revenue: 100000, cogs: 80000, grossProfit: 20000, operatingExpenses: 95000, loanInterest: 0, lostBalances: 0, netProfit: -75000 }],
};

const cashFlow: CashFlowReport = {
  summary: {
    cashInflows: 28120000,
    loanInflows: 0,
    expenseOutflows: 2635000,
    supplierPaymentOutflows: 1650000,
    loanPaymentOutflows: 0,
    cashOutflows: 4285000,
    netCashFlow: 23835000,
    cashByMethod: [
      { method: 'Efectivo', amount: 15466000 },
      { method: 'Transferencia', amount: 12654000 },
    ],
    outflowsByMethod: [
      { method: 'Transferencia', amount: 3450000 },
      { method: 'Efectivo', amount: 835000 },
    ],
  },
  data: [
    { period: '2026-11-30', inflows: 8400000, outflows: 1500000, expenseOutflows: 900000, supplierPaymentOutflows: 600000, loanInflows: 0, loanPaymentOutflows: 0, net: 6900000 },
    { period: '2026-12-07', inflows: 9700000, outflows: 1300000, expenseOutflows: 800000, supplierPaymentOutflows: 500000, loanInflows: 0, loanPaymentOutflows: 0, net: 8400000 },
  ],
};

const profitableProduct = (
  name: string,
  revenue: number,
  margin: number,
): ProfitabilityReport['byProduct'][number] => ({
  productId: `p-${name}`,
  productName: name,
  units: 10,
  revenue,
  cost: revenue - (revenue * margin) / 100,
  profit: (revenue * margin) / 100,
  margin,
});

const profitabilityReport: ProfitabilityReport = {
  summary: { averageMargin: 26.12, topMarginProduct: 'Jabón de barra', topRevenueProduct: 'Arroz blanco' },
  byProduct: [
    profitableProduct('Jabón de barra', 575000, 42),
    profitableProduct('Arroz blanco', 2240000, 22.8),
    profitableProduct('Huevos AA', 1488000, 12),
    profitableProduct('Sal gruesa', 100000, -8),
  ],
  byCategory: [
    { categoryId: 'c1', categoryName: 'Granos', revenue: 7160000, cost: 5580000, profit: 1580000, margin: 22.1 },
    { categoryId: null, categoryName: 'Sin Categoría', revenue: 90000, cost: 100000, profit: -10000, margin: -11.11 },
  ],
};

const card = async (name: string) => within(await screen.findByLabelText(name));
const money = (amount: string) => new RegExp(`^${amount.startsWith('-') ? '-' : ''}\\$\\s${amount.replace('-', '').replaceAll('.', '\\.')}$`);

describe('estado de resultados', () => {
  beforeEach(() => {
    api.salesReports.set('financial/profit-loss', profitLoss);
  });

  it('muestra las cifras de la API y la tendencia por semanas', async () => {
    await openReport('profit-loss');

    expect((await card('Ingresos totales')).getByText(money('28.640.000'))).toBeTruthy();
    expect((await card('Ganancia bruta')).getByText(money('7.480.000'))).toBeTruthy();
    expect((await card('Margen bruto')).getByText('26,1 %')).toBeTruthy();
    expect((await card('Ganancia neta')).getByText(money('3.195.000'))).toBeTruthy();
    expect((await card('Costo de ventas')).getByText(money('21.160.000'))).toBeTruthy();
    expect((await card('Margen neto')).getByText('11,2 %')).toBeTruthy();
    expect((await card('Gastos de operación')).getByText(money('4.285.000'))).toBeTruthy();
    const trend = screen.getByLabelText(/^Gráfica de la tendencia de pérdidas y ganancias/).props.accessibilityLabel;
    expect(trend).toMatch(/1–6 dic: Ingresos \$\s9\.000\.000, Costo \$\s6\.700\.000, Ganancia bruta/);
    expect(trend).toContain('14–20 dic');
    const ledger = await card('Desglose del estado de resultados');
    expect(ledger.getByText(money('-21.160.000'))).toBeTruthy();
    expect(ledger.getByText(money('-4.285.000'))).toBeTruthy();
    expect(ledger.getByText('Arriendo')).toBeTruthy();
    expect((await card('Gastos de operación por categoría')).getByText(money('1.650.000'))).toBeTruthy();
    expect(screen.queryByText(/gastos generales/)).toBeNull();
  });

  it('dibuja la pérdida: ganancia neta negativa', async () => {
    api.salesReports.set('financial/profit-loss', lossMaking);
    await openReport('profit-loss');

    expect((await card('Ganancia neta')).getByText(money('-75.000'))).toBeTruthy();
    expect((await card('Margen neto')).getByText('-75,0 %')).toBeTruthy();
    expect((await card('Desglose del estado de resultados')).getByText(money('-75.000'))).toBeTruthy();
    const trend = screen.getByLabelText(/^Gráfica de la tendencia de pérdidas y ganancias/).props.accessibilityLabel;
    expect(trend).toMatch(/Ganancia neta -\$\s75\.000/);
  });

  describe('saldos perdidos', () => {
    const withLost = (lost: { writtenOff: number; recovered: number; lostBalances: number }, netProfit: number): ProfitLossReport => ({
      ...profitLoss,
      summary: { ...profitLoss.summary, ...lost, netProfit },
    });

    it('diciembre: resta lo dado por perdido, en rojo y con la ganancia neta de la API', async () => {
      api.salesReports.set(
        'financial/profit-loss',
        withLost({ writtenOff: 80000, recovered: 0, lostBalances: -80000 }, 4635700),
      );
      await openReport('profit-loss');

      expect((await card('Saldos perdidos')).getByText(/^− \$\s80\.000$/)).toBeTruthy();
      expect((await card('Ganancia neta')).getByText(money('4.635.700'))).toBeTruthy();
      const ledger = await card('Desglose del estado de resultados');
      expect(ledger.getByText('(-) Saldos perdidos')).toBeTruthy();
      expect(ledger.getAllByText(/^− \$\s80\.000$/)).toHaveLength(2);
      expect(ledger.getByText('Dados por perdidos')).toBeTruthy();
      expect(ledger.getByText('Recuperados')).toBeTruthy();
      expect(ledger.getByText(/^\$\s0$/)).toBeTruthy();
      expect(screen.getByText('Lo dado por perdido en el período, menos lo recuperado.')).toBeTruthy();
    });

    it('febrero: lo recuperado suma, en verde y con el signo más', async () => {
      api.salesReports.set(
        'financial/profit-loss',
        withLost({ writtenOff: 0, recovered: 50000, lostBalances: 50000 }, 1650000),
      );
      await openReport('profit-loss');

      expect((await card('Saldos perdidos')).getByText(/^\+ \$\s50\.000$/)).toBeTruthy();
      expect((await card('Ganancia neta')).getByText(money('1.650.000'))).toBeTruthy();
      const ledger = await card('Desglose del estado de resultados');
      expect(ledger.getByText('(+) Saldos perdidos')).toBeTruthy();
      expect(ledger.getAllByText(/^\+ \$\s50\.000$/)).toHaveLength(2);
      expect(ledger.getByText(/^\$\s0$/)).toBeTruthy();
    });

    it('un período sin saldos perdidos muestra la línea en cero y no la desglosa', async () => {
      await openReport('profit-loss');

      expect((await card('Saldos perdidos')).getByText(/^\$\s0$/)).toBeTruthy();
      const ledger = await card('Desglose del estado de resultados');
      expect(ledger.getByText('(-) Saldos perdidos')).toBeTruthy();
      expect(ledger.queryByText('Dados por perdidos')).toBeNull();
      expect(screen.getByText('Nada dado por perdido ni recuperado en el período.')).toBeTruthy();
    });

    it('marcado y deshecho el mismo día queda en cero pero muestra las dos partes', async () => {
      api.salesReports.set(
        'financial/profit-loss',
        withLost({ writtenOff: 80000, recovered: 80000, lostBalances: 0 }, 3195000),
      );
      await openReport('profit-loss');

      const ledger = await card('Desglose del estado de resultados');
      expect(ledger.getByText('Dados por perdidos')).toBeTruthy();
      expect(ledger.getByText(/^\+ \$\s80\.000$/)).toBeTruthy();
    });

    it('«Ver saldos perdidos» abre Cuentas por cobrar en Perdidos', async () => {
      api.salesReports.set(
        'financial/profit-loss',
        withLost({ writtenOff: 80000, recovered: 0, lostBalances: -80000 }, 4635700),
      );
      await openReport('profit-loss');
      await press('Ver saldos perdidos');

      expect(screen).toHavePathname('/accounts-receivable');
      expect(screen).toHaveSearchParams({ filtro: 'perdidos' });
    });

    it('«Ver saldos perdidos» con una tienda escogida lleva la tienda', async () => {
      api.salesReports.set(
        'financial/profit-loss',
        withLost({ writtenOff: 80000, recovered: 0, lostBalances: -80000 }, 4635700),
      );
      await openReport('profit-loss');
      await press('Tienda: Todas las tiendas. Cambiar');
      await press(STORE.name);
      await waitFor(() => expect(lastQuery()).toMatchObject({ storeId: STORE.id }));
      await press('Ver saldos perdidos');

      expect(screen).toHavePathname('/accounts-receivable');
      expect(screen).toHaveSearchParams({ filtro: 'perdidos', storeId: STORE.id });
    });
  });

  it('con una tienda avisa que no incluye los gastos generales', async () => {
    await openReport('profit-loss');
    await press('Tienda: Todas las tiendas. Cambiar');
    await press(STORE.name);

    expect(await screen.findAllByText(/No incluye los gastos generales del negocio/)).not.toHaveLength(0);
  });

  it('Ver gastos abre Gastos con el mismo rango y tienda', async () => {
    await openReport('profit-loss');
    await press('Tienda: Todas las tiendas. Cambiar');
    await press(STORE.name);
    await waitFor(() => expect(lastQuery()).toMatchObject({ storeId: STORE.id }));
    await fireEvent.press((await screen.findAllByRole('button', { name: 'Ver gastos' }))[0]!);

    await waitFor(() =>
      expect(Object.fromEntries(api.expenseQueries.at(-1) ?? [])).toMatchObject({
        from: '2026-12-01',
        to: '2026-12-20',
        storeId: STORE.id,
      }),
    );
  });
});

describe('préstamos en los reportes financieros', () => {
  it('Pérdidas y ganancias resta los intereses y otros cobros antes de la ganancia neta', async () => {
    api.salesReports.set('financial/profit-loss', {
      summary: {
        totalRevenue: 100000,
        costOfGoodsSold: 60000,
        grossProfit: 40000,
        grossMargin: 40,
        operatingExpenses: 10000,
        expensesByCategory: [],
        loanInterest: 400000,
        writtenOff: 0,
        recovered: 0,
        lostBalances: 0,
        netProfit: -370000,
        netMargin: -370,
      },
      data: [{ period: '2026-12-14', revenue: 100000, cogs: 60000, grossProfit: 40000, operatingExpenses: 10000, loanInterest: 400000, lostBalances: 0, netProfit: -370000 }],
    } satisfies ProfitLossReport);
    await openReport('profit-loss');

    const ledger = await card('Desglose del estado de resultados');
    expect(ledger.getByText('(-) Intereses y otros cobros')).toBeTruthy();
    expect(ledger.getByText(money('-400.000'))).toBeTruthy();
    expect(ledger.getByText(money('-370.000'))).toBeTruthy();
  });

  it('Entradas y salidas sin pagos de préstamos no muestra su tarjeta', async () => {
    api.salesReports.set('financial/cash-flow', cashFlow);
    await openReport('cash-flow');

    await card('Pagos a proveedores');
    expect(screen.queryByLabelText('Pagos de préstamos')).toBeNull();
  });

  it('Pérdidas y ganancias explica que solo restan los intereses y otros cobros', async () => {
    api.salesReports.set('financial/profit-loss', { ...profitLoss, summary: { ...profitLoss.summary, loanInterest: 50000 } });
    await openReport('profit-loss');

    await card('Desglose del estado de resultados');
    expect(screen.getByText(/Solo restan los intereses y otros cobros/)).toBeTruthy();
  });

  it('Pérdidas y ganancias sin préstamos no muestra la línea', async () => {
    api.salesReports.set('financial/profit-loss', profitLoss);
    await openReport('profit-loss');

    await card('Desglose del estado de resultados');
    expect(screen.queryByText('(-) Intereses y otros cobros')).toBeNull();
  });

  it('Entradas y salidas muestra el préstamo recibido y los pagos de préstamos en su línea', async () => {
    api.salesReports.set('financial/cash-flow', {
      summary: {
        cashInflows: 9900000,
        loanInflows: 9800000,
        expenseOutflows: 10000,
        supplierPaymentOutflows: 0,
        loanPaymentOutflows: 1000000,
        cashOutflows: 1010000,
        netCashFlow: 8890000,
        cashByMethod: [{ method: 'Efectivo', amount: 9900000 }],
        outflowsByMethod: [{ method: 'Tarjeta', amount: 1000000 }, { method: 'Efectivo', amount: 10000 }],
      },
      data: [{ period: '2026-12-14', inflows: 9900000, outflows: 1010000, expenseOutflows: 10000, supplierPaymentOutflows: 0, loanInflows: 9800000, loanPaymentOutflows: 1000000, net: 8890000 }],
    } satisfies CashFlowReport);
    await openReport('cash-flow');

    expect((await card('Pagos de préstamos')).getByText(money('1.000.000'))).toBeTruthy();
    const ledger = await card('Resumen de entradas y salidas');
    expect(ledger.getByText('Préstamos recibidos (ya están en las entradas)')).toBeTruthy();
    expect(ledger.getByText(money('9.800.000'))).toBeTruthy();
    expect(ledger.getByText('Pagos de préstamos')).toBeTruthy();
    expect(ledger.getByText(money('-1.000.000'))).toBeTruthy();
    expect(ledger.getByText(money('8.890.000'))).toBeTruthy();
  });
});

describe('análisis de rentabilidad', () => {
  beforeEach(() => {
    api.salesReports.set('financial/profitability', profitabilityReport);
  });

  it('muestra el resumen, los de más margen e ingresos y las listas', async () => {
    await openReport('profitability');

    expect((await card('Margen promedio')).getByText('26,1 %')).toBeTruthy();
    const margin = await card('Mayor margen');
    expect(margin.getByText('Jabón de barra')).toBeTruthy();
    expect(margin.getByText('42,0 %')).toBeTruthy();
    const revenue = await card('Mayor ingreso');
    expect(revenue.getByText('Arroz blanco')).toBeTruthy();
    expect(revenue.getByText(money('2.240.000'))).toBeTruthy();
    const byRevenue = await card('Los 10 productos con más ingresos');
    expect(byRevenue.getAllByText(/Arroz|Huevos|Jabón|Sal/).map((node) => node.props.children)).toEqual([
      'Arroz blanco',
      'Huevos AA',
      'Jabón de barra',
      'Sal gruesa',
    ]);
    const products = await card('Rentabilidad por producto');
    expect(products.getByText('4 productos')).toBeTruthy();
    expect(products.getByText(/^10 uds · Ingresos \$\s575\.000 · Costo \$\s333\.500$/)).toBeTruthy();
    expect((await card('Rentabilidad por categoría')).getByText('2 categorías')).toBeTruthy();
  });

  it('dibuja las pérdidas de productos y categorías', async () => {
    await openReport('profitability');

    expect((await card('Los 10 productos con más margen')).getByText('-8,0 %')).toBeTruthy();
    expect((await card('Rentabilidad por producto')).getByText(money('-8.000'))).toBeTruthy();
    expect((await card('Rentabilidad por categoría')).getByText(money('-10.000'))).toBeTruthy();
  });
});

describe('entradas y salidas de dinero', () => {
  beforeEach(() => {
    api.salesReports.set('financial/cash-flow', cashFlow);
  });

  it('muestra entradas, gastos, pagos a proveedores, neto y los medios de pago', async () => {
    await openReport('cash-flow');

    expect((await card('Entradas')).getByText(money('28.120.000'))).toBeTruthy();
    expect((await card('Gastos')).getByText(money('2.635.000'))).toBeTruthy();
    expect((await card('Pagos a proveedores')).getByText(money('1.650.000'))).toBeTruthy();
    expect((await card('Neto')).getByText(money('23.835.000'))).toBeTruthy();
    const trend = screen.getByLabelText(/^Gráfica de la tendencia de entradas y salidas/).props.accessibilityLabel;
    expect(trend).toMatch(/1–6 dic: Entradas \$\s8\.400\.000, Salidas \$\s1\.500\.000, Neto/);
    const distribution = await card('Distribución por método de pago');
    expect(distribution.getByText('55,0 %')).toBeTruthy();
    expect(distribution.getByText(money('15.466.000'))).toBeTruthy();
    const outflows = await card('Salidas por medio de pago');
    expect(outflows.getByText('Gastos, pagos a proveedores y pagos de préstamos de todo el negocio')).toBeTruthy();
    expect(outflows.getByText(money('3.450.000'))).toBeTruthy();
    expect(outflows.getByText('80,5 %')).toBeTruthy();
    const summary = await card('Resumen de entradas y salidas');
    expect(summary.getByText(money('-2.635.000'))).toBeTruthy();
    expect(summary.getByText(money('-1.650.000'))).toBeTruthy();
    expect(summary.getByText(money('-4.285.000'))).toBeTruthy();
    expect(screen.getByText(/Las compras, los retiros de caja, las devoluciones y las rebajas de proveedores no cuentan como salidas\./)).toBeTruthy();
    expect(screen.queryByText(/Flujo de caja/i)).toBeNull();
  });

  it('con una tienda avisa que no entran los pagos a proveedores ni los préstamos', async () => {
    await openReport('cash-flow');
    await press('Tienda: Todas las tiendas. Cambiar');
    await press(STORE.name);

    expect(
      await screen.findByText('Gastos de esta tienda. No incluye los gastos generales del negocio, los pagos a proveedores ni los préstamos'),
    ).toBeTruthy();
    expect(screen.getByText(/ni los préstamos\.$/)).toBeTruthy();
  });

  it('con más salidas que entradas el neto es negativo', async () => {
    api.salesReports.set('financial/cash-flow', {
      summary: {
        cashInflows: 0,
        loanInflows: 0,
        expenseOutflows: 20000,
        supplierPaymentOutflows: 30000,
        loanPaymentOutflows: 0,
        cashOutflows: 50000,
        netCashFlow: -50000,
        cashByMethod: [],
        outflowsByMethod: [{ method: 'Efectivo', amount: 50000 }],
      },
      data: [{ period: '2026-12-14', inflows: 0, outflows: 50000, expenseOutflows: 20000, supplierPaymentOutflows: 30000, loanInflows: 0, loanPaymentOutflows: 0, net: -50000 }],
    } satisfies CashFlowReport);
    await openReport('cash-flow');

    expect((await card('Neto')).getByText(money('-50.000'))).toBeTruthy();
    expect(screen.queryByLabelText('Distribución por método de pago')).toBeNull();
  });
});

describe('exportar los reportes financieros', () => {
  it.each([
    ['profit-loss', 'financial/profit-loss', profitLoss],
    ['profitability', 'financial/profitability', profitabilityReport],
    ['cash-flow', 'financial/cash-flow', cashFlow],
  ] as const)('%s pide su Excel con los filtros y lo comparte', async (slug, path, data) => {
    api.salesReports.set(path, data);
    await openReport(slug);
    await waitFor(() => expect(exportButton()).toBeEnabled());

    await press('Exportar');

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(api.exportQueries).toEqual([{ report: path, query: { from: '2026-12-01', to: '2026-12-20' } }]);
  });
});
