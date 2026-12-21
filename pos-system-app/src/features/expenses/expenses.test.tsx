import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { dayKey } from '@/features/audit/format';
import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { expense, expenseCategory, fakeApi, ME, PASSWORD, paymentMethod } from '../../../test/stubs/fake-api';
import { watchLeaveWarning } from '../../../test/leaving';
import { periodRange } from './format';
import { clearNotice } from './notice';

let api: ReturnType<typeof fakeApi>;

const today = () => dayKey(new Date());
const asTyped = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));
const tap = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const radio = (name: string | RegExp) => fireEvent.press(screen.getByRole('radio', { name }));
const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);
const lastQuery = () => Object.fromEntries(api.expenseQueries.at(-1) ?? []);
const text = (value: string | RegExp) => screen.findByText(value);

async function openMore() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Más, tab/ }));
}

async function openExpenses() {
  await openMore();
  await tap(/^Gastos, /);
}

const arriendo = () =>
  expense('ex-1', {
    expenseDate: today(),
    amount: 1800000,
    category: { id: 'ec-Arriendo', name: 'Arriendo' },
    paymentMethod: { id: 'pm-Transferencia', name: 'Transferencia', type: 'TRANSFER' },
    store: { id: 'st1', name: 'Tienda Centro' },
    notes: 'Arriendo de diciembre',
  });
const transporte = () => expense('ex-2', { expenseDate: today(), amount: 35000.5 });

beforeEach(async () => {
  clearNotice();
  api = fakeApi();
  api.expenseCategories = [
    expenseCategory('Arriendo'),
    expenseCategory('Transporte'),
    expenseCategory('Fotocopias', { isActive: false }),
  ];
  api.paymentMethods = [
    paymentMethod('Efectivo', 'CASH'),
    paymentMethod('Transferencia', 'TRANSFER'),
    paymentMethod('Crédito', 'CREDIT'),
  ];
  api.stores = [{ id: 'st1', name: 'Tienda Centro', isActive: true }];
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('Gastos en la app: quién los ve', () => {
  it('el propietario los abre desde Más', async () => {
    await openExpenses();

    expect(await text('No has registrado gastos hoy.')).toBeTruthy();
  });

  it('el administrador no ve Gastos en Más', async () => {
    api.role = 'ADMIN';

    await openMore();

    expect(await screen.findByRole('button', { name: /^Mi perfil/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Gastos, / })).toBeNull();
  });

  it.each(['/expenses', '/expenses/new', '/expenses/ex-1', '/expenses/edit/ex-1'])(
    'el administrador que llega a %s no ve nada ni pide gastos',
    async (initialUrl) => {
      api.role = 'ADMIN';
      await signIn(ME.user.email, PASSWORD);

      await renderRouter('./src/app', { initialUrl });

      await waitFor(() => expect(screen.queryByRole('button', { name: /^Registrar gasto|^Guardar|^Borrar/ })).toBeNull());
      expect(api.requests.filter((request) => request.includes('/api/v1/expense'))).toEqual([]);
    },
  );
});

describe('lista de gastos', () => {
  it('abre en hoy, con el total de la API y cada gasto agrupado por día', async () => {
    api.expenses = [arriendo(), transporte(), expense('ex-3', { expenseDate: '2020-01-01', amount: 7 })];

    await openExpenses();

    expect(await text('Total de hoy')).toBeTruthy();
    expect(screen.getByText('$ 1.835.000,5')).toBeTruthy();
    expect(screen.getByText('2 gastos')).toBeTruthy();
    expect(screen.getByRole('header', { name: /^Hoy, / })).toBeTruthy();
    expect(screen.getByText('Transferencia · Tienda Centro')).toBeTruthy();
    expect(screen.getByText('Efectivo · Todo el negocio')).toBeTruthy();
    expect(screen.getByText('Arriendo de diciembre')).toBeTruthy();
    expect(lastQuery()).toMatchObject({ from: today(), to: today() });
  });

  it('filtra por período, categoría y tienda como la web, y se pueden quitar de a uno', async () => {
    api.expenses = [arriendo(), transporte()];
    await openExpenses();
    await tap(/^Filtrar/);

    await radio('Este mes');
    await press('Categoría: Todas las categorías');
    await radio('Fotocopias (desactivada)');
    await press('Tienda: Todas las tiendas');
    await radio('Todo el negocio (sin tienda)');
    await tap('Ver 0 gastos');

    expect(await text('No hay gastos con estos filtros.')).toBeTruthy();
    expect(screen.getByText('Total de lo filtrado')).toBeTruthy();
    expect(lastQuery()).toMatchObject({
      ...periodRange('month', today()),
      categoryId: 'ec-Fotocopias',
      storeId: 'none',
    });

    await press('Quitar filtro Fotocopias');
    await waitFor(() => expect(lastQuery()).not.toHaveProperty('categoryId'));
    await press('Quitar filtro Todo el negocio');
    await press('Quitar filtro Este mes');

    expect(await text('Total de hoy')).toBeTruthy();
  });

  it('un rango escrito a mano usa esas fechas y rechaza uno al revés o futuro', async () => {
    await openExpenses();
    await tap(/^Filtrar/);
    await radio('Rango');

    await type('Desde', '10/12/2026');
    await type('Hasta', '01/12/2026');
    expect(screen.getByText('No puede ser anterior a la fecha inicial')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Ver \d/ })).toBeNull();

    await type('Hasta', asTyped('2099-01-01'));
    expect(screen.getByText('No puede ser posterior a hoy')).toBeTruthy();

    await type('Desde', '01/12/2026');
    await type('Hasta', '10/12/2026');
    await tap(/^Ver /);

    await waitFor(() => expect(lastQuery()).toMatchObject({ from: '2026-12-01', to: '2026-12-10' }));
  });

  it('carga más gastos cuando hay otra página, sin cambiar el total', async () => {
    api.pageSize = 1;
    api.expenses = [arriendo(), transporte()];
    await openExpenses();
    expect(await text('2 gastos')).toBeTruthy();

    await tap('Cargar más');

    expect(await text('Efectivo · Todo el negocio')).toBeTruthy();
    expect(screen.getByText('2 gastos')).toBeTruthy();
  });

  it('sin red avisa y deja reintentar', async () => {
    api.offlinePaths.add('/api/v1/expenses');
    await openExpenses();

    expect(await screen.findByText(/^No se pudieron cargar los gastos\./, {}, { timeout: 5000 })).toBeTruthy();
    api.offlinePaths.clear();
    await press('Reintentar');

    expect(await text('No has registrado gastos hoy.')).toBeTruthy();
  });
});

