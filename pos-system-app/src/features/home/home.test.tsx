import { beforeEach, describe, expect, it } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { dashboardKpis, detail, fakeApi, ME, PASSWORD, stockAlert } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

/** The app opened by someone already signed in. */
async function openApp() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
}

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('la portada', () => {
  it('es la primera pestaña y la app abre ahí', async () => {
    await openApp();

    expect(await screen.findByRole('button', { name: /^Inicio, tab, 1 of 6/, selected: true })).toBeTruthy();
  });

  it('muestra las ventas del día, cuántas fueron y el ticket promedio, cada uno frente a ayer', async () => {
    api.kpis = dashboardKpis(
      { revenue: 1245000, salesCount: 38, averageTicket: 32763 },
      { revenue: 1111600, salesCount: 40, averageTicket: 27790 },
      { revenue: 12, salesCount: -5, averageTicket: 17.9 },
    );

    await openApp();

    expect(await screen.findByText('Hoy · Ventas del día')).toBeTruthy();
    expect(screen.getByText(/1\.245\.000/)).toBeTruthy();
    expect(screen.getByText('↑ 12 % más que ayer')).toBeTruthy();
    expect(screen.getByText('38')).toBeTruthy();
    expect(screen.getByText('↓ 5 % menos que ayer')).toBeTruthy();
    expect(screen.getByText(/32\.763/)).toBeTruthy();
    expect(screen.getByText('↑ 18 % más que ayer')).toBeTruthy();
  });
});

/** Seven alerts, in the API's order: severity and then fewer units. */
const sevenAlerts = () => [
  stockAlert('Aceite', { severity: 'critical', currentStock: 0, minStock: 12, daysUntilStockout: 0 }),
  stockAlert('Huevos', { severity: 'critical', currentStock: 1, minStock: 10, daysUntilStockout: 1 }),
  stockAlert('Panela', { severity: 'warning', currentStock: 4, minStock: 10, daysUntilStockout: 4 }),
  stockAlert('Arroz', { severity: 'warning', currentStock: 8, minStock: 24, daysUntilStockout: 3 }),
  stockAlert('Jabón', { severity: 'info', currentStock: 4, minStock: 6, daysUntilStockout: null }),
  stockAlert('Café', { severity: 'info', currentStock: 6, minStock: 8, daysUntilStockout: 9 }),
  stockAlert('Leche', { severity: 'info', currentStock: 14, minStock: 18, daysUntilStockout: 6 }),
];

const alertNames = () =>
  screen.getAllByRole('button', { name: /, (Crítico|Urgente|Advertencia), / }).map((row) => String(row.props.accessibilityLabel).split(',')[0]);

