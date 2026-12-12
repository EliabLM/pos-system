import { beforeEach, describe, expect, it } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { customer, customerDetail, fakeApi, ME, PASSWORD } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

async function openCustomers() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Clientes, tab/ }));
}

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('pestaña Clientes', () => {
  it('aparece entre Productos y Perfil y lista los clientes con su documento y teléfono', async () => {
    api.customers = [
      customer('Ana', 'Ruiz', { document: '1020304050', documentType: 'CC', phone: '3001234567' }),
      customer('Carlos', 'Gómez'),
    ];

    await openCustomers();

    expect(await screen.findByText('Ana Ruiz')).toBeTruthy();
    expect(screen.getByText('Carlos Gómez')).toBeTruthy();
    expect(screen.getByText('CC 1020304050')).toBeTruthy();
    expect(screen.getByText('3001234567')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Productos, tab/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Perfil, tab/ })).toBeTruthy();
  });

  it('carga más clientes al deslizar', async () => {
    api.pageSize = 3;
    api.customers = ['Ana', 'Beto', 'Carla', 'Diego', 'Elena'].map((name) => customer(name, 'Ruiz'));

    await openCustomers();
    expect(await screen.findByText('Carla Ruiz')).toBeTruthy();
    expect(screen.queryByText('Diego Ruiz')).toBeNull();

    await fireEvent(screen.getByLabelText('Lista de clientes'), 'endReached');

    expect(await screen.findByText('Elena Ruiz')).toBeTruthy();
    expect(screen.getByText('Ana Ruiz')).toBeTruthy();
    expect(api.customerQueries.map((query) => query.get('cursor'))).toEqual([null, '3']);
  });

  it('busca en la API por nombre, documento o teléfono', async () => {
    api.customers = [
      customer('Ana', 'Ruiz', { document: '1020304050' }),
      customer('Carlos', 'Gómez', { phone: '3109876543' }),
    ];

    await openCustomers();
    expect(await screen.findByText('Ana Ruiz')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Buscar clientes'), '3109876');

    await waitFor(() => expect(screen.queryByText('Ana Ruiz')).toBeNull());
    expect(screen.getByText('Carlos Gómez')).toBeTruthy();
    expect(api.customerQueries.at(-1)?.get('search')).toBe('3109876');
  });

  it('sin resultados lo dice, y sin clientes también', async () => {
    api.customers = [customer('Ana', 'Ruiz')];
    await openCustomers();
    await screen.findByText('Ana Ruiz');

    await fireEvent.changeText(screen.getByLabelText('Buscar clientes'), 'nadie');

    expect(await screen.findByText('Sin resultados para la búsqueda')).toBeTruthy();
  });

  it('sin clientes muestra que no hay', async () => {
    await openCustomers();

    expect(await screen.findByText('No hay clientes')).toBeTruthy();
  });

  it('deslizar hacia abajo trae los cambios', async () => {
    api.customers = [customer('Ana', 'Ruiz')];
    await openCustomers();
    await screen.findByText('Ana Ruiz');

    api.customers = [customer('Ana', 'Ruiz'), customer('Carlos', 'Gómez')];
    await fireEvent(screen.getByLabelText('Lista de clientes'), 'refresh');

    expect(await screen.findByText('Carlos Gómez')).toBeTruthy();
  });

  it('sin red muestra el mensaje y reintenta', async () => {
    api.customers = [customer('Ana', 'Ruiz')];
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app');
    await screen.findByText('Ningún producto está en su stock mínimo.');

    api.offline = true;
    await fireEvent.press(screen.getByRole('button', { name: /^Clientes, tab/ }));

    const offline = 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo';
    expect(await screen.findByText(offline, {}, { timeout: 5000 })).toBeTruthy();

    api.offline = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Ana Ruiz')).toBeTruthy();
  });

  it('un fallo al refrescar muestra el error y reintentar, sin quitar la lista', async () => {
    api.customers = [customer('Ana', 'Ruiz')];
    await openCustomers();
    await screen.findByText('Ana Ruiz');

    api.failCustomers = true;
    await fireEvent(screen.getByLabelText('Lista de clientes'), 'refresh');

    expect(await screen.findByText('Error interno')).toBeTruthy();
    expect(screen.getByText('Ana Ruiz')).toBeTruthy();

    api.failCustomers = false;
    api.customers = [customer('Ana', 'Ruiz'), customer('Carlos', 'Gómez')];
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Carlos Gómez')).toBeTruthy();
    expect(screen.queryByText('Error interno')).toBeNull();
  });

  it('un 401 vuelve al inicio de sesión', async () => {
    api.customers = [customer('Ana', 'Ruiz')];
    await openCustomers();
    await screen.findByText('Ana Ruiz');

    api.revokeAll();
    await fireEvent.changeText(screen.getByLabelText('Buscar clientes'), 'an');

    expect(await screen.findByText('Bienvenido')).toBeTruthy();
  });
});

