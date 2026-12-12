import { beforeEach, describe, expect, it } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, openShift, PASSWORD, shiftOption } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const OFFLINE = 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo';

async function openShiftTab() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Turno, tab/ }));
}

async function fill(caja: string, base: string) {
  await fireEvent.press(await screen.findByRole('radio', { name: new RegExp(`^${caja}`) }));
  await fireEvent.changeText(screen.getByLabelText('Base contada'), base);
}

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('pestaña Turno', () => {
  it('aparece entre Clientes y Perfil y, sin turno, lista las cajas libres y las ocupadas por quién', async () => {
    api.shiftOptions = [
      shiftOption('Caja 1'),
      shiftOption('Caja 2', {
        openShift: { id: 's9', openedAt: '2026-12-09T13:00:00.000Z', openedBy: { id: 'u9', name: 'Carlos Ruiz' } },
      }),
    ];

    await openShiftTab();

    expect(await screen.findByText('No tienes un turno abierto')).toBeTruthy();
    expect(screen.getByRole('radio', { name: /^Caja 1, Tienda Centro, libre/ })).toBeTruthy();
    expect(screen.getByText('Abierta por Carlos Ruiz')).toBeTruthy();
    expect(screen.getByRole('radio', { name: /^Caja 2.*abierta por Carlos Ruiz/ }).props.accessibilityState).toMatchObject({
      disabled: true,
    });
    expect(screen.getByRole('button', { name: /^Clientes, tab/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Perfil, tab/ })).toBeTruthy();
  });

  it('con turno abierto muestra la caja, la tienda, desde cuándo y la base', async () => {
    api.currentShift = openShift('Caja 1', { base: 50000 });

    await openShiftTab();

    expect(await screen.findByText('Turno abierto')).toBeTruthy();
    expect(screen.getByText('Caja 1 · Tienda Centro')).toBeTruthy();
    expect(screen.getByText(/8:00/)).toBeTruthy();
    expect(screen.getByText(/50\.000/)).toBeTruthy();
    expect(screen.queryByText('Abrir turno')).toBeNull();
  });

  it('la base arranca vacía y el último cierre se muestra solo como referencia, con la diferencia', async () => {
    api.shiftOptions = [shiftOption('Caja 1', { lastCountedCash: 42500 })];
    await openShiftTab();

    await fireEvent.press(await screen.findByRole('radio', { name: /^Caja 1/ }));

    expect(screen.getByLabelText('Base contada').props.value).toBe('');
    expect(screen.getByText(/Último cierre de esta caja: \$\s?42\.500/)).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Base contada'), '40.000');

    expect(screen.getByText(/Diferencia de apertura: -\$\s?2\.500/)).toBeTruthy();
  });

  it('abre el turno con la base contada y una Idempotency-Key, y luego lo muestra', async () => {
    api.shiftOptions = [shiftOption('Caja 1', { lastCountedCash: 42500 })];
    await openShiftTab();

    await fill('Caja 1', '40.000');
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir turno' }));

    expect(await screen.findByText('Turno abierto')).toBeTruthy();
    expect(screen.getByText('Caja 1 · Tienda Centro')).toBeTruthy();
    expect(api.openRequests).toEqual([{ key: expect.stringMatching(/^[0-9a-f-]{36}$/), body: { cashRegisterId: 'r-Caja 1', base: 40000 } }]);
  });

  it('sin caja o sin base no envía nada y dice qué falta', async () => {
    api.shiftOptions = [shiftOption('Caja 1')];
    await openShiftTab();
    await screen.findByText('No tienes un turno abierto');

    await fireEvent.press(screen.getByRole('button', { name: 'Abrir turno' }));
    expect(await screen.findByText('Elige una caja libre')).toBeTruthy();

    await fireEvent.press(screen.getByRole('radio', { name: /^Caja 1/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir turno' }));
    expect(await screen.findByText('Escribe la base que contaste en la caja')).toBeTruthy();
    expect(api.openRequests).toHaveLength(0);
  });

  it('un conflicto de la API muestra su mensaje claro', async () => {
    api.shiftOptions = [shiftOption('Caja 1')];
    await openShiftTab();
    await fill('Caja 1', '0');
    api.shiftOptions[0] = shiftOption('Caja 1', {
      openShift: { id: 's9', openedAt: '2026-12-09T13:00:00.000Z', openedBy: { id: 'u9', name: 'Carlos Ruiz' } },
    });

    await fireEvent.press(screen.getByRole('button', { name: 'Abrir turno' }));

    expect(await screen.findByText('La caja ya tiene un turno abierto')).toBeTruthy();
    expect(await screen.findByText('Abierta por Carlos Ruiz')).toBeTruthy();
  });

  it('sin red avisa, no guarda nada y el reintento reutiliza la clave', async () => {
    api.shiftOptions = [shiftOption('Caja 1')];
    await openShiftTab();
    await fill('Caja 1', '10000');

    api.offline = true;
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir turno' }));

    expect(await screen.findByText(OFFLINE)).toBeTruthy();
    expect(api.openedShifts).toHaveLength(0);

    api.offline = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Turno abierto')).toBeTruthy();
    expect(api.sentKeys).toHaveLength(2);
    expect(api.sentKeys[1]).toBe(api.sentKeys[0]);
    expect(api.openRequests).toHaveLength(1);
  });

  it('si la respuesta se pierde tras guardar, el reintento con la misma clave no abre dos turnos', async () => {
    api.shiftOptions = [shiftOption('Caja 1')];
    await openShiftTab();
    await fill('Caja 1', '10000');

    api.dropNextOpenAnswer = true;
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir turno' }));
    expect(await screen.findByText(OFFLINE)).toBeTruthy();

    api.offline = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Turno abierto')).toBeTruthy();
    expect(api.openRequests).toHaveLength(2);
    expect(api.openRequests[1]?.key).toBe(api.openRequests[0]?.key);
    expect(api.openedShifts).toHaveLength(1);
  });

  it('sin respuesta bloquea la caja y la base, y reintentar repite la misma petición', async () => {
    api.shiftOptions = [shiftOption('Caja 1'), shiftOption('Caja 2')];
    await openShiftTab();
    await fill('Caja 1', '10000');
    api.offline = true;
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir turno' }));
    await screen.findByText(OFFLINE);

    await fill('Caja 2', '12000');
    expect(screen.getByRole('radio', { name: /^Caja 1/ })).toBeChecked();
    expect(screen.getByLabelText('Base contada').props.value).toBe('10000');
    expect(screen.queryByRole('button', { name: 'Abrir turno' })).toBeNull();

    api.offline = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Turno abierto')).toBeTruthy();
    expect(new Set(api.sentKeys).size).toBe(1);
    expect(api.openRequests.map((request) => request.body)).toEqual([{ cashRegisterId: 'r-Caja 1', base: 10000 }]);
  });

  it('si las cajas no se pueden volver a leer, el intento sigue en pantalla', async () => {
    api.shiftOptions = [shiftOption('Caja 1')];
    await openShiftTab();
    await fill('Caja 1', '10000');
    api.offline = true;
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir turno' }));
    await screen.findByText(/No se pudo actualizar el turno/, {}, { timeout: 5000 });

    expect(screen.getByLabelText('Base contada').props.value).toBe('10000');
    expect(screen.getByRole('button', { name: 'Descartar' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Reintentar cajas' }, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
  });

  it('si falla la lectura de las cajas al refrescar, el formulario sigue y el error va encima', async () => {
    api.shiftOptions = [shiftOption('Caja 1')];
    await openShiftTab();
    await fill('Caja 1', '10000');

    api.offlinePaths.add('/api/v1/shifts/options');
    await act(async () => {
      void queryClient.refetchQueries({ queryKey: ['shift', 'options'] });
    });

    expect(await screen.findByText(OFFLINE, {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /^Caja 1/ })).toBeChecked();
    expect(screen.getByLabelText('Base contada').props.value).toBe('10000');

    api.offlinePaths.clear();
    api.shiftOptions = [shiftOption('Caja 1'), shiftOption('Caja 2')];
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('radio', { name: /^Caja 2/ })).toBeTruthy();
    expect(screen.queryByText(OFFLINE)).toBeNull();
    expect(screen.getByLabelText('Base contada').props.value).toBe('10000');
  });

  it('descartar vuelve a leer el turno y la apertura corregida lleva otra clave', async () => {
    api.shiftOptions = [shiftOption('Caja 1')];
    await openShiftTab();
    await fill('Caja 1', '10000');
    api.offline = true;
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir turno' }));
    await screen.findByText(/No sabemos si se guardó.*revisa si el turno quedó abierto/);

    api.offline = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Descartar' }));
    await waitFor(() => expect(screen.getByLabelText('Base contada').props.value).toBe(''));
    await fill('Caja 1', '12000');
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir turno' }));

    expect(await screen.findByText('Turno abierto')).toBeTruthy();
    expect(new Set(api.sentKeys).size).toBe(2);
  });

  it('si al descartar el turno ya estaba abierto, lo muestra y no deja abrir otro', async () => {
    api.shiftOptions = [shiftOption('Caja 1')];
    await openShiftTab();
    await fill('Caja 1', '10000');
    api.dropNextAnswer = true;
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir turno' }));
    await screen.findByText(OFFLINE);

    api.offline = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Descartar' }));

    expect(await screen.findByText('Turno abierto')).toBeTruthy();
    expect(api.openedShifts).toHaveLength(1);
  });

  it('sin red al cargar muestra el mensaje y reintenta', async () => {
    api.shiftOptions = [shiftOption('Caja 1')];
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app');
    await screen.findByText('Ningún producto está en su stock mínimo.');

    api.offline = true;
    await fireEvent.press(screen.getByRole('button', { name: /^Turno, tab/ }));
    expect(await screen.findByText(OFFLINE, {}, { timeout: 5000 })).toBeTruthy();

    api.offline = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('No tienes un turno abierto')).toBeTruthy();
  });

  it('un 401 al abrir vuelve al inicio de sesión', async () => {
    api.shiftOptions = [shiftOption('Caja 1')];
    await openShiftTab();
    await fill('Caja 1', '0');

    api.revokeAll();
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir turno' }));

    await waitFor(() => expect(screen.getByText('Bienvenido')).toBeTruthy());
  });
});