describe('alertas de stock', () => {
  it('dice de cada una el stock, el mínimo, la severidad y cuándo se agota', async () => {
    api.stockAlerts = [
      stockAlert('Aceite', { severity: 'critical', currentStock: 0, minStock: 12, daysUntilStockout: null }),
      stockAlert('Huevos', { severity: 'critical', currentStock: 1, minStock: 10, daysUntilStockout: 1 }),
      stockAlert('Arroz', { severity: 'warning', currentStock: 8, minStock: 24, daysUntilStockout: 3 }),
      stockAlert('Jabón', { severity: 'info', currentStock: 4, minStock: 6, daysUntilStockout: null }),
    ];

    await openApp();

    expect(await screen.findByText('4 alertas')).toBeTruthy();
    expect(screen.getByText('Agotado · mínimo 12')).toBeTruthy();
    expect(screen.getByText('Sin unidades para vender')).toBeTruthy();
    expect(screen.getByText('1 en stock · mínimo 10')).toBeTruthy();
    expect(screen.getByText('Se agota en 1 día')).toBeTruthy();
    expect(screen.getByText('Se agota en 3 días')).toBeTruthy();
    expect(screen.getByText('Sin ventas en los últimos 30 días')).toBeTruthy();
    expect(screen.getAllByText('Crítico')).toHaveLength(2);
    expect(screen.getByText('Urgente')).toBeTruthy();
    expect(screen.getByText('Advertencia')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Aceite, Crítico, agotado' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Arroz, Urgente, 8 en stock' })).toBeTruthy();
  });

  it('muestra 5, las más graves primero y después las que se agotan antes', async () => {
    api.stockAlerts = sevenAlerts();

    await openApp();
    await screen.findByText('7 alertas');

    expect(alertNames()).toEqual(['Aceite', 'Huevos', 'Arroz', 'Panela', 'Leche']);
  });

  it('«Ver las 7 alertas» muestra el resto en la misma tarjeta y «Ver menos» las recoge', async () => {
    api.stockAlerts = sevenAlerts();
    await openApp();

    await fireEvent.press(await screen.findByRole('button', { name: 'Ver las 7 alertas' }));

    expect(alertNames()).toEqual(['Aceite', 'Huevos', 'Arroz', 'Panela', 'Leche', 'Café', 'Jabón']);

    await fireEvent.press(screen.getByRole('button', { name: 'Ver menos' }));

    expect(alertNames()).toHaveLength(5);
  });

  it('sin alertas lo dice', async () => {
    await openApp();

    expect(await screen.findByText('Ningún producto está en su stock mínimo.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Ver las/ })).toBeNull();
  });

  it('tocar una abre el producto, donde el propietario registra Entrada o Ajuste', async () => {
    const arroz = detail('Arroz', { sku: 'ARZ-500', costPrice: 1800 });
    api.details.set(arroz.id, arroz);
    api.stockAlerts = [stockAlert('Arroz', { productId: arroz.id })];
    await openApp();

    await fireEvent.press(await screen.findByRole('button', { name: /^Arroz, / }));

    expect(await screen.findByText('ARZ-500')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Entrada' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ajuste' })).toBeTruthy();
  });
});

const CENTRO = { id: 's-centro', name: 'Tienda Centro' };
const ESTACION = { id: 's-estacion', name: 'Tienda La Estación' };
const day = (revenue: number, salesCount: number) => ({ revenue, salesCount, averageTicket: salesCount ? revenue / salesCount : 0 });

describe('la tienda', () => {
  it('el propietario ve todas y puede elegir una', async () => {
    api.stores = [CENTRO, ESTACION];
    api.kpis = dashboardKpis(day(1245000, 38));
    api.kpisByStore.set(CENTRO.id, dashboardKpis(day(684500, 21)));
    api.stockAlerts = [stockAlert('Aceite'), stockAlert('Huevos')];
    api.stockAlertsByStore.set(CENTRO.id, [stockAlert('Huevos')]);
    await openApp();
    await screen.findByText(/1\.245\.000/);

    await fireEvent.press(screen.getByRole('button', { name: 'Tienda: Todas las tiendas. Cambiar' }));
    expect(await screen.findByRole('button', { name: ESTACION.name })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: CENTRO.name }));

    expect(await screen.findByText(/684\.500/)).toBeTruthy();
    expect(screen.getByText('1 alerta')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tienda: Tienda Centro. Cambiar' })).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Tienda: Tienda Centro. Cambiar' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Todas las tiendas' }));

    expect(await screen.findByText(/1\.245\.000/)).toBeTruthy();
  });

  it('el administrador ve el nombre de la suya, sin selector', async () => {
    api.role = 'ADMIN';
    api.store = CENTRO;

    await openApp();

    expect(await screen.findByText(CENTRO.name)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Tienda:/ })).toBeNull();
    expect(api.requests).not.toContain('GET /api/v1/stores');
  });

  it('el administrador abre el producto sin Entrada ni Ajuste', async () => {
    api.role = 'ADMIN';
    api.store = CENTRO;
    const arroz = detail('Arroz', { sku: 'ARZ-500' });
    api.details.set(arroz.id, arroz);
    api.stockAlerts = [stockAlert('Arroz', { productId: arroz.id })];
    await openApp();

    await fireEvent.press(await screen.findByRole('button', { name: /^Arroz, / }));

    expect(await screen.findByText('ARZ-500')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Entrada' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ajuste' })).toBeNull();
  });
});

