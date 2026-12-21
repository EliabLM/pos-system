import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { clearNotice } from '@/features/expenses/notice';
import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, PASSWORD, seller } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const ONLY_A_NAME = 'El vendedor es solo un nombre: no tiene cuenta ni entra a POS.';

async function openTeam() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Más, tab/ }));
  await fireEvent.press(await screen.findByRole('button', { name: /^Equipo,/ }));
  await fireEvent.press(await screen.findByRole('tab', { name: 'Vendedores' }));
}

async function openSeller(name: string) {
  await openTeam();
  await fireEvent.press(await screen.findByRole('button', { name: new RegExp(`^${name}`) }));
  await screen.findByLabelText('Nombre');
}

async function openNew() {
  await openTeam();
  await fireEvent.press(await screen.findByRole('button', { name: 'Nuevo vendedor' }));
  await screen.findByLabelText('Nombre');
}

const type = (value: string) => fireEvent.changeText(screen.getByLabelText('Nombre'), value);
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

beforeEach(async () => {
  api = fakeApi();
  api.sellers = [
    seller('Don Fabio'),
    seller('Lucía Vargas', { hasAccount: true }),
    seller('Yolanda Pérez', { isActive: false }),
  ];
  serveWith(api);
  clearNotice();
  await signOut();
  queryClient.clear();
});

describe('lista de vendedores', () => {
  it('muestra a todos, con las marcas de cuenta e inactivo y la nota', async () => {
    await openTeam();

    const lucia = await screen.findByRole('button', { name: 'Lucía Vargas, Cuenta' });
    expect(within(lucia).getByText('LV')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Don Fabio' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Yolanda Pérez, Inactivo' })).toBeTruthy();
    expect(screen.getByText(/Personas a las que se atribuyen las ventas/)).toBeTruthy();
    expect(screen.getByText(/Un vendedor inactivo o eliminado deja de aparecer/)).toBeTruthy();
  });

  it('sin vendedores invita a crear el primero', async () => {
    api.sellers = [];

    await openTeam();

    expect(await screen.findByText(/Todavía no hay vendedores/)).toBeTruthy();
  });

  it('trae también los que no caben en una página', async () => {
    api.sellers = Array.from({ length: 130 }, (_, index) => seller(`Vendedor ${index}`));

    await openTeam();

    await screen.findByRole('button', { name: 'Vendedor 0' });
    expect(screen.getByLabelText('Lista de vendedores').props.data).toHaveLength(130);
  });

  it('sin conexión ofrece reintentar', async () => {
    api.offlinePaths.add('/api/v1/sellers');
    await openTeam();

    expect(await screen.findByRole('alert', {}, { timeout: 5000 })).toBeTruthy();
    api.offlinePaths.clear();
    await press('Reintentar');

    expect(await screen.findByRole('button', { name: 'Don Fabio' })).toBeTruthy();
  });

  it('el administrador no ve Equipo en Más', async () => {
    api.role = 'ADMIN';
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app');
    await fireEvent.press(await screen.findByRole('button', { name: /^Más, tab/ }));

    expect(await screen.findByRole('button', { name: 'Cerrar sesión' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Equipo/ })).toBeNull();
  });
});

describe('nuevo vendedor', () => {
  it('lo crea, vuelve a la lista y avisa', async () => {
    await openNew();
    expect(screen.getByText(ONLY_A_NAME)).toBeTruthy();

    await type('  Mateo Quintero  ');
    await press('Crear vendedor');

    expect(await screen.findByRole('button', { name: 'Mateo Quintero' })).toBeTruthy();
    expect(screen.getByText('Vendedor creado exitosamente')).toBeTruthy();
    expect(api.sellerRequests).toEqual([{ method: 'POST', id: null, body: { name: 'Mateo Quintero' } }]);
  });

  it('sin nombre no envía nada', async () => {
    await openNew();

    await press('Crear vendedor');

    expect(screen.getByText('El nombre es requerido')).toBeTruthy();
    expect(api.sellerRequests).toEqual([]);
  });

  it('un nombre repetido se dice bajo el campo y se puede corregir', async () => {
    await openNew();

    await type('Don Fabio');
    await press('Crear vendedor');

    expect(await screen.findByText('Ya existe un vendedor con ese nombre')).toBeTruthy();
    await type('Don Fabio Ruiz');
    expect(screen.queryByText('Ya existe un vendedor con ese nombre')).toBeNull();
  });
});

describe('editar vendedor', () => {
  it('cambia el nombre', async () => {
    await openSeller('Don Fabio');

    await type('Fabio Ruiz');
    await press('Guardar cambios');

    expect(await screen.findByRole('button', { name: 'Fabio Ruiz' })).toBeTruthy();
    expect(screen.getByText('Vendedor actualizado exitosamente')).toBeTruthy();
    expect(api.sellerRequests).toEqual([
      { method: 'PATCH', id: 'se-Don Fabio', body: { name: 'Fabio Ruiz', isActive: true } },
    ]);
  });

  it('lo desactiva', async () => {
    await openSeller('Don Fabio');

    await fireEvent(screen.getByRole('switch', { name: 'Activo' }), 'valueChange', false);
    await press('Guardar cambios');

    expect(await screen.findByRole('button', { name: 'Don Fabio, Inactivo' })).toBeTruthy();
    expect(screen.getByText('Vendedor desactivado exitosamente')).toBeTruthy();
  });

  it('lo elimina solo tras confirmar', async () => {
    await openSeller('Don Fabio');

    await press('Eliminar vendedor');
    expect(screen.getByText(/¿Estás seguro de eliminar a Don Fabio\?/)).toBeTruthy();
    expect(api.sellerRequests).toEqual([]);
    await press('Sí, eliminar');

    expect(await screen.findByText('Vendedor eliminado exitosamente')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Don Fabio' })).toBeNull());
    expect(api.sellerRequests).toEqual([{ method: 'DELETE', id: 'se-Don Fabio', body: null }]);
  });

  it('si el borrado falla lo dice en la confirmación y no sale', async () => {
    await openSeller('Don Fabio');
    await press('Eliminar vendedor');

    api.offlinePaths.add('/api/v1/sellers/se-Don%20Fabio');
    await press('Sí, eliminar');

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sí, eliminar' })).toBeTruthy();
  });

  it('el de una cuenta es de solo lectura', async () => {
    await openSeller('Lucía Vargas');

    expect(screen.getByText(/vinculado a la cuenta de Lucía Vargas/)).toBeTruthy();
    expect(screen.getByLabelText('Nombre').props.editable).toBe(false);
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Eliminar vendedor' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Guardar cambios' })).toBeNull();
    expect(screen.queryByText(ONLY_A_NAME)).toBeNull();
  });

  it('crear y editar uno sin cuenta dicen que es solo un nombre', async () => {
    await openSeller('Don Fabio');
    expect(screen.getByText(ONLY_A_NAME)).toBeTruthy();
  });
});
