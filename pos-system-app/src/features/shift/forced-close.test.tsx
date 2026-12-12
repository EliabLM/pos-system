import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, openShift, otherShift, PASSWORD, pendingSale } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const OFFLINE = 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo';
const KEY = expect.stringMatching(/^[0-9a-f-]{36}$/);

async function openShiftTab() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Turno, tab/ }));
}

const press = async (name: string) => fireEvent.press(await screen.findByRole('button', { name }));
const type = (label: string, value: string) => fireEvent.changeText(screen.getByLabelText(label), value);

const closing = (cashRegister: string, person: string) =>
  otherShift(cashRegister, person, {
    status: 'CLOSING',
    count: { countedCash: 49000, expectedCash: 50000, difference: -1000 },
  });

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('turnos sin cerrar en la pestaña Turno', () => {
  it('el propietario los ve con su caja, su responsable, desde cuándo y su estado', async () => {
    api.unclosedShifts = [otherShift('Caja 2', 'Carlos Ruiz'), closing('Caja 3', 'Marta Gil')];

    await openShiftTab();

    expect(await screen.findByText('Turnos sin cerrar')).toBeTruthy();
    expect(await screen.findByText('Caja 2 · Tienda Centro')).toBeTruthy();
    expect(screen.getByText(/^Carlos Ruiz · desde 9\/12\/2026, 8:00.* · Abierto$/)).toBeTruthy();
    expect(screen.getByText('Caja 3 · Tienda Centro')).toBeTruthy();
    expect(screen.getByText(/^Marta Gil · desde .* · En cierre$/)).toBeTruthy();
  });

  it('su propio turno no sale en la lista', async () => {
    api.currentShift = openShift('Caja 1');

    await openShiftTab();

    expect(await screen.findByText('No hay turnos de otras personas sin cerrar')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Forzar cierre/ })).toBeNull();
  });

  it('el administrador no ve la lista ni la pide', async () => {
    api.role = 'ADMIN';
    api.unclosedShifts = [otherShift('Caja 2', 'Carlos Ruiz')];

    await openShiftTab();

    expect(await screen.findByText('Tus turnos')).toBeTruthy();
    expect(screen.queryByText('Turnos sin cerrar')).toBeNull();
    expect(api.requests).not.toContain('GET /api/v1/shifts/unclosed');
  });

  it('si la lista no carga, avisa y deja reintentar', async () => {
    api.offlinePaths.add('/api/v1/shifts/unclosed');
    api.unclosedShifts = [otherShift('Caja 2', 'Carlos Ruiz')];
    await openShiftTab();
    expect(await screen.findByText(`No se pudieron cargar los turnos sin cerrar. ${OFFLINE}`, {}, { timeout: 10_000 })).toBeTruthy();

    api.offlinePaths.clear();
    await press('Reintentar turnos sin cerrar');

    expect(await screen.findByText('Caja 2 · Tienda Centro')).toBeTruthy();
  }, 20_000);
});

describe('cierre forzado de un turno abierto', () => {
  it('el propietario cuenta, ve esperado y descuadre y cierra con la nota', async () => {
    api.unclosedShifts = [otherShift('Caja 2', 'Carlos Ruiz')];
    api.expectedCash = 105000;
    await openShiftTab();

    await press('Forzar cierre, Caja 2');
    expect(screen.getByText(/turno de Carlos Ruiz/)).toBeTruthy();
    expect(screen.queryByText(/105\.000/)).toBeNull();
    await type('Efectivo contado', '104.500');
    await press('Registrar conteo');

    expect(await screen.findByText('Efectivo esperado')).toBeTruthy();
    expect(screen.getByText(/105\.000/)).toBeTruthy();
    expect(screen.getByText(/Faltante/)).toBeTruthy();

    await press('Cerrar turno a la fuerza');
    expect(screen.getByText('Escribe una nota que explique el descuadre')).toBeTruthy();
    expect(api.forceCloseRequests).toEqual([]);

    await type('Nota del cierre', 'Se fue sin cerrar');
    await press('Cerrar turno a la fuerza');

    expect(await screen.findByText('Turno cerrado a la fuerza')).toBeTruthy();
    expect(screen.queryByText('Caja 2 · Tienda Centro')).toBeNull();
    expect(api.countRequests).toEqual([{ id: 's-Caja-2', key: KEY, body: { countedCash: 104500 } }]);
    expect(api.forceCloseRequests).toEqual([{ id: 's-Caja-2', key: KEY, body: { note: 'Se fue sin cerrar' } }]);
    expect(api.closeRequests).toEqual([]);
  });

  it('avisa cuántas ventas pendientes de aprobación canceló', async () => {
    api.unclosedShifts = [otherShift('Caja 2', 'Carlos Ruiz')];
    api.pendingSales = [pendingSale('ps-1', { shiftId: 's-Caja-2' })];
    await openShiftTab();

    await press('Forzar cierre, Caja 2');
    await type('Efectivo contado', '50000');
    await press('Registrar conteo');
    await press('Cerrar turno a la fuerza');

    expect(await screen.findByText('Se canceló 1 venta pendiente de aprobación')).toBeTruthy();
    expect(screen.getByText('Turno cerrado a la fuerza')).toBeTruthy();
  });

  it('no cambia el turno propio del propietario', async () => {
    api.currentShift = openShift('Caja 1');
    api.unclosedShifts = [otherShift('Caja 2', 'Carlos Ruiz')];
    await openShiftTab();

    await press('Forzar cierre, Caja 2');
    await type('Efectivo contado', '50000');
    await press('Registrar conteo');
    await press('Cerrar turno a la fuerza');

    expect(await screen.findByText('Turno cerrado a la fuerza')).toBeTruthy();
    expect(screen.getByText('Turno abierto')).toBeTruthy();
  });

  it('puede cancelar antes de contar', async () => {
    api.unclosedShifts = [otherShift('Caja 2', 'Carlos Ruiz')];
    await openShiftTab();

    await press('Forzar cierre, Caja 2');
    await press('Cancelar');

    expect(screen.queryByLabelText('Efectivo contado')).toBeNull();
    expect(screen.getByRole('button', { name: 'Forzar cierre, Caja 2' })).toBeTruthy();
    expect(api.countRequests).toEqual([]);
  });
});