describe('días sin con qué comparar', () => {
  it('sin ventas hoy lo dice y cuenta las de ayer', async () => {
    api.kpis = dashboardKpis(day(0, 0), day(900000, 33), { revenue: -100, salesCount: -100, averageTicket: -100 });

    await openApp();

    expect(await screen.findByText('Aún no hay ventas hoy')).toBeTruthy();
    expect(screen.getByText('Ayer: 33')).toBeTruthy();
    expect(screen.getByText('Sin ventas hoy')).toBeTruthy();
    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.queryByText(/menos que ayer/)).toBeNull();
  });

  it('si ayer no hubo ventas no inventa un porcentaje', async () => {
    api.kpis = dashboardKpis(day(50000, 2), day(0, 0), { revenue: 100, salesCount: 100, averageTicket: 100 });

    await openApp();

    expect(await screen.findAllByText('Ayer no hubo ventas')).toHaveLength(3);
    expect(screen.queryByText(/más que ayer/)).toBeNull();
  });

  it('si no cambió dice que es igual', async () => {
    api.kpis = dashboardKpis(day(50000, 2), day(50000, 2));

    await openApp();

    expect(await screen.findAllByText('Igual que ayer')).toHaveLength(3);
  });
});

/** What dragging the screen down does. */
const pullToRefresh = () =>
  act(async () => {
    screen.getByLabelText('Portada').props.refreshControl.props.onRefresh();
  });

const OFFLINE = 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo';

describe('actualizar y quedarse sin red', () => {
  it('deslizar hacia abajo trae lo nuevo y dice a qué hora se actualizó', async () => {
    api.kpis = dashboardKpis(day(1000, 1));
    await openApp();
    expect(await screen.findByText(/^Actualizado a las \d{1,2}:\d{2}/)).toBeTruthy();

    api.kpis = dashboardKpis(day(987654, 2));
    api.stockAlerts = [stockAlert('Panela')];
    await pullToRefresh();

    expect(await screen.findByText(/987\.654/)).toBeTruthy();
    expect(screen.getByText('Panela')).toBeTruthy();
  });

  it('sin red al abrir muestra el mensaje y reintenta', async () => {
    api.kpis = dashboardKpis(day(987654, 2));
    api.offlinePaths.add('/api/v1/dashboard/kpis');

    await openApp();

    // The app asks once more before giving up.
    expect(await screen.findByText(OFFLINE, {}, { timeout: 5000 })).toBeTruthy();

    api.offlinePaths.clear();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText(/987\.654/)).toBeTruthy();
    expect(screen.queryByText(OFFLINE)).toBeNull();
  });

  it('si la app abrió sin red, al reintentar el propietario recupera el selector de tienda', async () => {
    await signIn(ME.user.email, PASSWORD);
    api.offline = true;
    await renderRouter('./src/app');
    await screen.findByText(OFFLINE, {}, { timeout: 5000 });

    api.offline = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('button', { name: 'Tienda: Todas las tiendas. Cambiar' })).toBeTruthy();
  });

  it('sin red con datos en pantalla, el aviso va arriba y los datos se quedan', async () => {
    api.kpis = dashboardKpis(day(987654, 2));
    api.stockAlerts = [stockAlert('Panela')];
    await openApp();
    await screen.findByText('Panela');

    api.offline = true;
    await pullToRefresh();

    expect(await screen.findByText(OFFLINE, {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByText(/987\.654/)).toBeTruthy();
    expect(screen.getByText('Panela')).toBeTruthy();

    api.offline = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    await waitFor(() => expect(screen.queryByText(OFFLINE)).toBeNull());
  });

  it('un error del servidor se dice con sus palabras', async () => {
    api.failDashboard = true;

    await openApp();

    expect(await screen.findByText('Error interno')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
  });

  it('al volver de registrar una Entrada, la portada ya no muestra la alerta', async () => {
    const arroz = detail('Arroz', { sku: 'ARZ-500' });
    api.details.set(arroz.id, arroz);
    api.stockAlerts = [stockAlert('Arroz', { productId: arroz.id })];
    await openApp();
    await fireEvent.press(await screen.findByRole('button', { name: /^Arroz, / }));
    await screen.findByText('ARZ-500');

    // The Entrada itself is covered by the tests of the product detail.
    api.stockAlerts = [];
    await act(async () => router.back());

    expect(await screen.findByText('Ningún producto está en su stock mínimo.')).toBeTruthy();
  });
});
