import { beforeEach, describe, expect, it } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';

import { dayKey } from '@/features/audit/format';
import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { expense, expenseCategory, fakeApi, ME, PASSWORD, paymentMethod } from '../../../test/stubs/fake-api';
import { clearNotice } from './notice';

let api: ReturnType<typeof fakeApi>;

const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));
const tap = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const type = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);
const text = (value: string | RegExp) => screen.findByText(value);
const written = () => api.categoryRequests.map(({ method, id, body }) => ({ method, id, body }));

async function openCategories() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Más, tab/ }));
  await tap(/^Gastos, /);
  await tap('Categorías');
  await text('Arriendo');
}

const openActions = (name: string) => tap(`Acciones de ${name}`);

beforeEach(async () => {
  clearNotice();
  api = fakeApi();
  api.expenseCategories = [
    expenseCategory('Arriendo'),
    expenseCategory('Transporte'),
    expenseCategory('Fotocopias', { isActive: false }),
  ];
  api.paymentMethods = [paymentMethod('Efectivo', 'CASH')];
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('categorías de gasto en la app', () => {
  it('lista todas, marca las desactivadas y explica la regla', async () => {
    await openCategories();

    expect(screen.getByText('Transporte')).toBeTruthy();
    expect(screen.getByText('Fotocopias')).toBeTruthy();
    expect(screen.getByText('Desactivada')).toBeTruthy();
    expect(screen.getByText(/Solo se borra la que no tiene gastos\.$/)).toBeTruthy();
  });

  it('el administrador que llega a la ruta no ve nada ni pide categorías', async () => {
    api.role = 'ADMIN';
    await signIn(ME.user.email, PASSWORD);

    await renderRouter('./src/app', { initialUrl: '/expenses/categories' });

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Agregar' })).toBeNull());
    expect(api.requests.filter((request) => request.includes('/api/v1/expense'))).toEqual([]);
  });

  it('agrega una sin clave de idempotencia, limpia el campo y avisa', async () => {
    await openCategories();

    await type('Nueva categoría', 'Empaques');
    await press('Agregar');

    expect(await text('Categoría agregada')).toBeTruthy();
    expect(await text('Empaques')).toBeTruthy();
    expect(screen.getByLabelText('Nueva categoría').props.value).toBe('');
    expect(api.categoryRequests).toEqual([{ method: 'POST', id: null, body: { name: 'Empaques' }, key: null }]);
  });

  it('no envía un nombre vacío', async () => {
    await openCategories();

    await type('Nueva categoría', '   ');
    await press('Agregar');

    expect(api.categoryRequests).toEqual([]);
  });

  it('un nombre repetido muestra el mensaje de la web y conserva lo escrito', async () => {
    await openCategories();

    await type('Nueva categoría', 'arriendo');
    await press('Agregar');

    expect(await text('Ya existe una categoría de gasto con ese nombre')).toBeTruthy();
    expect(screen.getByLabelText('Nueva categoría').props.value).toBe('arriendo');
    await type('Nueva categoría', 'arriendos');
    expect(screen.queryByText('Ya existe una categoría de gasto con ese nombre')).toBeNull();
  });

  it('sin red avisa y conserva lo escrito', async () => {
    await openCategories();
    api.offlinePaths.add('/api/v1/expense-categories');

    await type('Nueva categoría', 'Empaques');
    await press('Agregar');

    expect(await text(/No se pudo conectar con el servidor/)).toBeTruthy();
    expect(screen.getByLabelText('Nueva categoría').props.value).toBe('Empaques');
  });

  it('renombra en la misma lista', async () => {
    await openCategories();
    await openActions('Transporte');
    await press('Renombrar');

    expect(screen.getByLabelText('Nuevo nombre de Transporte').props.value).toBe('Transporte');
    await type('Nuevo nombre de Transporte', 'Transporte y domicilios');
    await press('Guardar');

    expect(await text('Categoría renombrada')).toBeTruthy();
    expect(await text('Transporte y domicilios')).toBeTruthy();
    expect(written()).toEqual([{ method: 'PATCH', id: 'ec-Transporte', body: { name: 'Transporte y domicilios' } }]);
  });

  it('renombrar a un nombre repetido lo dice sin cerrar, y se puede cancelar', async () => {
    await openCategories();
    await openActions('Transporte');
    await press('Renombrar');
    await type('Nuevo nombre de Transporte', 'ARRIENDO');

    await press('Guardar');

    expect(await text('Ya existe una categoría de gasto con ese nombre')).toBeTruthy();
    expect(screen.getByLabelText('Nuevo nombre de Transporte').props.value).toBe('ARRIENDO');
    await press('Cancelar');
    expect(screen.queryByLabelText('Nuevo nombre de Transporte')).toBeNull();
    expect(screen.queryByText('Ya existe una categoría de gasto con ese nombre')).toBeNull();
  });

  it('desactiva y activa', async () => {
    await openCategories();

    await openActions('Transporte');
    await press('Desactivar');
    expect(await text('Categoría desactivada')).toBeTruthy();
    await waitFor(() => expect(screen.getAllByText('Desactivada')).toHaveLength(2));

    await openActions('Fotocopias');
    await press('Activar');
    expect(await text('Categoría activada')).toBeTruthy();
    await waitFor(() => expect(screen.getAllByText('Desactivada')).toHaveLength(1));

    expect(written()).toEqual([
      { method: 'PATCH', id: 'ec-Transporte', body: { isActive: false } },
      { method: 'PATCH', id: 'ec-Fotocopias', body: { isActive: true } },
    ]);
  });

  it('una desactivada ya no sale al registrar un gasto', async () => {
    await openCategories();
    await openActions('Transporte');
    await press('Desactivar');
    await text('Categoría desactivada');

    await act(async () => router.push('/expenses/new'));
    await tap('Categoría: Escoge la categoría');

    expect(await screen.findByRole('radio', { name: 'Arriendo' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Transporte' })).toBeNull();
  });

  it('borrar pide confirmación y quita la categoría sin gastos', async () => {
    await openCategories();
    await openActions('Transporte');
    await press('Borrar');

    expect(screen.getByText('¿Borrar Transporte? Solo se borra si no tiene gastos.')).toBeTruthy();
    expect(api.categoryRequests).toEqual([]);
    await press('Sí, borrar');

    expect(await text('Categoría borrada')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Transporte')).toBeNull());
  });

  it('con gastos no se borra: dice el motivo de la web y ofrece desactivarla', async () => {
    api.expenses = [expense('ex-1', { category: { id: 'ec-Transporte', name: 'Transporte' }, expenseDate: dayKey(new Date()) })];
    await openCategories();
    await openActions('Transporte');
    await press('Borrar');

    await press('Sí, borrar');

    expect(await text(/^La categoría Transporte tiene 1 gasto y no se puede borrar\./)).toBeTruthy();
    expect(screen.getByText('Transporte')).toBeTruthy();
    await press('Desactivar Transporte');
    expect(await text('Categoría desactivada')).toBeTruthy();
    expect(screen.queryByText(/no se puede borrar/)).toBeNull();
  });

  it('sin categorías lo dice', async () => {
    api.expenseCategories = [];
    await signIn(ME.user.email, PASSWORD);

    await renderRouter('./src/app', { initialUrl: '/expenses/categories' });

    expect(await text('Aún no tienes categorías de gasto.')).toBeTruthy();
  });

  it('si no cargan, lo dice y deja reintentar', async () => {
    api.offlinePaths.add('/api/v1/expense-categories');
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app', { initialUrl: '/expenses/categories' });

    expect(await screen.findByText(/^No se pudieron cargar las categorías\./, {}, { timeout: 5000 })).toBeTruthy();
    api.offlinePaths.clear();
    await press('Reintentar');

    expect(await text('Arriendo')).toBeTruthy();
  });
});
