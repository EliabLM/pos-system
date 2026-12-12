import { beforeEach, describe, expect, it } from '@jest/globals';
import { act, fireEvent, screen, waitForElementToBeRemoved } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { closeReport, fakeApi, ME, openShift, PASSWORD, pastShift, shiftOption } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const OFFLINE = 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo';
const HISTORY_FAILED = `No se pudo cargar el historial. ${OFFLINE}`;
const spaces = (text: string) => text.replace(/\s+/g, ' ');

async function openShiftTab() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Turno, tab/ }));
}

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('historial de turnos', () => {
  it('debajo del turno actual lista los turnos con caja, responsable, fechas, estado y cierre forzado', async () => {
    api.currentShift = openShift('Caja 1');
    api.shiftHistory = [
      pastShift('Caja 2', { forced: true }),
      pastShift('Caja 3', { status: 'OPEN', closedAt: null, openedBy: { id: 'u8', name: 'Luisa Gil' } }),
    ];

    await openShiftTab();

    expect(await screen.findByText('Turno abierto')).toBeTruthy();
    expect(await screen.findByText('Caja 2 · Tienda Centro')).toBeTruthy();
    expect(screen.getByText('Todos los turnos de la organización')).toBeTruthy();
    expect(screen.getByText(/Carlos Ruiz · .*8:00.* → .*6:00/)).toBeTruthy();
    expect(screen.getByText('Cierre forzado')).toBeTruthy();
    expect(screen.getByText('Cerrado')).toBeTruthy();
    expect(screen.getByText('Abierto')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Ver reporte, Caja 2/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Ver reporte, Caja 3/ })).toBeNull();
  });

  it('un turno en cierre se ve como tal y todavía no tiene reporte', async () => {
    api.shiftHistory = [pastShift('Caja 4', { status: 'CLOSING', closedAt: null })];

    await openShiftTab();

    expect(await screen.findByText('En cierre')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Ver reporte, Caja 4/ })).toBeNull();
  });

  it('sin turnos lo dice', async () => {
    await openShiftTab();

    expect(await screen.findByText('Todavía no hay turnos')).toBeTruthy();
  });

  const lastQuery = () => Object.fromEntries(api.historyQueries.at(-1) ?? []);

  it('filtra por día cuando la fecha está completa y se puede quitar el filtro', async () => {
    api.shiftHistory = [
      pastShift('Caja 1'),
      pastShift('Caja 2', { openedAt: '2026-12-08T13:00:00.000Z', closedAt: '2026-12-08T23:00:00.000Z' }),
    ];
    await openShiftTab();
    await screen.findByText('Caja 1 · Tienda Centro');

    await fireEvent.changeText(screen.getByLabelText('Filtrar por día'), '08/12/20');
    expect(screen.getByText('Escribe el día como DD/MM/AAAA')).toBeTruthy();
    expect(lastQuery()).not.toHaveProperty('date');

    await fireEvent.changeText(screen.getByLabelText('Filtrar por día'), '08/12/2026');

    await waitForElementToBeRemoved(() => screen.queryByText('Caja 1 · Tienda Centro'));
    expect(screen.getByText('Caja 2 · Tienda Centro')).toBeTruthy();
    expect(lastQuery()).toMatchObject({ date: '2026-12-08' });

    await fireEvent.press(screen.getByRole('button', { name: 'Quitar filtros' }));

    expect(await screen.findByText('Caja 1 · Tienda Centro')).toBeTruthy();
    expect(screen.getByLabelText('Filtrar por día').props.value).toBe('');
  });

  it('acepta el día sin barras y dice cuando no hay turnos con el filtro', async () => {
    api.shiftHistory = [pastShift('Caja 1')];
    await openShiftTab();
    await screen.findByText('Caja 1 · Tienda Centro');

    await fireEvent.changeText(screen.getByLabelText('Filtrar por día'), '01122026');

    expect(await screen.findByText('No hay turnos con ese filtro')).toBeTruthy();
    expect(lastQuery()).toMatchObject({ date: '2026-12-01' });
  });

  it('un día que no existe no filtra', async () => {
    await openShiftTab();
    await screen.findByText('Todavía no hay turnos');

    await fireEvent.changeText(screen.getByLabelText('Filtrar por día'), '30/02/2026');

    expect(screen.getByText('Escribe el día como DD/MM/AAAA')).toBeTruthy();
    expect(lastQuery()).not.toHaveProperty('date');
  });

  it('filtra por caja', async () => {
    api.currentShift = openShift('Caja 9');
    api.shiftOptions = [shiftOption('Caja 1'), shiftOption('Caja 2')];
    api.shiftHistory = [pastShift('Caja 1'), pastShift('Caja 2')];
    await openShiftTab();
    await screen.findByText('Caja 1 · Tienda Centro');

    await fireEvent.press(screen.getByRole('button', { name: 'Caja: Todas las cajas' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Caja 2 · Tienda Centro' }));

    await waitForElementToBeRemoved(() => screen.queryByText('Caja 1 · Tienda Centro'));
    expect(lastQuery()).toMatchObject({ cashRegisterId: 'r-Caja 2' });
    expect(screen.getByRole('button', { name: 'Caja: Caja 2 · Tienda Centro' })).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Caja: Caja 2 · Tienda Centro' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Todas las cajas' }));

    expect(await screen.findByText('Caja 1 · Tienda Centro')).toBeTruthy();
  });

  it('carga más turnos al deslizar hasta el final', async () => {
    api.pageSize = 2;
    api.shiftHistory = ['Caja 1', 'Caja 2', 'Caja 3'].map((name) => pastShift(name));
    await openShiftTab();
    await screen.findByText('Caja 2 · Tienda Centro');
    expect(screen.queryByText('Caja 3 · Tienda Centro')).toBeNull();

    await fireEvent(screen.getByLabelText('Historial de turnos'), 'endReached');

    expect(await screen.findByText('Caja 3 · Tienda Centro')).toBeTruthy();
    expect(lastQuery()).toMatchObject({ cursor: '2' });
  });
});

