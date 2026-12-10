import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, openShift, PASSWORD, shiftOption } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const OFFLINE = 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo';

/** The Turno tab of someone signed in with a shift open. */
async function openShiftTab() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Turno, tab/ }));
}

async function fill(amount: string, reason: string) {
  await fireEvent.changeText(await screen.findByLabelText('Monto'), amount);
  await fireEvent.changeText(screen.getByLabelText('Motivo'), reason);
}

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

/** A line of the summary: its label and value are read together. */
const line = (label: string, value: string) =>
  screen.findByLabelText(new RegExp(`^${label}: \\$?\\s?${value.replace('.', '\\.')}$`));

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
  api.currentShift = openShift('Caja 1', { base: 50000 });
});

describe('resumen del turno abierto', () => {
  it('muestra la caja, la base, los ingresos, los retiros y las ventas, sin el efectivo esperado', async () => {
    api.salesCount = 3;
    await openShiftTab();

    expect(await screen.findByText('Caja 1 · Tienda Centro')).toBeTruthy();
    expect(await line('Base', '50.000')).toBeTruthy();
    expect(await line('Ingresos', '0')).toBeTruthy();
    expect(await line('Retiros', '0')).toBeTruthy();
    expect(await line('Ventas', '3')).toBeTruthy();
    expect(screen.queryByText(/esperado/i)).toBeNull();
  });
});

