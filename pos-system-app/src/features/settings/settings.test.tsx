import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { clearNotice } from '@/features/expenses/notice';
import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, PASSWORD, shop } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

async function openMore() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Más, tab/ }));
}

async function openStores() {
  await openMore();
  await fireEvent.press(await screen.findByRole('button', { name: /^Configuración,/ }));
  await fireEvent.press(await screen.findByRole('button', { name: /^Tiendas,/ }));
}

async function openStore(name: string) {
  await openStores();
  await fireEvent.press(await screen.findByRole('button', { name: new RegExp(`^${name}`) }));
  await screen.findByLabelText('Nombre');
}

async function openNew() {
  await openStores();
  await fireEvent.press(await screen.findByRole('button', { name: 'Nuevo' }));
  await screen.findByLabelText('Nombre');
}

const type = (label: string, value: string) => fireEvent.changeText(screen.getByLabelText(label), value);
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));
const toggle = (value: boolean) => fireEvent(screen.getByRole('switch', { name: 'Activo' }), 'valueChange', value);
const row = (name: string) => screen.queryByRole('button', { name: new RegExp(`^${name}`) });

beforeEach(async () => {
  api = fakeApi();
  api.stores = [
    shop('Tienda Centro', {
      address: 'Cra 50 #45-12',
      description: 'Local principal',
      city: 'Medellín',
      department: 'Antioquia',
      phone: '604 322 1180',
      saleNumberPrefix: 'C',
      lastSaleNumber: 12,
    }),
    shop('Tienda Norte', { address: 'Cl 98 #65-30', saleNumberPrefix: 'N', lastSaleNumber: 1 }),
    shop('Tienda Sur', { address: 'Cl 10 Sur #43-08', saleNumberPrefix: 'S', isActive: false }),
  ];
  serveWith(api);
  clearNotice();
  await signOut();
  queryClient.clear();
});

describe('Configuración en Más', () => {
  it('el propietario la abre y ve Tiendas con su cuenta', async () => {
    await openMore();
    await fireEvent.press(await screen.findByRole('button', { name: /^Configuración,/ }));

    expect(await screen.findByRole('button', { name: 'Tiendas, Locales, dirección y prefijo, 3' })).toBeTruthy();
  });

  it('el administrador no ve Tiendas en Configuración', async () => {
    api.role = 'ADMIN';
    await openMore();
    await fireEvent.press(await screen.findByRole('button', { name: /^Configuración,/ }));

    expect(await screen.findByRole('button', { name: /^Cajas,/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Tiendas/ })).toBeNull();
  });

  it.each(['/settings/stores', '/settings/stores/new', '/settings/stores/s-Tienda%20Centro'])(
    'el administrador que llega a %s vuelve a Inicio',
    async (initialUrl) => {
      api.role = 'ADMIN';
      await signIn(ME.user.email, PASSWORD);
      await renderRouter('./src/app', { initialUrl });

      await waitFor(() => expect(screen).toHavePathname('/'));
      expect(api.requests).not.toContain('POST /api/v1/stores');
    },
  );

  it('una sección que no existe vuelve a Configuración', async () => {
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app', { initialUrl: '/settings/nada' });

    await waitFor(() => expect(screen).toHavePathname('/settings'));
  });
});