describe('reporte de cierre', () => {
  const summary = pastShift('Caja 2', { forced: true });
  const owner = { id: 'u1', name: 'Ana Propietaria' };

  async function openReport() {
    await openShiftTab();
    await fireEvent.press(await screen.findByRole('button', { name: /^Ver reporte, Caja 2/ }));
  }

  beforeEach(() => {
    api.shiftHistory = [summary];
  });

  it('muestra el arqueo completo: base y diferencia, cobros, movimientos, ventas anuladas, nota y forzado', async () => {
    api.reports.set(
      summary.id,
      closeReport(summary, {
        shift: {
          closedBy: owner,
          base: 50000,
          lastCountedCash: 60000,
          baseDifference: -10000,
          expectedCash: 76000,
          countedCash: 75000.5,
          difference: -999.5,
          closingNote: 'Faltó vuelto',
        },
        salesCount: 3,
        paymentTotals: [
          { paymentMethodId: 'm1', name: 'Efectivo', type: 'CASH', total: 38000 },
          { paymentMethodId: 'm2', name: 'Tarjeta débito', type: 'CARD', total: 20000 },
        ],
        movements: [
          { id: 'v1', type: 'DEPOSIT', amount: 10000, reason: 'Cambio del propietario', createdAt: summary.openedAt, createdBy: owner },
          { id: 'v2', type: 'WITHDRAWAL', amount: 15000, reason: 'A la caja fuerte', createdAt: summary.openedAt, createdBy: owner },
          { id: 'v3', type: 'REFUND', amount: 7000, reason: 'Anulación de V-9', createdAt: summary.openedAt, createdBy: owner },
        ],
        cancelledSales: [
          { id: 'a1', saleNumber: 'V-3', total: 5000, cancelledAt: summary.openedAt, afterClose: false },
          { id: 'a2', saleNumber: 'V-4', total: 8000, cancelledAt: '2026-12-10T14:00:00.000Z', afterClose: true },
        ],
      }),
    );

    await openReport();

    expect(await screen.findByText('Faltante: $ 999,50', { normalizer: spaces })).toBeTruthy();
    expect(screen.getByText('Responsable: Carlos Ruiz')).toBeTruthy();
    expect(screen.getByText('Cierre forzado por Ana Propietaria')).toBeTruthy();
    for (const [label, value] of [
      ['Base', '$ 50.000'],
      ['Diferencia con el cierre anterior', '-$ 10.000'],
      ['Efectivo esperado', '$ 76.000'],
      ['Contado', '$ 75.000,50'],
      ['Descuadre', '-$ 999,50'],
      ['Número de ventas', '3'],
      ['Efectivo', '$ 38.000'],
      ['Tarjeta débito (informativo)', '$ 20.000'],
      ['Ingreso: Cambio del propietario', '+$ 10.000'],
      ['Retiro: A la caja fuerte', '−$ 15.000'],
      ['Devolución: Anulación de V-9', '−$ 7.000'],
      ['V-3', '$ 5.000'],
      ['V-4 (anulada después del cierre)', '$ 8.000'],
    ]) {
      expect(screen.getByLabelText(`${label}, ${value}`, { normalizer: spaces })).toBeTruthy();
    }
    expect(screen.getByText('El cierre anterior dejó $ 60.000', { normalizer: spaces })).toBeTruthy();
    expect(screen.getByText('Faltó vuelto')).toBeTruthy();
  });

  it('un turno que cuadra y no tuvo nada más lo dice en cada parte', async () => {
    api.reports.set(summary.id, closeReport(summary));

    await openReport();

    expect(await screen.findByText('Cuadra')).toBeTruthy();
    expect(screen.getByText('Sin cobros en este turno')).toBeTruthy();
    expect(screen.getByText('Sin retiros, ingresos ni devoluciones en este turno')).toBeTruthy();
    expect(screen.getByText('Sin ventas anuladas en este turno')).toBeTruthy();
    expect(screen.getByText('Sin nota')).toBeTruthy();
    expect(screen.queryByText('Diferencia con el cierre anterior') === null).toBe(true);
  });

  it('muestra el mensaje de la API cuando no hay reporte', async () => {
    await openReport();

    expect(await screen.findByText('El turno sigue abierto. Cierra el turno para ver el reporte')).toBeTruthy();
  });

  it('sin red avisa y reintenta', async () => {
    api.reports.set(summary.id, closeReport(summary));
    await openShiftTab();
    const row = await screen.findByRole('button', { name: /^Ver reporte, Caja 2/ });

    api.offline = true;
    await fireEvent.press(row);
    expect(await screen.findByText(OFFLINE, {}, { timeout: 5000 })).toBeTruthy();

    api.offline = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Cuadra')).toBeTruthy();
  });

  it('un fallo al refrescar deja el reporte y pone el error encima con reintentar', async () => {
    api.reports.set(summary.id, closeReport(summary));
    await openReport();
    await screen.findByText('Cuadra');

    api.offlinePaths.add(`/api/v1/shifts/${encodeURIComponent(summary.id)}/report`);
    await act(async () => {
      void queryClient.refetchQueries({ queryKey: ['shift', 'report'] });
    });

    expect(await screen.findByText(OFFLINE, {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByText('Cuadra')).toBeTruthy();

    api.offlinePaths.clear();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    await waitForElementToBeRemoved(() => screen.queryByText(OFFLINE));
    expect(screen.getByText('Cuadra')).toBeTruthy();
  });
});

describe('historial sin red', () => {
  it('avisa y reintenta', async () => {
    api.shiftHistory = [pastShift('Caja 1')];
    api.offlinePaths.add('/api/v1/shifts');

    await openShiftTab();
    expect(await screen.findByText(HISTORY_FAILED, {}, { timeout: 5000 })).toBeTruthy();

    api.offlinePaths.clear();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar historial' }));

    expect(await screen.findByText('Caja 1 · Tienda Centro')).toBeTruthy();
  });

  it('si falla la página siguiente, deja lo cargado y ofrece reintentarla', async () => {
    api.pageSize = 1;
    api.shiftHistory = [pastShift('Caja 1'), pastShift('Caja 2')];
    await openShiftTab();
    await screen.findByText('Caja 1 · Tienda Centro');

    api.offlinePaths.add('/api/v1/shifts');
    await fireEvent(screen.getByLabelText('Historial de turnos'), 'endReached');
    expect(await screen.findByText(HISTORY_FAILED, {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByText('Caja 1 · Tienda Centro')).toBeTruthy();

    api.offlinePaths.clear();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar historial' }));

    expect(await screen.findByText('Caja 2 · Tienda Centro')).toBeTruthy();
  });
});