async function fillExpense({ amount = '65.000', note = 'Cambio de chapa' } = {}) {
  await type('Monto', amount);
  await tap('Categoría: Escoge la categoría');
  await radio('Transporte');
  await tap('Medio de pago: Escoge el medio de pago');
  await radio('Efectivo');
  await tap('Tienda: Todo el negocio');
  await radio('Tienda Centro');
  await type('Nota (opcional)', note);
}

async function openNewExpense() {
  await openExpenses();
  await tap('Registrar gasto');
  await text('Lo que pagaste por operar tu negocio. No sale de la caja.');
}

const submitNew = () => fireEvent.press(screen.getAllByRole('button', { name: 'Registrar gasto' }).at(-1)!);

describe('registrar un gasto', () => {
  it('guarda lo escrito a la colombiana, avisa y lo muestra en la lista con el total nuevo', async () => {
    await openNewExpense();
    await fillExpense({ amount: '65.000,50' });

    await submitNew();

    expect(await text('Gasto registrado')).toBeTruthy();
    expect(await text('1 gasto')).toBeTruthy();
    expect(api.expenseRequests).toHaveLength(1);
    expect(api.expenseRequests[0]?.key).toBeTruthy();
    expect(api.expenseRequests[0]?.body).toEqual({
      expenseDate: today(),
      amount: 65000.5,
      categoryId: 'ec-Transporte',
      paymentMethodId: 'pm-Efectivo',
      storeId: 'st1',
      notes: 'Cambio de chapa',
    });
  });

  it('solo ofrece categorías activas y medios que no son a crédito', async () => {
    await openNewExpense();

    await tap('Categoría: Escoge la categoría');
    expect(screen.queryByRole('radio', { name: /Fotocopias/ })).toBeNull();
    await radio('Transporte');
    await tap('Medio de pago: Escoge el medio de pago');

    expect(screen.queryByRole('radio', { name: 'Crédito' })).toBeNull();
  });

  it('marca los campos que faltan o están mal y no envía nada', async () => {
    await openNewExpense();
    await type('Fecha', asTyped('2099-01-01'));
    await type('Monto', '0');

    await submitNew();

    expect(screen.getByText('Revisa los campos marcados.')).toBeTruthy();
    expect(screen.getByText('La fecha del gasto no puede ser futura')).toBeTruthy();
    expect(screen.getByText('Escribe un monto mayor a 0')).toBeTruthy();
    expect(screen.getByText('Escoge una categoría')).toBeTruthy();
    expect(screen.getAllByText('Escoge el medio de pago')).toHaveLength(2);
    expect(api.expenseRequests).toEqual([]);
  });

  it('si la API lo rechaza, muestra el motivo y conserva lo escrito', async () => {
    api.expenseRefusal = { status: 422, detail: 'La categoría de gasto no existe o está inactiva' };
    await openNewExpense();
    await fillExpense();

    await submitNew();

    expect(await text(/La categoría de gasto no existe o está inactiva/)).toBeTruthy();
    expect(screen.getByLabelText('Monto').props.value).toBe('65.000');
    expect(screen.getByLabelText('Nota (opcional)').props.value).toBe('Cambio de chapa');
  });

  it('si no se sabe si se guardó, conserva y bloquea lo escrito, avisa al salir y reintentar usa la misma clave', async () => {
    const leaving = watchLeaveWarning();
    api.dropNextAnswer = true;
    await openNewExpense();
    await fillExpense();

    await submitNew();

    expect(await text(/No se pudo registrar el gasto\..*Lo que escribiste sigue aquí/)).toBeTruthy();
    expect(screen.getByText(/No sabemos si se guardó/)).toBeTruthy();
    expect(screen.getByLabelText('Monto').props.value).toBe('65.000');
    expect(screen.getByLabelText('Monto').props.editable).toBe(false);
    expect(leaving.times()).toBe(0);

    api.offline = false;
    await press('Reintentar');

    expect(await text('Gasto registrado')).toBeTruthy();
    expect(api.expenses).toHaveLength(1);
    expect(api.expenseRequests[0]?.key).toBe(api.expenseRequests[1]?.key);
    expect(leaving.times()).toBe(0);
  });

  it('descartar lee los gastos y vuelve a la lista sin volver a avisar', async () => {
    const leaving = watchLeaveWarning();
    api.failNextWriteAnswer = 500;
    await openNewExpense();
    await fillExpense();
    await submitNew();

    await tap('Descartar');

    await waitFor(() => expect(screen.queryByLabelText('Monto')).toBeNull());
    expect(await text('1 gasto')).toBeTruthy();
    expect(leaving.times()).toBe(0);
  });
});

