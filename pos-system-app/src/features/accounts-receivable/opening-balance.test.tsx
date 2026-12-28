import { beforeEach, describe, expect, it } from '@jest/globals';
import type { CustomerOpeningBalance } from '@pos/dto-types';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';
import { watchLeaveWarning } from '../../../test/leaving';
import { serveWith } from '../../../test/screens';
import { customer, fakeApi, ME, PASSWORD, shop } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const type = async (label: string, text: string) => fireEvent.changeText(await screen.findByLabelText(label), text);

const centro = { id: 's-Centro', name: 'Tienda Centro' };

const carmen = (fields: Partial<CustomerOpeningBalance> = {}): CustomerOpeningBalance => ({
  id: 'ob-9',
  customer: { id: 'c-Carmen-Ruiz', firstName: 'Carmen', lastName: 'Ruiz', document: '22614507', documentType: 'CC', phone: null, isActive: true },
  store: centro,
  amount: 150_000,
  paid: 0,
  balance: 150_000,
  dueDate: '2027-01-15',
  state: 'LATER',
  notes: 'Fiado de la libreta',
  createdAt: '2026-12-20T15:00:00.000Z',
  createdBy: { id: 'u1', name: 'Luisa' },
  payments: [],
  canChange: true,
  ...fields,
});

const payment = {
  id: 'ab-1',
  paymentDate: '2026-12-22T15:00:00.000Z',
  amount: 50_000,
  paymentMethod: { id: 'pm-1', name: 'Efectivo', type: 'CASH' as const },
  reference: null,
  notes: null,
  lockReason: null,
};

async function open(url: string) {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: url });
}

async function chooseStore(name: string) {
  await press(/^Tienda:/);
  fireEvent.press(await screen.findByRole('radio', { name }));
}

