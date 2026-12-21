import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type {
  CustomerActivityReport,
  CustomerCohortsReport,
  CustomerRetentionReport,
  CustomerSegmentsReport,
  CustomerSummaryReport,
  TopCustomersReport,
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
    uri: string;
    exists = false;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/');
    }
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
const MONTH = { from: '2026-12-01', to: '2026-12-20' };
const YEAR = { from: '2025-12-20', to: '2026-12-20' };

let api: ReturnType<typeof fakeApi>;

const summary: CustomerSummaryReport = {
  totalCustomers: 146,
  activeCustomers: 98,
  newCustomers: 12,
  totalPurchases: 210,
  averagePurchaseValue: 118400,
  customerLifetimeValue: 642000,
};

const buyer = (
  name: string,
  totalSpent: number,
  fields: Partial<TopCustomersReport['data'][number]> = {},
): TopCustomersReport['data'][number] => ({
  customerId: `c-${name}`,
  customerName: name,
  email: null,
  totalPurchases: 34,
  totalSpent,
  averageTicket: 36470,
  lastPurchaseDay: '2026-12-19',
  frequency: 4.2,
  ...fields,
});

const top: TopCustomersReport = {
  data: [
    buyer('Lucía Prueba', 1240000, { email: 'lucia@ejemplo.test' }),
    buyer('Marcos Ejemplo', 986000),
    ...Array.from({ length: 10 }, (_, index) => buyer(`Cliente Ficticio ${index + 3}`, 500000 - index * 1000)),
  ],
};

const segments: CustomerSegmentsReport = {
  data: [
    { segment: 'VIP', customerCount: 15, totalRevenue: 7100000, averageSpent: 473333.33, percentage: 41.06 },
    { segment: 'Premium', customerCount: 29, totalRevenue: 5000000, averageSpent: 172413.79, percentage: 28.92 },
    { segment: 'Regular', customerCount: 58, totalRevenue: 4000000, averageSpent: 68965.52, percentage: 23.13 },
    { segment: 'Ocasional', customerCount: 44, totalRevenue: 1190000, averageSpent: 27045.45, percentage: 6.89 },
  ],
};

const retention: CustomerRetentionReport = {
  retentionRate: 64.23,
  churnRate: 35.77,
  activeCustomers: 98,
  inactiveCustomers: 48,
  newCustomers: 37,
  returningCustomers: 71,
  averageDaysBetweenPurchases: 12.4,
};

const activity: CustomerActivityReport = {
  data: [
    { segment: 'Activos (0-30 días)', customerCount: 61, percentage: 41.8, averageSpent: 250000, daysSinceLastPurchase: 1 },
    { segment: 'Ocasionales (30-90 días)', customerCount: 37, percentage: 25.34, averageSpent: 90000, daysSinceLastPurchase: 55 },
    { segment: 'Dormidos (90-180 días)', customerCount: 22, percentage: 15.07, averageSpent: 40000, daysSinceLastPurchase: 130 },
    { segment: 'Inactivos (180+ días)', customerCount: 18, percentage: 12.33, averageSpent: 20000, daysSinceLastPurchase: 240 },
    { segment: 'Nuevos (sin compras)', customerCount: 8, percentage: 5.46, averageSpent: 0, daysSinceLastPurchase: null },
  ],
};

const MONTH_KEYS = [
  '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12',
];

const cohort = (first: number, size: number, rates: number[]): CustomerCohortsReport['data'][number] => ({
  cohortMonth: MONTH_KEYS[first] ?? '',
  cohortSize: size,
  retentionByMonth: Array.from({ length: 13 }, (_, month) => ({
    month,
    calendarMonth: MONTH_KEYS[first + month] ?? `2027-${String(first + month - 11).padStart(2, '0')}`,
    retainedCustomers: 0,
    retentionRate: rates[month] ?? 0,
  })),
});

const cohorts: CustomerCohortsReport = {
  data: [
    cohort(11, 9, [100]),
    cohort(10, 11, [100, 45]),
    cohort(9, 14, [100, 57, 43]),
    cohort(8, 22, [100, 64, 50, 41]),
    cohort(7, 19, [100, 68, 58, 47, 47]),
    cohort(6, 24, [100, 72, 61, 55, 51, 48]),
    cohort(5, 30, [100, 80, 70, 60, 50, 40, 30]),
  ],
};

const openReport = async (slug: string) => {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: `/reports/${slug}` });
};