describe('lista', () => {
  it('abre en las activas, con su línea y la nota de la caja principal', async () => {
    await openStores();

    expect(await screen.findByRole('button', { name: 'Tienda Centro, Cra 50 #45-12 · prefijo C · 12 ventas' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tienda Norte, Cl 98 #65-30 · prefijo N · 1 venta' })).toBeTruthy();
    expect(row('Tienda Sur')).toBeNull();
    expect(screen.getByText('Tus locales. Cada venta y cada caja pertenecen a una tienda.')).toBeTruthy();
    expect(screen.getByText('Toda tienda nueva nace con su «Caja principal».')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Activos' }).props.accessibilityState).toEqual({ selected: true });
  });

  it('filtra las inactivas y todas', async () => {
    await openStores();
    await screen.findByRole('button', { name: /^Tienda Centro/ });

    await press('Inactivos');
    expect(screen.getByRole('button', { name: /^Tienda Sur, .*, Inactivo$/ })).toBeTruthy();
    expect(row('Tienda Centro')).toBeNull();

    await press('Todos');
    expect(row('Tienda Centro')).toBeTruthy();
    expect(row('Tienda Sur')).toBeTruthy();
  });

  it('busca por nombre dentro del filtro y dice cuando no hay resultados', async () => {
    await openStores();
    await screen.findByRole('button', { name: /^Tienda Centro/ });

    await type('Buscar por nombre', ' NOR ');
    expect(row('Tienda Norte')).toBeTruthy();
    expect(row('Tienda Centro')).toBeNull();

    await type('Buscar por nombre', 'sur');
    expect(screen.getByText('Sin registros')).toBeTruthy();
    expect(screen.getByText('Ningún resultado para «sur».')).toBeTruthy();
  });

  it('sin registros en el filtro lo dice', async () => {
    api.stores = [];

    await openStores();

    expect(await screen.findByText('Sin registros')).toBeTruthy();
  });

  it('trae también las que no caben en una página', async () => {
    api.stores = Array.from({ length: 130 }, (_, index) => shop(`Tienda ${index}`));

    await openStores();

    await screen.findByRole('button', { name: /^Tienda 0,/ });
    expect(screen.getByLabelText('Lista de tiendas').props.data).toHaveLength(130);
  });

  it('sin conexión ofrece reintentar', async () => {
    api.offlinePaths.add('/api/v1/stores');
    await openStores();

    expect(await screen.findByRole('alert', {}, { timeout: 5000 })).toBeTruthy();
    api.offlinePaths.clear();
    await press('Reintentar');

    expect(await screen.findByRole('button', { name: /^Tienda Centro/ })).toBeTruthy();
  });
});

describe('nueva tienda', () => {
  it('marca los campos con los mensajes de la web y no envía nada', async () => {
    await openNew();

    await press('Crear tienda');
    expect(screen.getByText('Revisa los campos marcados.')).toBeTruthy();
    expect(screen.getByText('El nombre es requerido')).toBeTruthy();
    expect(screen.getByText('La dirección es requerida')).toBeTruthy();

    await type('Nombre', 'TL');
    expect(screen.getByText('Debe ingresar mínimo 3 caracteres')).toBeTruthy();
    expect(api.storeRequests).toEqual([]);
  });

  it('la crea activa, vuelve a la lista y avisa', async () => {
    await openNew();

    await type('Nombre', '  Tienda Laureles ');
    await type('Dirección', 'Cq 4 #70-10');
    await type('Ciudad', 'Medellín');
    await press('Crear tienda');

    expect(await screen.findByRole('button', { name: /^Tienda Laureles/ })).toBeTruthy();
    expect(screen.getByText('Tienda creada exitosamente')).toBeTruthy();
    expect(api.storeRequests).toEqual([
      {
        method: 'POST',
        id: null,
        body: {
          name: 'Tienda Laureles',
          description: '',
          address: 'Cq 4 #70-10',
          city: 'Medellín',
          department: '',
          phone: '',
          isActive: true,
        },
      },
    ]);
  });

  it('un nombre repetido se dice bajo el campo y se puede corregir', async () => {
    await openNew();

    await type('Nombre', 'Tienda Norte');
    await type('Dirección', 'Calle 1');
    await press('Crear tienda');

    expect(await screen.findByText('Ya existe una tienda con ese nombre en la organización')).toBeTruthy();
    await type('Nombre', 'Tienda Norte 2');
    expect(screen.queryByText('Ya existe una tienda con ese nombre en la organización')).toBeNull();
  });

  it('un fallo de red se dice arriba y conserva lo escrito', async () => {
    await openNew();
    await type('Nombre', 'Tienda Laureles');
    await type('Dirección', 'Calle 1');

    api.offlinePaths.add('/api/v1/stores');
    await press('Crear tienda');

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByLabelText('Nombre').props.value).toBe('Tienda Laureles');
  });
});

describe('editar tienda', () => {
  it('abre con sus datos y guarda lo que cambia', async () => {
    await openStore('Tienda Centro');

    expect(screen.getByLabelText('Descripción').props.value).toBe('Local principal');
    expect(screen.getByLabelText('Teléfono').props.value).toBe('604 322 1180');
    await type('Teléfono', '');
    await press('Guardar cambios');

    expect(await screen.findByText('Tienda actualizada exitosamente')).toBeTruthy();
    expect(api.storeRequests).toEqual([
      {
        method: 'PATCH',
        id: 's-Tienda Centro',
        body: {
          name: 'Tienda Centro',
          description: 'Local principal',
          address: 'Cra 50 #45-12',
          city: 'Medellín',
          department: 'Antioquia',
          phone: '',
          isActive: true,
        },
      },
    ]);
  });

  it('la desactiva y la reactiva', async () => {
    await openStore('Tienda Norte');
    await toggle(false);
    await press('Guardar cambios');

    await waitFor(() => expect(row('Tienda Norte')).toBeNull());
    await press('Inactivos');
    await press(/^Tienda Norte/);
    await toggle(true);
    await press('Guardar cambios');

    await waitFor(() => expect(row('Tienda Norte')).toBeNull());
    await press('Activos');
    expect(row('Tienda Norte')).toBeTruthy();
    expect(api.storeRequests.map(({ body }) => (body as { isActive: boolean }).isActive)).toEqual([false, true]);
  });

  it('al cambiar una tienda, Equipo vuelve a leer sus tiendas y usuarios', async () => {
    const team = [
      ['members', 'stores'],
      ['members', 'list', 'active'],
    ];
    await openStore('Tienda Norte');
    team.forEach((queryKey) => queryClient.setQueryData(queryKey, []));

    await type('Nombre', 'Tienda Norte 2');
    await press('Guardar cambios');

    await screen.findByText('Tienda actualizada exitosamente');
    expect(team.map((queryKey) => queryClient.getQueryState(queryKey)?.isInvalidated)).toEqual([true, true]);
  });

  it('una que ya no existe lo dice', async () => {
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app', { initialUrl: '/settings/stores/s-otra' });

    expect(await screen.findByText('Tienda no encontrada')).toBeTruthy();
  });

  it('un refresco que falla deja el formulario con lo escrito', async () => {
    await openStore('Tienda Centro');
    await type('Nombre', 'Tienda Centro 2');

    api.offlinePaths.add('/api/v1/stores');
    void queryClient.refetchQueries({ queryKey: ['stores'] });
    await waitFor(() => expect(queryClient.getQueryState(['stores', 'settings'])?.status).toBe('error'), {
      timeout: 5000,
    });

    expect(screen.getByLabelText('Nombre').props.value).toBe('Tienda Centro 2');
  });
});

describe('eliminar tienda', () => {
  it('solo tras confirmar', async () => {
    await openStore('Tienda Norte');

    await press('Eliminar tienda');
    expect(screen.getByText(/¿Estás seguro de eliminar «Tienda Norte»\?/)).toBeTruthy();
    expect(api.storeRequests).toEqual([]);
    await press('Sí, eliminar');

    expect(await screen.findByText('Tienda eliminada exitosamente')).toBeTruthy();
    await waitFor(() => expect(row('Tienda Norte')).toBeNull());
    expect(api.storeRequests).toEqual([{ method: 'DELETE', id: 's-Tienda Norte', body: null }]);
  });

  it('con ventas muestra el aviso de la web y ofrece desactivarla', async () => {
    api.storesWithSales.set('s-Tienda Centro', 12);
    await openStore('Tienda Centro');
    await press('Eliminar tienda');
    await press('Sí, eliminar');

    expect(await screen.findByText('No se puede eliminar la tienda. Tiene 12 venta(s) asociada(s)')).toBeTruthy();
    expect(screen.getByText('No se puede eliminar')).toBeTruthy();
    await press('Desactivar en su lugar');

    expect(await screen.findByText('Tienda actualizada exitosamente')).toBeTruthy();
    await waitFor(() => expect(row('Tienda Centro')).toBeNull());
    expect(api.storeRequests.at(-1)).toEqual({ method: 'PATCH', id: 's-Tienda Centro', body: { isActive: false } });
  });

  it('con «Entendido» no cambia nada, y una inactiva no ofrece desactivar', async () => {
    api.storesWithSales.set('s-Tienda Sur', 3);
    await openStores();
    await press('Inactivos');
    await fireEvent.press(await screen.findByRole('button', { name: /^Tienda Sur/ }));
    await press(/^Eliminar tienda/);
    await press('Sí, eliminar');

    await screen.findByText('No se puede eliminar');
    expect(screen.queryByRole('button', { name: 'Desactivar en su lugar' })).toBeNull();
    await press('Entendido');

    expect(screen.queryByText('No se puede eliminar')).toBeNull();
    expect(api.storeRequests).toHaveLength(1);
  });

  it('si falla por la red lo dice en la confirmación', async () => {
    await openStore('Tienda Norte');
    await press('Eliminar tienda');

    api.offlinePaths.add('/api/v1/stores/s-Tienda%20Norte');
    await press('Sí, eliminar');

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sí, eliminar' })).toBeTruthy();
  });
});