describe('detalle del cliente', () => {
  async function openDetailOf(shown: ReturnType<typeof customerDetail>) {
    api.customers = [customer(shown.firstName, shown.lastName, { ...shown })];
    api.customerDetails.set(shown.id, shown);
    await openCustomers();
    await fireEvent.press(await screen.findByLabelText(`${shown.firstName} ${shown.lastName}`));
  }

  it('muestra la identificación y el contacto', async () => {
    await openDetailOf(
      customerDetail('Ana', 'Ruiz', {
        document: '1020304050',
        documentType: 'CC',
        phone: '3001234567',
        email: 'ana@correo.test',
        address: 'Calle 1 # 2-3',
        city: 'Cali',
        department: 'Valle',
      }),
    );

    expect(await screen.findByText('Calle 1 # 2-3')).toBeTruthy();
    expect(screen.getByText('CC')).toBeTruthy();
    expect(screen.getByText('1020304050')).toBeTruthy();
    expect(screen.getByText('3001234567')).toBeTruthy();
    expect(screen.getByText('ana@correo.test')).toBeTruthy();
    expect(screen.getByText('Cali')).toBeTruthy();
    expect(screen.getByText('Valle')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Ana Ruiz' })).toBeTruthy();
  });

  it('el pasaporte se muestra en español, como en la web', async () => {
    await openDetailOf(customerDetail('Ana', 'Ruiz', { document: 'AB123', documentType: 'Passport' }));

    expect(await screen.findByText('Pasaporte')).toBeTruthy();
  });

  it('los datos que faltan se muestran con un guion', async () => {
    await openDetailOf(customerDetail('Ana', 'Ruiz'));

    expect(await screen.findByText('Teléfono')).toBeTruthy();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(6);
  });

  it('si el cliente ya no existe lo dice', async () => {
    const gone = customerDetail('Ana', 'Ruiz');
    await openDetailOf(gone);
    api.customerDetails.delete(gone.id);
    queryClient.clear();

    expect(await screen.findByText('No existe ese cliente')).toBeTruthy();
  });

  it('un fallo al refrescar deja lo que se veía y pone el error encima con reintentar', async () => {
    const shown = customerDetail('Ana', 'Ruiz', { city: 'Cali' });
    await openDetailOf(shown);
    await screen.findByText('Cali');
    await screen.findByText('Saldo por cobrar');

    api.failCustomers = true;
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ['customer', shown.id] });
    });

    expect(await screen.findByText('Error interno')).toBeTruthy();
    expect(screen.getByText('Cali')).toBeTruthy();
    expect(screen.getByText('Saldo por cobrar')).toBeTruthy();

    api.failCustomers = false;
    api.customerDetails.set(shown.id, { ...shown, city: 'Palmira' });
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Palmira')).toBeTruthy();
    expect(screen.queryByText('Error interno')).toBeNull();
  });

  it('con error del servidor ofrece reintentar', async () => {
    const shown = customerDetail('Ana', 'Ruiz', { city: 'Cali' });
    api.customers = [customer('Ana', 'Ruiz', { id: shown.id })];
    api.customerDetails.set(shown.id, shown);
    await openCustomers();
    await screen.findByText('Ana Ruiz');
    api.failCustomers = true;
    await fireEvent.press(screen.getByLabelText('Ana Ruiz'));

    expect(await screen.findByText('Error interno')).toBeTruthy();

    api.failCustomers = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Cali')).toBeTruthy();
  });
});