const button = (name: string | RegExp) => screen.findByRole('button', { name });
const press = async (name: string | RegExp) => fireEvent.press(await button(name));
const card = async (name: string) => within(await screen.findByLabelText(name));
const money = (amount: string) => new RegExp(`^\\$\\s${amount.replaceAll('.', '\\.')}$`);
const queriesOf = (report: string) => api.reportQueries.filter((read) => read.report === report).map((read) => read.query);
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
  api = fakeApi();
  api.stores = [STORE];
  api.salesReports.set('customers/summary', summary);
  api.salesReports.set('customers/top', top);
  api.salesReports.set('customers/segments', segments);
  api.salesReports.set('customers/retention', retention);
  api.salesReports.set('customers/activity', activity);
  api.salesReports.set('customers/cohorts', cohorts);
  serveWith(api);
  await signOut();
  queryClient.clear();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('quién ve los reportes de clientes', () => {
  it('el propietario los abre desde la lista, en el grupo Clientes', async () => {
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app', { initialUrl: '/reports' });

    expect(await screen.findByRole('header', { name: 'Clientes' })).toBeTruthy();
    const names = screen
      .getAllByRole('button', { name: /^(Mejores clientes|Segmentos de clientes|Retención de clientes)/ })
      .map((row) => row.props.accessibilityLabel.split(',')[0]);
    expect(names).toEqual(['Mejores clientes', 'Segmentos de clientes', 'Retención de clientes']);
  });

  it.each(['/reports/top-customers', '/reports/customer-segments', '/reports/customer-retention'])(
    'el administrador que llega a %s vuelve al Inicio y no pide nada',
    async (initialUrl) => {
      api.role = 'ADMIN';
      await signIn(ME.user.email, PASSWORD);

      await renderRouter('./src/app', { initialUrl });

      expect(await screen.findByLabelText('Portada')).toBeTruthy();
      expect(api.reportQueries).toEqual([]);
    },
  );
});

describe('mejores clientes', () => {
  it('abre en Este mes y muestra las cifras de la web', async () => {
    await openReport('top-customers');

    expect((await card('Total clientes')).getByText('146 clientes')).toBeTruthy();
    expect((await card('Clientes activos')).getByText('98 activos')).toBeTruthy();
    expect((await card('Valor promedio')).getByText(money('118.400'))).toBeTruthy();
    expect((await card('CLV')).getByText(money('642.000'))).toBeTruthy();
    expect(queriesOf('customers/top')).toEqual([MONTH]);
    expect(queriesOf('customers/summary')).toEqual([MONTH]);
  });

  it('grafica los 10 con más ingresos y lista el detalle completo', async () => {
    await openReport('top-customers');

    const chart = await card('Los 10 clientes con más ingresos');
    expect(chart.getByText('Lucía Prueba')).toBeTruthy();
    expect(chart.getByText('$1,2 M')).toBeTruthy();
    expect(chart.queryByText('Cliente Ficticio 11')).toBeNull();
    const list = await card('Detalle de clientes');
    expect(list.getByText('12 clientes')).toBeTruthy();
    expect(list.getByText('lucia@ejemplo.test · 34 compras · 4,20 /mes · Última 19/12/2026')).toBeTruthy();
    expect(list.getAllByText('N/A · 34 compras · 4,20 /mes · Última 19/12/2026')).toHaveLength(4);
    expect(list.getByText(money('1.240.000'))).toBeTruthy();
    expect(list.queryByText('Cliente Ficticio 12')).toBeNull();

    await press('Ver los 12 clientes');
    expect(list.getByText('Cliente Ficticio 12')).toBeTruthy();
  });

  it('la tienda filtra las compras', async () => {
    await openReport('top-customers');
    await press('Tienda: Todas las tiendas. Cambiar');
    await press(STORE.name);

    await waitFor(() => expect(queriesOf('customers/top').at(-1)).toEqual({ ...MONTH, storeId: STORE.id }));
    expect(queriesOf('customers/summary').at(-1)).toEqual({ ...MONTH, storeId: STORE.id });
  });

  it('sin compras en el período deja las cifras de clientes y lo dice', async () => {
    api.salesReports.set('customers/top', { data: [] } satisfies TopCustomersReport);
    await openReport('top-customers');

    expect((await card('Total clientes')).getByText('146 clientes')).toBeTruthy();
    expect(screen.getByText('No hay datos de clientes para el período seleccionado')).toBeTruthy();
    expect(screen.queryByLabelText('Detalle de clientes')).toBeNull();
  });

  it('un negocio sin clientes lo dice', async () => {
    api.salesReports.set('customers/summary', { ...summary, totalCustomers: 0, activeCustomers: 0 });
    api.salesReports.set('customers/top', { data: [] } satisfies TopCustomersReport);
    await openReport('top-customers');

    expect(await screen.findByText('No hay datos en este período')).toBeTruthy();
  });
});