describe('ingresos y retiros', () => {
  it('registra un retiro con monto, motivo y una Idempotency-Key, y lo suma al resumen', async () => {
    await openShiftTab();

    await fill('20.000', '  Llevar a la caja fuerte  ');
    await press('Registrar retiro');

    expect(await screen.findByText('Retiro registrado')).toBeTruthy();
    expect(await line('Retiros', '20.000')).toBeTruthy();
    expect(api.movementRequests).toEqual([
      {
        key: expect.stringMatching(/^[0-9a-f-]{36}$/),
        body: { type: 'WITHDRAWAL', amount: 20000, reason: 'Llevar a la caja fuerte' },
      },
    ]);
    expect(screen.getByLabelText('Monto').props.value).toBe('');
    expect(screen.getByLabelText('Motivo').props.value).toBe('');
  });

  it('registra un ingreso', async () => {
    await openShiftTab();

    await fireEvent.press(await screen.findByRole('radio', { name: 'Ingreso' }));
    await fill('5000', 'Cambio que trae el propietario');
    await press('Registrar ingreso');

    expect(await screen.findByText('Ingreso registrado')).toBeTruthy();
    expect(await line('Ingresos', '5.000')).toBeTruthy();
    expect(api.movements.map((movement) => movement.type)).toEqual(['DEPOSIT']);
  });

  it('dos movimientos iguales seguidos son dos intentos, cada uno con su clave', async () => {
    await openShiftTab();

    await fill('1000', 'Bolsas');
    await press('Registrar retiro');
    await screen.findByText('Retiro registrado');
    await fill('1000', 'Bolsas');
    await press('Registrar retiro');

    expect(await line('Retiros', '2.000')).toBeTruthy();
    expect(api.sentKeys[1]).not.toBe(api.sentKeys[0]);
  });

  it('explica que un error se corrige con el movimiento contrario y no ofrece editar ni borrar', async () => {
    await openShiftTab();

    expect(
      await screen.findByText(
        'Un movimiento no se edita ni se borra. Si te equivocas, registra el contrario y explica por qué.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: /editar|borrar|eliminar/i })).toBeNull();
  });

  it('sin monto mayor que cero o sin motivo no envía nada y dice qué falta', async () => {
    await openShiftTab();
    await screen.findByLabelText('Monto');

    await press('Registrar retiro');
    expect(await screen.findByText('Escribe un monto mayor que cero')).toBeTruthy();

    await fill('0', 'Motivo');
    await press('Registrar retiro');
    expect(await screen.findByText('Escribe un monto mayor que cero')).toBeTruthy();

    await fill('100', '   ');
    await press('Registrar retiro');
    expect(await screen.findByText('Escribe el motivo')).toBeTruthy();
    expect(api.movementRequests).toHaveLength(0);
  });

  it('muestra por qué la API rechaza un retiro', async () => {
    api.rejectWithdrawals = 'El retiro supera el efectivo esperado del turno: dejaría la caja en negativo';
    await openShiftTab();

    await fill('900.000', 'Demasiado');
    await press('Registrar retiro');

    expect(await screen.findByText(api.rejectWithdrawals)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Registrar retiro' })).toBeTruthy();
  });

  it('sin red avisa, no guarda nada y el reintento reutiliza la clave', async () => {
    await openShiftTab();
    await fill('1000', 'Bolsas');

    api.offline = true;
    await press('Registrar retiro');

    expect(await screen.findByText(OFFLINE)).toBeTruthy();
    expect(api.movements).toHaveLength(0);

    api.offline = false;
    await press('Reintentar');

    expect(await screen.findByText('Retiro registrado')).toBeTruthy();
    expect(api.sentKeys).toHaveLength(2);
    expect(api.sentKeys[1]).toBe(api.sentKeys[0]);
    expect(api.movements).toHaveLength(1);
  });

  it('si la respuesta se pierde y la app no logra refrescar, el formulario sigue y el reintento no duplica', async () => {
    await openShiftTab();
    await fill('1000', 'Bolsas');

    api.dropNextMovementAnswer = true;
    await press('Registrar retiro');
    await screen.findByText(OFFLINE);
    // The refresh after the write fails too, once its own retry is spent.
    const stale = 'No se pudo actualizar el turno. Desliza hacia abajo para intentarlo de nuevo';
    expect(await screen.findByText(stale, {}, { timeout: 5000 })).toBeTruthy();

    expect(screen.getByLabelText('Monto').props.value).toBe('1000');

    api.offline = false;
    await press('Reintentar');

    expect(await screen.findByText('Retiro registrado')).toBeTruthy();
    expect(api.movementRequests[1]?.key).toBe(api.movementRequests[0]?.key);
    expect(api.movements).toHaveLength(1);
  });

  it('ante un error del servidor conserva la clave: no se sabe si quedó guardado', async () => {
    await openShiftTab();
    await fill('1000', 'Bolsas');

    api.failNextWriteAnswer = 502;
    await press('Registrar retiro');
    expect(await screen.findByText('Ocurrió un error inesperado')).toBeTruthy();

    await press('Reintentar');

    expect(await screen.findByText('Retiro registrado')).toBeTruthy();
    expect(api.movementRequests[1]?.key).toBe(api.movementRequests[0]?.key);
    expect(api.movements).toHaveLength(1);
  });

  it('también al abrir el turno: tras un 500 el reintento usa la misma clave y no abre dos', async () => {
    api.currentShift = null;
    api.shiftOptions = [shiftOption('Caja 1')];
    await openShiftTab();
    await fireEvent.press(await screen.findByRole('radio', { name: /^Caja 1/ }));
    await fireEvent.changeText(screen.getByLabelText('Base contada'), '10000');

    api.failNextWriteAnswer = 500;
    // The refresh after the write does not show the opening yet when the person retries.
    api.staleShiftReads = true;
    await press('Abrir turno');
    await screen.findByText('Ocurrió un error inesperado');
    await press('Reintentar');

    await waitFor(() => expect(api.openRequests).toHaveLength(2));
    expect(api.openRequests[1]?.key).toBe(api.openRequests[0]?.key);
    expect(api.openedShifts).toHaveLength(1);
  });

  it('un 401 al registrar vuelve al inicio de sesión', async () => {
    await openShiftTab();
    await fill('1000', 'Bolsas');

    api.revokeAll();
    await press('Registrar retiro');

    await waitFor(() => expect(screen.getByText('Bienvenido')).toBeTruthy());
  });
});
