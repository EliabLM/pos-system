import { beforeEach, describe, expect, it } from '@jest/globals';
import type { LoansSummary } from '@pos/dto-types';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';

import { dayKey } from '@/features/audit/format';
import { loanMoney as money } from '@/features/loans/loan-draft';
import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { fakeApi, loan, ME, PASSWORD } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const today = () => dayKey(new Date());

async function openApp() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
}

type Line = LoansSummary['upcoming']['lines'][number];

const efrain = (fields: Partial<Line> = {}): Line => ({
  loanId: 'ln-1',
  lender: 'Don Efraín Rojas',
  frequency: 'DAILY',
  count: 8,
  amount: 160_000,
  installmentAmount: 20_000,
  firstDate: today(),
  lastDate: '2027-01-02',
  ...fields,
});

const summary = (fields: Partial<LoansSummary> = {}): Partial<LoansSummary> => ({
  withPlan: 1,
  overdue: { amount: 40_000, count: 2, lines: [{ ...efrain({ count: 2, amount: 40_000 }), firstDate: '2026-12-24', lastDate: '2026-12-25' }] },
  today: { amount: 20_000, count: 1 },
  upcoming: { from: today(), to: '2027-01-02', amount: 160_000, count: 8, lines: [efrain()] },
  ...fields,
});

const loanRequests = () => api.requests.filter((request) => request.includes('/api/v1/loans'));

