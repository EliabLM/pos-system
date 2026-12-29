import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { customer, fakeApi, ME, openShift, PASSWORD, paymentMethod, product, seller } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const LUIS = 'c-Luis-Herrera';
const MARTA = 'c-Marta-Gómez';

const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));

async function openSell() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Vender, tab/ }));
  await screen.findByLabelText('Buscar producto');
}

async function add(search: string, name: string) {
  await fireEvent.changeText(await screen.findByLabelText('Buscar producto'), search);
  await fireEvent.press(await screen.findByRole('button', { name: `Agregar ${name}` }));
}

async function pick(search: string, name: string) {
  await fireEvent.changeText(screen.getByLabelText('Buscar cliente'), search);
  await fireEvent.press(await screen.findByRole('button', { name: `Elegir ${name}` }));
}

const warningText = (title: RegExp) => screen.findByText(title);

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
  api.currentShift = openShift('Caja 1');
  api.products = [product('Arroz', { salePrice: 2500, currentStock: 10 }), product('Sal', { salePrice: 1000, currentStock: 0 })];
  api.sellers = [seller('Laura')];
  api.paymentMethods = [paymentMethod('Efectivo', 'CASH'), paymentMethod('Crédito', 'CREDIT')];
  api.customers = [customer('Luis', 'Herrera'), customer('Marta', 'Gómez'), customer('Ana', 'Pérez')];
  api.creditWarnings.set(LUIS, { overdue: 120000, lost: 80000, store: null });
  api.creditWarnings.set(MARTA, { overdue: 80000, lost: 0, store: { id: 's1', name: 'Tienda Centro' } });
});

describe('aviso al fiar', () => {
  it('al escoger el cliente en una venta a crédito avisa lo vencido y lo perdido, y deja vender', async () => {
    await openSell();
    await add('arr', 'Arroz');
    await fireEvent.press(await screen.findByRole('radio', { name: 'Laura' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'A crédito' }));
    await pick('luis', 'Luis Herrera');

    expect(await warningText(/^Debe \$\s?120\.000 vencidos y tiene \$\s?80\.000 perdidos\.$/)).toBeTruthy();
    expect(screen.getByText('Puedes seguir con la venta.')).toBeTruthy();
    expect(api.creditWarningRequests).toEqual([LUIS]);

    await fireEvent.changeText(screen.getByLabelText('Vencimiento'), '27/01/2027');
    await press('Dejar a crédito');
    expect(await screen.findByText('Venta A-000001')).toBeTruthy();
    expect(api.saleRequests).toHaveLength(1);
  });

  it('«Ver cuenta» abre la cuenta del cliente', async () => {
    await openSell();
    await fireEvent.press(screen.getByRole('radio', { name: 'A crédito' }));
    await pick('luis', 'Luis Herrera');
    await warningText(/vencidos/);

    await press('Ver cuenta');

    expect(screen).toHavePathname(`/accounts-receivable/${LUIS}`);
  });

  it('en una venta pagada no pregunta nada, y al pasar a crédito sí', async () => {
    await openSell();
    await pick('luis', 'Luis Herrera');

    expect(api.creditWarningRequests).toEqual([]);
    expect(screen.queryByText(/vencidos/)).toBeNull();

    await fireEvent.press(screen.getByRole('radio', { name: 'A crédito' }));
    await warningText(/vencidos/);
    expect(api.creditWarningRequests).toEqual([LUIS]);

    await fireEvent.press(screen.getByRole('radio', { name: 'Pagada' }));
    expect(screen.queryByText(/vencidos/)).toBeNull();
  });

  it('un cliente al día no muestra aviso', async () => {
    await openSell();
    await fireEvent.press(screen.getByRole('radio', { name: 'A crédito' }));
    await pick('ana', 'Ana Pérez');

    await waitFor(() => expect(api.creditWarningRequests).toEqual(['c-Ana-Pérez']));
    expect(screen.queryByText(/Debe|Tiene/)).toBeNull();
    expect(screen.queryByText(/No se pudo revisar/)).toBeNull();
  });

  it('si la consulta falla lo dice y se puede vender igual', async () => {
    api.creditWarnings.set(LUIS, 500);
    await openSell();
    await add('arr', 'Arroz');
    await fireEvent.press(await screen.findByRole('radio', { name: 'Laura' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'A crédito' }));
    await pick('luis', 'Luis Herrera');

    expect(await screen.findByText('No se pudo revisar si debe algo. Puedes vender igual.')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Vencimiento'), '27/01/2027');
    await press('Dejar a crédito');
    expect(await screen.findByText('Venta A-000001')).toBeTruthy();
  });

  it('sin conexión tampoco bloquea', async () => {
    api.offlinePaths.add(`/api/v1/customers/${LUIS}/credit-warning`);
    await openSell();
    await fireEvent.press(screen.getByRole('radio', { name: 'A crédito' }));
    await pick('luis', 'Luis Herrera');

    expect(await screen.findByText('No se pudo revisar si debe algo. Puedes vender igual.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Dejar a crédito' })).toBeEnabled();
  });

  it('al quitar el cliente se va el aviso y al cambiar de cliente pregunta por el nuevo', async () => {
    await openSell();
    await fireEvent.press(screen.getByRole('radio', { name: 'A crédito' }));
    await pick('luis', 'Luis Herrera');
    await warningText(/vencidos/);

    await press('Quitar cliente');
    expect(screen.queryByText(/vencidos/)).toBeNull();

    await pick('marta', 'Marta Gómez');
    expect(await warningText(/^Debe \$\s?80\.000 vencidos en Tienda Centro\.$/)).toBeTruthy();
    expect(screen.queryByText(/perdidos/)).toBeNull();
    expect(api.creditWarningRequests).toEqual([LUIS, MARTA]);
  });

  it('el administrador oye su tienda, y enviar a aprobación avisa y no bloquea', async () => {
    api.role = 'ADMIN';
    await openSell();
    await add('sal', 'Sal');
    await fireEvent.press(await screen.findByRole('radio', { name: 'Laura' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'A crédito' }));
    await pick('marta', 'Marta Gómez');

    expect(await warningText(/^Debe \$\s?80\.000 vencidos en Tienda Centro\.$/)).toBeTruthy();
    expect(screen.getByText('Puedes enviarla a aprobación igual.')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Vencimiento'), '27/01/2027');
    await press('Enviar para aprobación');
    expect(await screen.findByText('Venta enviada para aprobación')).toBeTruthy();
    expect(api.pendingRequests).toHaveLength(1);
  });
});
