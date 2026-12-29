import { beforeEach, describe, expect, it } from '@jest/globals';
import type { CustomerAccount } from '@pos/dto-types';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { router } from 'expo-router';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { customer, fakeApi, ME, openShift, PASSWORD, paymentMethod, product, seller } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const LUIS = 'c-Luis-Herrera';
const centro = { id: 's-Centro', name: 'Tienda Centro' };

const luisAccount = (): CustomerAccount => ({
  customer: { id: LUIS, firstName: 'Luis', lastName: 'Herrera', document: null, documentType: null, phone: null, isActive: true, createdAt: '2026-01-10T15:00:00.000Z' },
  store: null,
  summary: { balance: 120_000, overdue: 120_000, salesCount: 1, openingBalancesCount: 0, storesCount: 1, upcoming: { amount: 0, count: 0, from: '2026-12-28', to: '2027-01-04' } },
  debts: [
    {
      kind: 'SALE',
      saleId: 'v-0874',
      saleNumber: 'V-0874',
      openingBalanceId: null,
      saleDate: '2026-10-20',
      dueDate: '2026-12-12',
      total: 200_000,
      paid: 80_000,
      balance: 120_000,
      state: 'OVERDUE',
      store: centro,
    },
  ],
  payments: [],
  writtenOff: { summary: { count: 0, salesCount: 0, openingBalancesCount: 0, lost: 0, recovered: 0, stillLost: 0 }, rows: [] },
});

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
  api.currentShift = openShift('Caja 1');
  api.products = [product('Arroz', { salePrice: 2500, currentStock: 10 })];
  api.sellers = [seller('Laura')];
  api.paymentMethods = [paymentMethod('Efectivo', 'CASH'), paymentMethod('Crédito', 'CREDIT')];
  api.customers = [customer('Luis', 'Herrera')];
  api.customerAccounts.set(LUIS, luisAccount());
  api.creditWarnings.set(LUIS, { overdue: 120000, lost: 0, store: null });
});

describe('aviso al fiar después de un abono', () => {
  it('al recibir el abono y volver a Vender, el aviso se vuelve a consultar y ya no dice lo viejo', async () => {
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app');
    await fireEvent.press(await screen.findByRole('button', { name: /^Vender, tab/ }));
    await screen.findByLabelText('Buscar producto');
    await fireEvent.press(screen.getByRole('radio', { name: 'A crédito' }));
    await fireEvent.changeText(screen.getByLabelText('Buscar cliente'), 'luis');
    await fireEvent.press(await screen.findByRole('button', { name: 'Elegir Luis Herrera' }));
    expect(await screen.findByText(/^Debe \$\s?120\.000 vencidos\.$/)).toBeTruthy();

    await press('Ver cuenta');
    await press('Recibir abono');
    api.creditWarnings.set(LUIS, { overdue: 0, lost: 0, store: null });
    await fireEvent.changeText(await screen.findByLabelText('Monto que entregó'), '120.000');
    const box = await screen.findByLabelText('Así se reparte');
    await waitFor(() => expect(within(box).getAllByLabelText(/, (no )?se abona/)).toHaveLength(1));
    await fireEvent.press((await screen.findAllByRole('button', { name: /^Recibir \$\s?120\.000$/ })).at(-1)!);
    await screen.findByText(/^Abono recibido/);

    await act(async () => router.back());

    await waitFor(() => expect(screen.queryByText(/vencidos/)).toBeNull());
    expect(api.creditWarningRequests.length).toBeGreaterThan(1);
  });
});