const loansCard = () => screen.getByRole('button', { name: /^Préstamos\. Vencido/ });

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('la tarjeta Préstamos de Inicio', () => {
  it('muestra lo vencido, la cuota de hoy y los próximos 7 días con las cifras de la API', async () => {
    api.loansSummary = summary();

    await openApp();

    expect(
      await screen.findByRole('button', {
        name: `Préstamos. Vencido ${money.format(40_000)}, 2 cuotas. Cuota de hoy ${money.format(20_000)}, Don Efraín Rojas. Próximos 7 días ${money.format(160_000)}, 8 cuotas diarias de ${money.format(20_000)}, Don Efraín Rojas`,
      }),
    ).toBeTruthy();
    expect(within(loansCard()).getByText('Vencido')).toBeTruthy();
    expect(screen.getByText('2 cuotas')).toBeTruthy();
    expect(screen.getByText('Cuota de hoy')).toBeTruthy();
    expect(screen.getByText(`Próximos 7 días: ${money.format(160_000)} · 8 cuotas diarias de ${money.format(20_000)}, Don Efraín Rojas`)).toBeTruthy();
    expect(screen.getByText(money.format(40_000))).toBeTruthy();
    expect(screen.getByText(money.format(20_000), { exact: true })).toBeTruthy();
  });

  it('va aparte de Cuentas por pagar y no dice que depende de la tienda', async () => {
    api.loansSummary = summary();
    api.payablesSummary = { total: 1_980_000, overdue: 880_000, overdueSuppliers: 2, suppliers: 3, upcoming: { amount: 1_100_000, count: 2, from: today(), to: '2027-01-02' } };

    await openApp();

    expect(await screen.findByRole('button', { name: /^Préstamos\. Vencido/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Cuentas por pagar\. Vencido \$\s?880\.000/ })).toBeTruthy();
    expect(screen.getByText('2 proveedores')).toBeTruthy();
  });

  it('sin nada vencido lo dice y no pinta de rojo', async () => {
    api.loansSummary = summary({ overdue: { amount: 0, count: 0, lines: [] } });

    await openApp();

    await screen.findByRole('button', { name: /^Préstamos\. Vencido/ });
    expect(within(loansCard()).getByText('Nada vencido')).toBeTruthy();
  });

  it('con varios préstamos vencidos o con cuota hoy dice cuántos son', async () => {
    api.loansSummary = summary({
      today: { amount: 50_000, count: 2 },
      upcoming: {
        from: today(),
        to: '2027-01-02',
        amount: 300_000,
        count: 10,
        lines: [efrain({ count: 8, amount: 160_000 }), efrain({ loanId: 'ln-2', lender: 'Banco Andino', frequency: 'WEEKLY', count: 1, amount: 30_000, installmentAmount: 30_000 })],
      },
    });
    await openApp();

    expect(await screen.findByText('2 préstamos')).toBeTruthy();
    expect(screen.getByText(/y 1 préstamo más$/)).toBeTruthy();
  });

  it('con una sola cuota y ninguna hoy lo dice en singular', async () => {
    api.loansSummary = summary({
      overdue: { amount: 20_000, count: 1, lines: [] },
      today: { amount: 0, count: 0 },
      upcoming: {
        from: today(),
        to: '2027-01-02',
        amount: 500_000,
        count: 1,
        lines: [efrain({ lender: 'Banco Andino', frequency: 'MONTHLY', count: 1, amount: 500_000, installmentAmount: 500_000, firstDate: '2026-12-30', lastDate: '2026-12-30' })],
      },
    });

    await openApp();

    expect(await screen.findByText('1 cuota')).toBeTruthy();
    expect(screen.getByText('Ninguna cuota')).toBeTruthy();
    expect(screen.getByText(`Próximos 7 días: ${money.format(500_000)} · 1 cuota mensual de ${money.format(500_000)}, Banco Andino`)).toBeTruthy();
  });

  it('con préstamos pero ninguno con plan no aparece', async () => {
    api.loansSummary = { withPlan: 0 };

    await openApp();

    await screen.findByText('Alertas de stock');
    await waitFor(() => expect(loanRequests()).toHaveLength(1));
    expect(screen.queryByText('Préstamos')).toBeNull();
  });

  it('tocarla abre Préstamos', async () => {
    api.loans = [loan('ln-1', { lender: 'Don Efraín Rojas' })];
    api.loansSummary = summary();
    await openApp();

    await fireEvent.press(await screen.findByRole('button', { name: /^Préstamos\. Vencido/ }));

    expect(await screen.findByText('Capital que debes')).toBeTruthy();
  });

  it('el filtro de tienda no la cambia ni se lo manda a la API', async () => {
    api.stores = [{ id: 'store-1', name: 'Sucursal Norte' }];
    api.loansSummary = summary();
    await openApp();
    await screen.findByText('2 cuotas');

    await fireEvent.press(screen.getByRole('button', { name: 'Tienda: Todas las tiendas. Cambiar' }));
    await fireEvent.press(await screen.findByRole('button', { name: /Sucursal Norte/ }));
    await screen.findByRole('button', { name: 'Tienda: Sucursal Norte. Cambiar' });

    expect(await screen.findByText('2 cuotas')).toBeTruthy();
    expect(loanRequests()).toHaveLength(1);
    expect(loanRequests().every((request) => !request.includes('storeId'))).toBe(true);
  });

  it('al volver a Inicio después de pagar, trae las cifras nuevas', async () => {
    api.loans = [loan('ln-1', { lender: 'Don Efraín Rojas' })];
    api.loansSummary = summary();
    await openApp();
    await fireEvent.press(await screen.findByRole('button', { name: /^Préstamos\. Vencido/ }));
    await screen.findByText('Capital que debes');

    api.loansSummary = summary({ overdue: { amount: 0, count: 0, lines: [] }, today: { amount: 0, count: 0 } });
    await act(async () => router.back());

    await screen.findByRole('button', { name: /^Préstamos\. Vencido/ });
    await waitFor(() => expect(within(loansCard()).getByText('Nada vencido')).toBeTruthy());
  });

  it('el administrador no la ve ni la pide', async () => {
    api.role = 'ADMIN';
    api.store = { id: 'store-1', name: 'Sucursal Centro' };
    api.loansSummary = summary();

    await openApp();

    await screen.findByText('Alertas de stock');
    expect(screen.queryByText('Préstamos')).toBeNull();
    expect(loanRequests()).toEqual([]);
  });

  it('si falla al cargar, lo dice y Reintentar la pide otra vez', async () => {
    api.failLoansSummary = true;
    await openApp();

    expect(await screen.findByText('Error interno')).toBeTruthy();
    expect(screen.queryByText('Préstamos')).toBeNull();

    api.failLoansSummary = false;
    api.loansSummary = summary();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('2 cuotas')).toBeTruthy();
  });
});
