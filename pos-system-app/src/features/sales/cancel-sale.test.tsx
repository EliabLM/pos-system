import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { money } from '@/features/shift/format';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, PASSWORD, sale } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

/** The detail of the sale A-000007, reached as a person does: Vender, Ver ventas, the row. */
async function openSale() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Vender, tab/ }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Ver ventas' }));
  await fireEvent.press(await screen.findByRole('button', { name: /^Venta A-000007/ }));
  await screen.findByRole('header', { name: 'Venta A-000007' });
}

const press = async (name: string) => fireEvent.press(await screen.findByRole('button', { name }));
const writeReason = (text: string) => fireEvent.changeText(screen.getByLabelText('Motivo'), text);

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
  api.sales = [sale('A-000007')];
});

describe('anular desde el detalle', () => {
  it('anula con su motivo y el detalle queda como anulada, sin poder anularla otra vez', async () => {
    await openSale();

    await press('Anular venta');
    await writeReason('  Cobré dos veces  ');
    await press('Confirmar anulación');

    expect(await screen.findByLabelText('Estado: Anulada')).toBeTruthy();
    expect(api.cancelRequests.map((request) => request.body)).toEqual([{ reason: 'Cobré dos veces' }]);
    expect(screen.queryByRole('button', { name: 'Anular venta' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Confirmar anulación' })).toBeNull();
  });

  it('al propietario le avisa cuánto sale como devolución cuando hay efectivo de turnos cerrados', async () => {
    api.sales = [sale('A-000007', { cashInClosedShifts: 3000 })];
    await openSale();

    await press('Anular venta');

    expect(
      await screen.findByText(`${money.format(3000)} en efectivo salen como devolución de tu turno abierto.`),
    ).toBeTruthy();
  });

  it.each([
    ['al propietario sin efectivo en turnos cerrados', 'OWNER', 0],
    ['al administrador', 'ADMIN', 3000],
  ] as const)('no habla de devolución %s', async (_who, role, cashInClosedShifts) => {
    api.role = role;
    api.sales = [sale('A-000007', { cashInClosedShifts })];
    await openSale();

    await press('Anular venta');

    expect(screen.getByLabelText('Motivo')).toBeTruthy();
    expect(screen.queryByText(/devolución/)).toBeNull();
  });

  it('sin motivo no envía nada', async () => {
    await openSale();

    await press('Anular venta');
    await writeReason('   ');
    await press('Confirmar anulación');

    expect(screen.getByText('Escribe el motivo')).toBeTruthy();
    expect(api.cancelRequests).toEqual([]);
  });

  it('se puede arrepentir antes de confirmar', async () => {
    await openSale();

    await press('Anular venta');
    await press('No anular');

    expect(screen.queryByLabelText('Motivo')).toBeNull();
    expect(screen.getByRole('button', { name: 'Anular venta' })).toBeTruthy();
    expect(api.cancelRequests).toEqual([]);
  });

  it('una venta anulada no ofrece anular', async () => {
    api.sales = [sale('A-000007', { status: 'CANCELLED' })];

    await openSale();

    expect(screen.queryByRole('button', { name: 'Anular venta' })).toBeNull();
  });

  it.each([
    [403, 'Solo puedes anular ventas de tu turno abierto'],
    [409, 'Este turno está en cierre'],
    [409, 'Necesitas un turno abierto para registrar la devolución del efectivo'],
  ])('dice por qué la API no deja anular (%i: %s)', async (status, detail) => {
    api.cancelDenial = { status, detail };
    await openSale();

    await press('Anular venta');
    await writeReason('Cobré dos veces');
    await press('Confirmar anulación');

    expect(await screen.findByText(detail)).toBeTruthy();
    expect(screen.getByLabelText('Estado: Pagada')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
  });

  it('si la respuesta se pierde, reintentar usa la misma clave y no la anula dos veces', async () => {
    api.dropNextCancelAnswer = true;
    await openSale();

    await press('Anular venta');
    await writeReason('Cobré dos veces');
    await press('Confirmar anulación');
    expect(await screen.findByText(/No se pudo conectar/, {}, { timeout: 3000 })).toBeTruthy();

    api.offline = false;
    await press('Reintentar');

    expect(await screen.findByLabelText('Estado: Anulada')).toBeTruthy();
    const keys = api.cancelRequests.map((request) => request.key);
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
    expect(api.cancellations).toBe(1);
  });

  it('otro motivo es otro intento, con otra clave', async () => {
    api.offlinePaths.add('/api/v1/sales/v-A-000007/cancel');
    await openSale();

    await press('Anular venta');
    await writeReason('Cobré dos veces');
    await press('Confirmar anulación');
    await screen.findByRole('button', { name: 'Reintentar' }, { timeout: 3000 });
    api.offlinePaths.clear();
    await writeReason('El cliente devolvió todo');
    await press('Confirmar anulación');

    await waitFor(() => expect(api.cancellations).toBe(1));
    expect(new Set(api.sentKeys.slice(-2)).size).toBe(2);
  });
});