async function openDetail() {
  api.expenses = [arriendo()];
  await openExpenses();
  await tap(/^Arriendo, \$ 1\.800\.000/);
  await text('No sale de la caja');
}

describe('detalle, editar y borrar', () => {
  it('el detalle muestra cada dato del gasto', async () => {
    await openDetail();

    expect(screen.getByText('$ 1.800.000')).toBeTruthy();
    for (const value of ['Arriendo', 'Transferencia', 'Tienda Centro', 'Arriendo de diciembre']) {
      expect(screen.getAllByText(value).length).toBeGreaterThan(0);
    }
  });

  it('editar envía solo lo que cambió y el detalle queda como quedó', async () => {
    await openDetail();
    await press('Editar');
    await text('Corrige lo que anotaste mal. El cambio queda en la Bitácora.');
    expect(screen.getByLabelText('Monto').props.value).toBe('1.800.000');

    await type('Monto', '1.900.000');
    await press('Guardar cambios');

    expect(await text('Gasto actualizado')).toBeTruthy();
    expect(await text('$ 1.900.000')).toBeTruthy();
    expect(api.expenseChanges).toEqual([{ id: 'ex-1', body: { amount: 1900000 } }]);
  });

  it('un gasto con la categoría desactivada la conserva y lo dice', async () => {
    api.expenses = [expense('ex-9', { expenseDate: today(), category: { id: 'ec-Fotocopias', name: 'Fotocopias' } })];
    await openExpenses();
    await tap(/^Fotocopias, /);
    await tap('Editar');

    expect(await text('Esta categoría está desactivada. El gasto la conserva mientras no la cambies.')).toBeTruthy();
    await type('Nota (opcional)', 'Volantes');
    await press('Guardar cambios');

    await waitFor(() => expect(api.expenseChanges).toEqual([{ id: 'ex-9', body: { notes: 'Volantes' } }]));
  });

  it('si editar falla, avisa y conserva lo escrito', async () => {
    await openDetail();
    await press('Editar');
    api.offlinePaths.add('/api/v1/expenses/ex-1');
    await type('Monto', '1.900.000');

    await press('Guardar cambios');

    expect(await text(/No se pudo guardar el gasto\..*Lo que escribiste sigue aquí/)).toBeTruthy();
    expect(screen.getByLabelText('Monto').props.value).toBe('1.900.000');
  });

  it('borrar pide confirmación y, al confirmar, vuelve a la lista sin ese gasto', async () => {
    await openDetail();

    await press('Borrar gasto');
    expect(screen.getByText('¿Borrar este gasto?')).toBeTruthy();
    expect(api.expenses).toHaveLength(1);
    await press('Cancelar');
    expect(screen.queryByText('¿Borrar este gasto?')).toBeNull();

    await press('Borrar gasto');
    await press('Sí, borrar');

    expect(await text('Gasto borrado')).toBeTruthy();
    expect(await text('No has registrado gastos hoy.')).toBeTruthy();
    expect(api.expenses).toEqual([]);
  });

  it('también se borra desde Editar, y si falla lo dice sin cerrar', async () => {
    await openDetail();
    await press('Editar');
    api.expenseRefusal = { status: 409, detail: 'No se puede borrar' };
    await tap('Borrar gasto');
    await press('Sí, borrar');
    expect(await text(/No se puede borrar/)).toBeTruthy();

    api.expenseRefusal = null;
    await press('Sí, borrar');

    expect(await text('No has registrado gastos hoy.')).toBeTruthy();
  });
});