describe('segmentos de clientes', () => {
  it('muestra las cifras, la distribución, los ingresos y el detalle con su total', async () => {
    await openReport('customer-segments');

    expect((await card('Clientes con compras')).getByText('98 clientes')).toBeTruthy();
    expect((await card('Ingresos totales')).getByText(money('17.290.000'))).toBeTruthy();
    expect((await card('Valor promedio')).getByText(money('118.400'))).toBeTruthy();
    const distribution = await card('Distribución de clientes');
    expect(distribution.getByText('15 clientes')).toBeTruthy();
    expect(distribution.getByText('58 clientes')).toBeTruthy();
    const chart = screen.getByLabelText(/^Gráfica de los ingresos por segmento/).props.accessibilityLabel;
    expect(chart).toMatch(/VIP: Ingresos \$\s7\.100\.000, Premium: Ingresos \$\s5\.000\.000/);
    const list = await card('Detalle de segmentos');
    expect(list.getByText(/^15 clientes · Promedio \$\s473\.333$/)).toBeTruthy();
    expect(list.getByText('41,1 % de ingresos')).toBeTruthy();
    expect(list.getByText('Total')).toBeTruthy();
    expect(list.getByText(/^146 clientes · Promedio \$\s118\.425$/)).toBeTruthy();
    expect(list.getByText('100 % de ingresos')).toBeTruthy();
    expect(queriesOf('customers/segments')).toEqual([MONTH]);
  });

  it('sin compras en el período lo dice sin quitar las cifras', async () => {
    api.salesReports.set('customers/segments', { data: [] } satisfies CustomerSegmentsReport);
    await openReport('customer-segments');

    expect(await screen.findByText('No hay datos de clientes para el período seleccionado')).toBeTruthy();
    expect((await card('Clientes con compras')).getByText('98 clientes')).toBeTruthy();
    expect(screen.queryByLabelText('Detalle de segmentos')).toBeNull();
  });
});

describe('retención de clientes', () => {
  it('abre en los últimos 12 meses, como la web, y las cohortes no filtran por fecha', async () => {
    await openReport('customer-retention');

    await screen.findByLabelText('Tasa de retención');
    expect(screen.getByRole('radio', { name: 'Rango · 12 meses' })).toBeChecked();
    expect(screen.getByText('20 dic 2025 – 20 dic 2026')).toBeTruthy();
    expect(queriesOf('customers/retention')).toEqual([YEAR]);
    expect(queriesOf('customers/activity')).toEqual([YEAR]);
    expect(queriesOf('customers/cohorts')).toEqual([{}]);

    await press('Tienda: Todas las tiendas. Cambiar');
    await press(STORE.name);
    await waitFor(() => expect(queriesOf('customers/cohorts').at(-1)).toEqual({ storeId: STORE.id }));
  });

  it('muestra las cifras y los grupos por actividad', async () => {
    await openReport('customer-retention');

    expect((await card('Tasa de retención')).getByText('64,23 %')).toBeTruthy();
    expect((await card('Tasa de abandono')).getByText('35,77 %')).toBeTruthy();
    expect((await card('Clientes activos')).getByText('98 clientes')).toBeTruthy();
    expect((await card('Clientes inactivos')).getByText('48 clientes')).toBeTruthy();
    expect((await card('Clientes nuevos')).getByText('37')).toBeTruthy();
    expect((await card('Clientes recurrentes')).getByText('71')).toBeTruthy();
    expect((await card('Frecuencia promedio')).getByText('12 días')).toBeTruthy();
    expect((await card('Segmentos por actividad')).getByText('41,8 %')).toBeTruthy();
    const list = await card('Detalle de segmentos de actividad');
    expect(list.getByText('61 clientes · 1 día desde la última compra (promedio)')).toBeTruthy();
    expect(list.getByText('8 clientes · N/A desde la última compra (promedio)')).toBeTruthy();
    expect(list.getByText(money('250.000'))).toBeTruthy();
  });

  it('las cohortes son las 6 más recientes y la gráfica sigue la que tiene más meses', async () => {
    await openReport('customer-retention');

    const list = await card('Análisis de cohortes');
    expect(list.getByText('6 cohortes')).toBeTruthy();
    expect(list.getByText('jul 2026')).toBeTruthy();
    expect(list.queryByText('jun 2026')).toBeNull();
    expect(list.getByText('24 clientes · Mes 0: 100 % · Mes 1: 72 % · Mes 2: 61 % · Mes 3: 55 % · Mes 4: 51 % · Mes 5: 48 %')).toBeTruthy();
    expect(list.getByText('9 clientes · Mes 0: 100 %')).toBeTruthy();
    const chart = screen.getByLabelText(/^Gráfica de la retención por cohorte/).props.accessibilityLabel;
    expect(chart).toMatch(/jul 2026: 100 %, ago 2026: 72 %.*dic 2026: 48 %$/);
    expect(screen.getByText('Cohorte de jul 2026: porcentaje de retención en el tiempo')).toBeTruthy();
  });

  it('un negocio sin clientes lo dice', async () => {
    api.salesReports.set('customers/activity', {
      data: activity.data.map((row) => ({ ...row, customerCount: 0 })),
    } satisfies CustomerActivityReport);
    api.salesReports.set('customers/cohorts', { data: [] } satisfies CustomerCohortsReport);
    await openReport('customer-retention');

    expect(await screen.findByText('No hay datos en este período')).toBeTruthy();
  });
});

describe('exportar los reportes de clientes', () => {
  it.each([
    ['top-customers', 'customers/top', MONTH],
    ['customer-segments', 'customers/segments', MONTH],
    ['customer-retention', 'customers/retention', YEAR],
  ] as const)('%s pide su Excel con los filtros y lo comparte', async (slug, path, days) => {
    await openReport(slug);
    await waitFor(() => expect(exportButton()).toBeEnabled());

    await press('Exportar');

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(api.exportQueries).toEqual([{ report: path, query: days }]);
  });
});