beforeEach(async () => {
  api = fakeApi();
  api.stores = [shop('Tienda Centro'), shop('Tienda Norte')].map((store) => ({ ...store, id: `s-${store.name.replace('Tienda ', '')}` }));
  api.customers = [customer('Carmen', 'Ruiz', { id: 'c-Carmen-Ruiz', document: '22614507', documentType: 'CC' })];
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('Anotar un saldo inicial', () => {
  it('el propietario lo anota con cliente, tienda, monto, vencimiento y nota', async () => {
    await open('/accounts-receivable/opening/new');
    await type('Cliente', 'Carm');
    await press('Elegir Carmen Ruiz');
    await chooseStore('Tienda Centro');
    await type('Monto', '150000');
    await type('Vence', '15/01/2027');
    await type('Nota (opcional)', ' Fiado de la libreta ');
    await press('Guardar');

    await waitFor(() => expect(api.openingBalanceRequests).toHaveLength(1));
    const [sent] = api.openingBalanceRequests;
    expect(sent?.method).toBe('POST');
    expect(sent?.key).toBeTruthy();
    expect(sent?.body).toEqual({ customerId: 'c-Carmen-Ruiz', storeId: 's-Centro', amount: 150_000, dueDate: '2027-01-15', notes: 'Fiado de la libreta' });
    expect(await screen.findByText(/^Saldo inicial anotado: \$\s?150\.000, vence el 15 ene\.$/)).toBeTruthy();
  });

  it('sin llenar nada dice qué falta y no manda nada', async () => {
    await open('/accounts-receivable/opening/new');
    await press('Guardar');

    expect(await screen.findByText('Escoge un cliente o créalo aquí mismo.')).toBeTruthy();
    expect(screen.getByText('Escoge la tienda donde le fió.')).toBeTruthy();
    expect(screen.getByText('Escribe un monto mayor que 0.')).toBeTruthy();
    expect(screen.getByText('Escribe cuándo vence.')).toBeTruthy();
    expect(api.openingBalanceRequests).toHaveLength(0);
  });

  it('un vencimiento que ya pasó lo avisa y sale vencido', async () => {
    await open('/accounts-receivable/opening/new');
    await type('Vence', '10/12/2026');

    expect(await screen.findByText('Ya pasó: saldrá vencido desde el 10 dic.')).toBeTruthy();
  });

  it('crea el cliente en el mismo paso y lo manda junto con el saldo', async () => {
    await open('/accounts-receivable/opening/new');
    await type('Cliente', 'Pedro Vargas');
    expect(await screen.findByText('Ningún cliente se llama así.')).toBeTruthy();
    await press('Crear cliente «Pedro Vargas»');
    await type('Documento (opcional)', 'CC 1.143.880.214');
    await type('Celular (opcional)', '312 774 0951');
    await chooseStore('Tienda Norte');
    await type('Monto', '90000');
    await type('Vence', '30/12/2026');
    await press('Crear cliente y guardar');

    await waitFor(() => expect(api.openingBalanceRequests).toHaveLength(1));
    expect(api.openingBalanceRequests[0]?.body).toEqual({
      customer: { firstName: 'Pedro', lastName: 'Vargas', documentType: 'CC', document: '1143880214', phone: '312 774 0951' },
      storeId: 's-Norte',
      amount: 90_000,
      dueDate: '2026-12-30',
      notes: null,
    });
    expect(await screen.findByText(/^Saldo inicial anotado: \$\s?90\.000, vence el 30 dic\.$/)).toBeTruthy();
  });

  it('un cliente nuevo sin apellido no se crea', async () => {
    await open('/accounts-receivable/opening/new');
    await type('Cliente', 'Pedro');
    await press('Crear cliente «Pedro»');
    await chooseStore('Tienda Norte');
    await type('Monto', '90000');
    await type('Vence', '30/12/2026');
    await press('Crear cliente y guardar');

    expect(await screen.findByText('Escribe el nombre y el apellido.')).toBeTruthy();
    expect(api.openingBalanceRequests).toHaveLength(0);
  });

  it('sin respuesta no se sabe si se guardó: bloquea, reintenta con la misma clave y no lo duplica', async () => {
    await open('/accounts-receivable/opening/new');
    await type('Cliente', 'Carm');
    await press('Elegir Carmen Ruiz');
    await chooseStore('Tienda Centro');
    await type('Monto', '150000');
    await type('Vence', '15/01/2027');
    api.dropNextAnswer = true;
    await press('Guardar');

    expect(await screen.findByText(/No sabemos si quedó guardado/)).toBeTruthy();
    expect(screen.getByLabelText('Monto').props.editable).toBe(false);

    api.offline = false;
    await press('Reintentar');

    expect(await screen.findByText(/^Saldo inicial anotado:/)).toBeTruthy();
    const [first, second] = api.openingBalanceRequests;
    expect(second?.key).toBe(first?.key);
    expect(api.openingBalances.size).toBe(1);
  });

  it('si la API lo rechaza muestra el motivo y deja corregir', async () => {
    api.refuseNextWrite = { status: 422, detail: 'La tienda no existe' };
    await open('/accounts-receivable/opening/new');
    await type('Cliente', 'Carm');
    await press('Elegir Carmen Ruiz');
    await chooseStore('Tienda Centro');
    await type('Monto', '150000');
    await type('Vence', '15/01/2027');
    await press('Guardar');

    expect(await screen.findByText('La tienda no existe')).toBeTruthy();
    expect(screen.getByLabelText('Monto').props.editable).toBe(true);
    expect(api.openingBalances.size).toBe(0);
  });
});

describe('Un saldo inicial', () => {
  it('el propietario lo ve con su tienda, monto, vencimiento, falta, nota y quién lo anotó', async () => {
    api.openingBalances.set('ob-9', carmen());
    await open('/accounts-receivable/opening/ob-9');

    expect(await screen.findByText('Saldo inicial de Carmen Ruiz')).toBeTruthy();
    expect(screen.getByText('Tienda Centro')).toBeTruthy();
    expect(screen.getByText('15 ene 2027')).toBeTruthy();
    expect(screen.getByText('Fiado de la libreta')).toBeTruthy();
    expect(screen.getByText('20 dic · Luisa')).toBeTruthy();
    expect(screen.getByText('Todavía no hay abonos.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Editar' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Borrar saldo inicial' })).toBeTruthy();
  });

  it('dice cuánto se ha abonado aunque sea $ 0 y marca Vencida el saldo que ya venció', async () => {
    api.openingBalances.set('ob-9', carmen({ dueDate: '2026-12-10', state: 'OVERDUE' }));
    await open('/accounts-receivable/opening/ob-9');

    expect(await screen.findByLabelText(/^Abonado: \$\s?0$/)).toBeTruthy();
    expect(screen.getByText('Vencida')).toBeTruthy();
  });

  it('un saldo que no ha vencido no lleva la marca Vencida', async () => {
    api.openingBalances.set('ob-9', carmen());
    await open('/accounts-receivable/opening/ob-9');

    await screen.findByText('Saldo inicial de Carmen Ruiz');
    expect(screen.queryByText('Vencida')).toBeNull();
  });

  it('con abonos no se edita ni se borra y lo dice', async () => {
    api.openingBalances.set('ob-9', carmen({ paid: 50_000, balance: 100_000, payments: [payment], canChange: false }));
    await open('/accounts-receivable/opening/ob-9');

    expect(await screen.findByText('Saldo inicial de Carmen Ruiz')).toBeTruthy();
    expect(screen.getByText("22 dic · Efectivo")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Borrar saldo inicial' })).toBeNull();
    expect(screen.getByText('Ya tiene abonos: no se puede editar ni borrar.')).toBeTruthy();
  });

  it('el administrador lo ve sin editar ni borrar', async () => {
    api.role = 'ADMIN';
    api.openingBalances.set('ob-9', carmen());
    await open('/accounts-receivable/opening/ob-9');

    expect(await screen.findByText('Saldo inicial de Carmen Ruiz')).toBeTruthy();
    expect(screen.getByText('Solo el propietario anota, edita o borra saldos iniciales.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Borrar saldo inicial' })).toBeNull();
  });

  it('editarlo manda solo lo que cambió', async () => {
    api.openingBalances.set('ob-9', carmen());
    await open('/accounts-receivable/opening/ob-9');
    await press('Editar');
    await type('Monto', '120000');
    await press('Guardar cambios');

    await waitFor(() => expect(api.openingBalanceRequests.some((request) => request.method === 'PATCH')).toBe(true));
    expect(api.openingBalanceRequests.find((request) => request.method === 'PATCH')?.body).toEqual({ amount: 120_000 });
    expect(await screen.findByText(/^Saldo inicial actualizado\./)).toBeTruthy();
    expect(api.openingBalances.get('ob-9')?.amount).toBe(120_000);
  });

  it('borrarlo pide confirmar y lo quita', async () => {
    api.openingBalances.set('ob-9', carmen());
    await open('/accounts-receivable/opening/ob-9');
    await press('Borrar saldo inicial');

    expect(await screen.findByText('¿Borrar el saldo inicial de Carmen Ruiz?')).toBeTruthy();
    expect(screen.getByText(/^Deja de contar en Cuentas por cobrar: ya no debe estos \$\s?150\.000\. Queda en la Bitácora\.$/)).toBeTruthy();
    expect(api.openingBalanceRequests.some((request) => request.method === 'DELETE')).toBe(false);
    await press('Borrar');

    await waitFor(() => expect(api.openingBalances.has('ob-9')).toBe(false));
  });

  it('«No» deja el saldo como estaba', async () => {
    api.openingBalances.set('ob-9', carmen());
    await open('/accounts-receivable/opening/ob-9');
    await press('Borrar saldo inicial');
    await press('No');

    expect(api.openingBalances.has('ob-9')).toBe(true);
  });
});

describe('Cuando algo falla al editar o borrar', () => {
  const owned = () => {
    api.openingBalances.set('ob-9', carmen());
  };

  it('editar compara con lo que abrió: una nota no devuelve un monto que otro cambió', async () => {
    owned();
    await open('/accounts-receivable/opening/ob-9/edit');
    await screen.findByDisplayValue('150.000');
    api.openingBalances.set('ob-9', carmen({ amount: 120_000, balance: 120_000 }));
    await act(() => queryClient.invalidateQueries({ queryKey: ['accounts-receivable'] }));
    await type('Nota (opcional)', 'Fiado de diciembre');
    await press('Guardar cambios');

    await waitFor(() => expect(api.openingBalanceRequests.some((request) => request.method === 'PATCH')).toBe(true));
    expect(api.openingBalanceRequests.find((request) => request.method === 'PATCH')?.body).toEqual({ notes: 'Fiado de diciembre' });
  });

  it('editar un saldo que ya tiene abonos muestra el 409 y deja corregir', async () => {
    owned();
    await open('/accounts-receivable/opening/ob-9/edit');
    await screen.findByDisplayValue('150.000');
    api.openingBalances.set('ob-9', carmen({ canChange: false }));
    await type('Monto', '120000');
    await press('Guardar cambios');

    expect(await screen.findByText('Ya tiene abonos: no se puede cambiar ni borrar.')).toBeTruthy();
    expect(screen.getByLabelText('Monto').props.editable).toBe(true);
  });

  it('salir del formulario con el cambio en vuelo avisa; al guardar, cierra sin avisar', async () => {
    const warning = watchLeaveWarning();
    owned();
    await open('/accounts-receivable/opening/ob-9');
    await press('Editar');
    await screen.findByDisplayValue('150.000');
    await type('Monto', '120000');
    api.delayMs = 400;
    await press('Guardar cambios');

    await act(async () => router.back());
    expect(warning.times()).toBe(1);
    await warning.choose('Quedarme');
    expect(screen.getByLabelText('Monto')).toBeTruthy();

    await waitFor(() => expect(api.openingBalances.get('ob-9')?.amount).toBe(120_000));
    await waitFor(() => expect(screen.queryByLabelText('Monto')).toBeNull());
    expect(screen.getByRole('header', { name: 'Saldo inicial de Carmen Ruiz' })).toBeTruthy();
    expect(warning.times()).toBe(1);
    api.delayMs = 0;
  });

  it('sin cambio en vuelo, salir del formulario no avisa', async () => {
    const warning = watchLeaveWarning();
    owned();
    await open('/accounts-receivable/opening/ob-9');
    await press('Editar');
    await screen.findByDisplayValue('150.000');

    await act(async () => router.back());

    expect(warning.times()).toBe(0);
    expect(screen.queryByLabelText('Monto')).toBeNull();
  });

  it('editar sin red avisa y conserva lo escrito', async () => {
    owned();
    await open('/accounts-receivable/opening/ob-9/edit');
    await screen.findByDisplayValue('150.000');
    await type('Monto', '120000');
    api.offline = true;
    await press('Guardar cambios');

    expect(await screen.findByText(OFFLINE_MESSAGE)).toBeTruthy();
    expect(screen.getByLabelText('Monto').props.value).toBe('120000');
    api.offline = false;
    await press('Guardar cambios');
    await waitFor(() => expect(api.openingBalances.get('ob-9')?.amount).toBe(120_000));
  });

  it('borrar un saldo que ya tiene abonos muestra el 409 y lo deja', async () => {
    owned();
    await open('/accounts-receivable/opening/ob-9');
    await press('Borrar saldo inicial');
    api.openingBalances.set('ob-9', carmen({ canChange: false }));
    await press('Borrar');

    expect(await screen.findByText('Ya tiene abonos: no se puede cambiar ni borrar.')).toBeTruthy();
    expect(api.openingBalances.has('ob-9')).toBe(true);
  });

  it('borrar sin red avisa, y al reabrir la hoja el error ya no está', async () => {
    owned();
    await open('/accounts-receivable/opening/ob-9');
    await press('Borrar saldo inicial');
    api.offline = true;
    await press('Borrar');
    expect(await screen.findByText(OFFLINE_MESSAGE)).toBeTruthy();

    await press('No');
    await press('Borrar saldo inicial');
    expect(screen.queryByText(OFFLINE_MESSAGE)).toBeNull();
    api.offline = false;
    await press('Borrar');
    await waitFor(() => expect(api.openingBalances.has('ob-9')).toBe(false));
  });

  it('si el reintento de borrar da 404 ya estaba borrado: sale de la pantalla y lo avisa', async () => {
    owned();
    await open('/accounts-receivable/opening/ob-9');
    await press('Borrar saldo inicial');
    api.openingBalances.delete('ob-9');
    await press('Borrar');

    expect(await screen.findByText('Saldo inicial borrado.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Borrar saldo inicial' })).toBeNull();
  });
});

describe('Desde Cuentas por cobrar', () => {
  it('el propietario ve «Anotar saldo inicial» en la lista', async () => {
    await open('/accounts-receivable');
    expect(await screen.findByRole('button', { name: 'Anotar saldo inicial' })).toBeTruthy();
  });

  it('el administrador no ve «Anotar saldo inicial»', async () => {
    api.role = 'ADMIN';
    await open('/accounts-receivable');
    await screen.findByText(/Ningún cliente te debe|Nadie/);

    expect(screen.queryByRole('button', { name: 'Anotar saldo inicial' })).toBeNull();
  });
});
