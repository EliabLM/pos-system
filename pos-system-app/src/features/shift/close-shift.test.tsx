import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { closingShift, fakeApi, ME, openShift, PASSWORD, pendingSale } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const OFFLINE = 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo';
const KEY = expect.stringMatching(/^[0-9a-f-]{36}$/);

async function openShiftTab() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Turno, tab/ }));
}

async function typeCount(amount: string) {
  await openShiftTab();
  await fireEvent.press(await screen.findByRole('button', { name: 'Cerrar turno' }));
  await fireEvent.changeText(screen.getByLabelText('Efectivo contado'), amount);
}

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('cierre ciego en la pestaña Turno', () => {
  it('cuenta sin ver el esperado y, al registrar el conteo, muestra esperado y descuadre', async () => {
    api.currentShift = openShift('Caja 1');
    api.expectedCash = 105000;

    await typeCount('104.500');

    expect(screen.queryByText('Efectivo esperado')).toBeNull();
    expect(screen.queryByText(/105\.000/)).toBeNull();
    expect(screen.getByText(/El conteo queda fijo/)).toBeTruthy();

    await press('Registrar conteo');

    expect(await screen.findByText('Turno en cierre')).toBeTruthy();
    expect(screen.getByText(/105\.000/)).toBeTruthy();
    expect(screen.getByText(/104\.500/)).toBeTruthy();
    expect(screen.getByText(/Faltante: \$\s?500/)).toBeTruthy();
    expect(screen.queryByLabelText('Efectivo contado')).toBeNull();
    expect(api.countRequests).toEqual([{ id: 's-abierto', key: KEY, body: { countedCash: 104500 } }]);
  });

  it('sin monto no envía el conteo', async () => {
    api.currentShift = openShift('Caja 1');

    await typeCount('');
    await press('Registrar conteo');

    expect(await screen.findByText('Escribe el efectivo que contaste en la caja')).toBeTruthy();
    expect(api.countRequests).toHaveLength(0);
  });

  it('retoma un turno en cierre pidiendo solo la nota', async () => {
    api.currentShift = closingShift('Caja 1', { countedCash: 52000, expectedCash: 50000, difference: 2000 });

    await openShiftTab();

    expect(await screen.findByText('Turno en cierre')).toBeTruthy();
    expect(screen.getByText(/Sobrante: \$\s?2\.000/)).toBeTruthy();
    expect(screen.getByLabelText('Nota del cierre')).toBeTruthy();
    expect(screen.queryByLabelText('Efectivo contado')).toBeNull();
  });

  it('con descuadre exige la nota y al cerrar vuelve a la apertura', async () => {
    api.currentShift = closingShift('Caja 1', { countedCash: 49000, expectedCash: 50000, difference: -1000 });
    await openShiftTab();
    await screen.findByText('Turno en cierre');

    await press('Cerrar turno');
    expect(await screen.findByText('Escribe una nota que explique el descuadre')).toBeTruthy();
    expect(api.closeRequests).toHaveLength(0);

    await fireEvent.changeText(screen.getByLabelText('Nota del cierre'), 'Di mal un cambio');
    await press('Cerrar turno');

    expect(await screen.findByText('Turno cerrado')).toBeTruthy();
    expect(screen.getByText('No tienes un turno abierto')).toBeTruthy();
    expect(api.closeRequests).toEqual([{ id: 's-abierto', key: KEY, body: { note: 'Di mal un cambio' } }]);
  });

  it('sin descuadre cierra sin nota', async () => {
    api.currentShift = closingShift('Caja 1', { countedCash: 50000, expectedCash: 50000, difference: 0 });
    await openShiftTab();
    await screen.findByText('Turno en cierre');
    expect(screen.getByText('Cuadra')).toBeTruthy();

    await press('Cerrar turno');

    expect(await screen.findByText('Turno cerrado')).toBeTruthy();
    expect(api.closeRequests[0]?.body).toEqual({ note: null });
  });

  it('avisa cuántas ventas pendientes de aprobación canceló el cierre', async () => {
    api.currentShift = closingShift('Caja 1', { countedCash: 50000, expectedCash: 50000, difference: 0 });
    const shiftId = api.currentShift.id;
    api.pendingSales = [pendingSale('ps-1', { shiftId }), pendingSale('ps-2', { shiftId })];
    await openShiftTab();
    await screen.findByText('Turno en cierre');

    await press('Cerrar turno');

    expect(await screen.findByText('Se cancelaron 2 ventas pendientes de aprobación')).toBeTruthy();
    expect(screen.getByText('Turno cerrado')).toBeTruthy();
  });

  it('sin ventas pendientes el cierre no avisa de ninguna', async () => {
    api.currentShift = closingShift('Caja 1', { countedCash: 50000, expectedCash: 50000, difference: 0 });
    await openShiftTab();
    await screen.findByText('Turno en cierre');

    await press('Cerrar turno');

    expect(await screen.findByText('Turno cerrado')).toBeTruthy();
    expect(screen.queryByText(/pendientes? de aprobación/)).toBeNull();
  });

  it('sin red al contar avisa y el reintento reutiliza la clave', async () => {
    api.currentShift = openShift('Caja 1');
    await typeCount('50000');

    api.offline = true;
    await press('Registrar conteo');
    expect(await screen.findByText(OFFLINE)).toBeTruthy();

    api.offline = false;
    await press('Reintentar');

    expect(await screen.findByText('Turno en cierre')).toBeTruthy();
    expect(api.sentKeys).toHaveLength(2);
    expect(api.sentKeys[1]).toBe(api.sentKeys[0]);
  });

  it('si la respuesta del cierre se pierde, el reintento con la misma clave cierra una sola vez', async () => {
    api.currentShift = closingShift('Caja 1', { countedCash: 50000, expectedCash: 50000, difference: 0 });
    await openShiftTab();
    await screen.findByText('Turno en cierre');

    api.dropNextCloseAnswer = true;
    await press('Cerrar turno');
    expect(await screen.findByText(OFFLINE)).toBeTruthy();

    api.offline = false;
    await press('Reintentar');

    expect(await screen.findByText('Turno cerrado')).toBeTruthy();
    expect(api.closeRequests).toHaveLength(2);
    expect(api.closeRequests[1]?.key).toBe(api.closeRequests[0]?.key);
  });

  it('si el turno ya se contó en otro dispositivo, muestra el conteo guardado', async () => {
    api.currentShift = openShift('Caja 1');
    await typeCount('1000');
    api.currentShift = closingShift('Caja 1', { countedCash: 50000, expectedCash: 50000, difference: 0 });

    await press('Registrar conteo');

    expect(await screen.findByText('Turno en cierre')).toBeTruthy();
    expect(screen.getByText('Cuadra')).toBeTruthy();
  });
});