describe('cierre forzado de un turno en cierre', () => {
  it('usa el conteo guardado, sin recontar, y solo pide la nota', async () => {
    api.unclosedShifts = [closing('Caja 3', 'Marta Gil')];
    await openShiftTab();

    await press('Forzar cierre, Caja 3');

    expect(screen.queryByLabelText('Efectivo contado')).toBeNull();
    expect(screen.getByText(/49\.000/)).toBeTruthy();
    await type('Nota del cierre', 'Se desconectó');
    await press('Cerrar turno a la fuerza');

    expect(await screen.findByText('Turno cerrado a la fuerza')).toBeTruthy();
    expect(api.countRequests).toEqual([]);
    expect(api.forceCloseRequests).toEqual([{ id: 's-Caja-3', key: KEY, body: { note: 'Se desconectó' } }]);
  });

  it('sin conexión no cierra y el reintento envía la misma clave', async () => {
    api.unclosedShifts = [closing('Caja 3', 'Marta Gil')];
    api.dropNextCloseAnswer = true;
    await openShiftTab();
    await press('Forzar cierre, Caja 3');
    await type('Nota del cierre', 'Se desconectó');

    await press('Cerrar turno a la fuerza');
    expect(await screen.findByText(OFFLINE)).toBeTruthy();
    api.offline = false;
    await press('Reintentar');

    expect(await screen.findByText('Turno cerrado a la fuerza')).toBeTruthy();
    const keys = api.forceCloseRequests.map((request) => request.key);
    expect(keys).toEqual([keys[0], keys[0]]);
  });
});

describe('cuando no se sabe si el cierre forzado se guardó', () => {
  it('bloquea el conteo y forzar el cierre de otra caja no pierde el intento', async () => {
    api.unclosedShifts = [otherShift('Caja 2', 'Carlos Ruiz'), closing('Caja 3', 'Marta Gil')];
    await openShiftTab();
    await press('Forzar cierre, Caja 2');
    await type('Efectivo contado', '50000');
    api.offlinePaths.add('/api/v1/shifts/s-Caja-2/count');
    await press('Registrar conteo');
    await screen.findByText(OFFLINE);

    await type('Efectivo contado', '40000');
    expect(screen.getByLabelText('Efectivo contado').props.value).toBe('50000');
    expect(screen.queryByRole('button', { name: 'Cancelar' })).toBeNull();

    await press('Forzar cierre, Caja 3');
    expect(screen.getByLabelText('Nota del cierre')).toBeTruthy();
    api.offlinePaths.clear();
    await press('Reintentar');

    await waitFor(() => expect(api.countRequests).toHaveLength(1));
    expect(api.countRequests[0]?.body).toEqual({ countedCash: 50000 });
    expect(new Set(api.sentKeys).size).toBe(1);
  });

  it('la nota queda bloqueada y solo se puede reintentar o descartar', async () => {
    api.unclosedShifts = [closing('Caja 3', 'Marta Gil')];
    await openShiftTab();
    await press('Forzar cierre, Caja 3');
    await type('Nota del cierre', 'Se desconectó');
    api.dropNextAnswer = true;
    await press('Cerrar turno a la fuerza');
    await screen.findByText(OFFLINE);

    await type('Nota del cierre', 'Otra nota');
    expect(screen.getByLabelText('Nota del cierre').props.value).toBe('Se desconectó');
    expect(screen.queryByRole('button', { name: 'Cerrar más tarde' })).toBeNull();

    api.offline = false;
    await press('Descartar');

    expect(await screen.findByText('No hay turnos de otras personas sin cerrar')).toBeTruthy();
    expect(api.forceCloseRequests).toHaveLength(1);
  });
});