describe('cuando no se sabe si el cierre se guardó', () => {
  it('el conteo queda bloqueado, no se puede cancelar y reintentar repite la misma petición', async () => {
    api.currentShift = openShift('Caja 1');
    await typeCount('50000');
    api.dropNextAnswer = true;
    await press('Registrar conteo');
    await screen.findByText(OFFLINE);

    await fireEvent.changeText(screen.getByLabelText('Efectivo contado'), '40000');
    expect(screen.getByLabelText('Efectivo contado').props.value).toBe('50000');
    expect(screen.queryByRole('button', { name: 'Registrar conteo' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancelar' })).toBeNull();

    api.offline = false;
    await press('Reintentar');

    expect(await screen.findByText('Turno en cierre')).toBeTruthy();
    expect(api.countRequests[1]).toEqual(api.countRequests[0]);
  });

  it('descartar el conteo vuelve a leer el turno y muestra el conteo que sí quedó', async () => {
    api.currentShift = openShift('Caja 1');
    await typeCount('49000');
    api.dropNextAnswer = true;
    await press('Registrar conteo');
    await screen.findByText(/No sabemos si se guardó.*revisa el estado del turno/);

    api.offline = false;
    await press('Descartar');

    expect(await screen.findByText('Turno en cierre')).toBeTruthy();
    expect(screen.getByText(/Faltante/)).toBeTruthy();
    expect(api.countRequests).toHaveLength(1);
  });

  it('la nota del cierre queda bloqueada y reintentar repite la misma petición', async () => {
    api.currentShift = closingShift('Caja 1', { countedCash: 49000, expectedCash: 50000, difference: -1000 });
    await openShiftTab();
    await fireEvent.changeText(await screen.findByLabelText('Nota del cierre'), 'Faltó un vuelto');
    api.dropNextAnswer = true;
    await press('Cerrar turno');
    await screen.findByText(OFFLINE);

    await fireEvent.changeText(screen.getByLabelText('Nota del cierre'), 'Otra nota');
    expect(screen.getByLabelText('Nota del cierre').props.value).toBe('Faltó un vuelto');
    expect(screen.queryByRole('button', { name: 'Cerrar turno' })).toBeNull();

    api.offline = false;
    await press('Reintentar');

    expect(await screen.findByText('Turno cerrado')).toBeTruthy();
    expect(api.closeRequests[1]).toEqual(api.closeRequests[0]);
  });

  it('descartar el cierre vuelve a leer el turno y, si no se cerró, deja escribir otra nota', async () => {
    api.currentShift = closingShift('Caja 1', { countedCash: 49000, expectedCash: 50000, difference: -1000 });
    await openShiftTab();
    await fireEvent.changeText(await screen.findByLabelText('Nota del cierre'), 'Faltó un vuelto');
    api.offline = true;
    await press('Cerrar turno');
    await screen.findByText(OFFLINE);

    api.offline = false;
    await press('Descartar');

    await waitFor(() => expect(screen.getByLabelText('Nota del cierre').props.value).toBe(''));
    await fireEvent.changeText(screen.getByLabelText('Nota del cierre'), 'Otra nota');
    await press('Cerrar turno');
    expect(await screen.findByText('Turno cerrado')).toBeTruthy();
    expect(new Set(api.sentKeys).size).toBe(2);
  });
});
