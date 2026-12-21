import { beforeEach, describe, expect, it } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { clearNotice } from '@/features/expenses/notice';
import { serveWith } from '../../../test/screens';
import { customer, customerDetail, fakeApi, ME, PASSWORD } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const marcela = customer('Marcela', 'Ortiz', {
  id: 'c-marcela',
  email: 'marcela@correo.test',
  phone: '314 852 0147',
  document: '1036452118',
  documentType: 'CC',
});

function hold(...people: ReturnType<typeof customer>[]) {
  api.customers = people;
  for (const person of people) api.customerDetails.set(person.id, { ...customerDetail(person.firstName, person.lastName), ...person });
}

async function openCustomers() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Clientes, tab/ }));
}

async function openDetail(name = 'Marcela Ortiz') {
  await openCustomers();
  await fireEvent.press(await screen.findByRole('button', { name }));
}

const type = (label: string, value: string) => fireEvent.changeText(screen.getByLabelText(label), value);

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  clearNotice();
  await signOut();
  queryClient.clear();
});

describe('alta de clientes', () => {
  async function openForm() {
    await openCustomers();
    await fireEvent.press(await screen.findByRole('button', { name: 'Nuevo cliente' }));
    await screen.findByLabelText('Nombre');
  }

  it('marca lo que falta o está mal, con los mensajes de la web, y no envía nada', async () => {
    await openForm();
    await type('Email', 'marcela@');

    await fireEvent.press(screen.getByRole('button', { name: 'Crear cliente' }));

    expect(await screen.findByText('Revisa los campos marcados.')).toBeTruthy();
    expect(screen.getByText('Nombre es requerido')).toBeTruthy();
    expect(screen.getByText('Apellido es requerido')).toBeTruthy();
    expect(screen.getByText('Email inválido')).toBeTruthy();
    expect(api.customerRequests).toEqual([]);
  });

  it('crea el cliente con los datos de la web y abre su detalle', async () => {
    await openForm();
    await type('Nombre', 'Jorge');
    await type('Apellido', 'Restrepo');
    await type('Teléfono', '300 418 2290');
    await fireEvent.press(screen.getByRole('button', { name: 'Tipo de documento: Selecciona un tipo' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Cédula de Ciudadanía' }));
    await type('Número de documento', '71254889');
    await type('Ciudad', 'Medellín');

    await fireEvent.press(screen.getByRole('button', { name: 'Crear cliente' }));

    expect(await screen.findByText('Cliente creado exitosamente')).toBeTruthy();
    expect(screen.getByText('Jorge Restrepo')).toBeTruthy();
    expect(api.customerRequests).toEqual([
      {
        method: 'POST',
        id: null,
        key: expect.any(String),
        body: {
          firstName: 'Jorge',
          lastName: 'Restrepo',
          email: null,
          phone: '300 418 2290',
          documentType: 'CC',
          document: '71254889',
          address: null,
          city: 'Medellín',
          department: null,
        },
      },
    ]);
  });

  it('un documento repetido se marca en su campo y deja corregirlo', async () => {
    hold(marcela);
    await openForm();
    await type('Nombre', 'Otro');
    await type('Apellido', 'Cliente');
    await type('Número de documento', '1036452118');

    await fireEvent.press(screen.getByRole('button', { name: 'Crear cliente' }));

    expect(await screen.findByText('Ya existe un cliente con ese documento')).toBeTruthy();
    expect(screen.getByText('Revisa los campos marcados.')).toBeTruthy();
    await type('Número de documento', '2');
    expect(screen.queryByText('Ya existe un cliente con ese documento')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Crear cliente' }));
    expect(await screen.findByText('Cliente creado exitosamente')).toBeTruthy();
  });

  it('sin respuesta, reintentar repite la misma clave y no lo duplica', async () => {
    api.dropNextCustomerAnswer = true;
    await openForm();
    await type('Nombre', 'Camila');
    await type('Apellido', 'Vélez');
    await fireEvent.press(screen.getByRole('button', { name: 'Crear cliente' }));
    expect(await screen.findByText(/No sabemos si se guardó/)).toBeTruthy();
    expect(screen.getByLabelText('Nombre').props.editable).toBe(false);

    api.offline = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Cliente creado exitosamente')).toBeTruthy();
    const [first, second] = api.customerRequests;
    expect(second?.key).toBe(first?.key);
    expect(api.customers).toHaveLength(1);
  });

  async function sendWithoutAnswer() {
    api.dropNextCustomerAnswer = true;
    await openForm();
    await type('Nombre', 'Camila');
    await type('Apellido', 'Vélez');
    await fireEvent.press(screen.getByRole('button', { name: 'Crear cliente' }));
    await screen.findByText(/No sabemos si se guardó/);
  }

  it('descartar sin red no desbloquea el formulario', async () => {
    await sendWithoutAnswer();

    await fireEvent.press(screen.getByRole('button', { name: 'Descartar' }));

    expect(await screen.findByText(/todavía no se puede descartar/, {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByLabelText('Nombre').props.editable).toBe(false);
    expect(screen.queryByRole('button', { name: 'Crear cliente' })).toBeNull();
  });

  it('descartar con red desbloquea y el siguiente envío lleva otra clave', async () => {
    await sendWithoutAnswer();
    api.offline = false;

    await fireEvent.press(screen.getByRole('button', { name: 'Descartar' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Crear cliente' }));

    await waitFor(() => expect(api.customerRequests).toHaveLength(2));
    const [first, second] = api.customerRequests;
    expect(second?.key).not.toBe(first?.key);
  });
});

describe('edición y estado de un cliente', () => {
  beforeEach(() => hold(marcela));

  it('edita desde el detalle con los datos cargados', async () => {
    await openDetail();
    await fireEvent.press(await screen.findByRole('button', { name: 'Editar' }));
    expect((await screen.findByLabelText('Nombre')).props.value).toBe('Marcela');
    expect(screen.getByRole('button', { name: 'Tipo de documento: Cédula de Ciudadanía' })).toBeTruthy();
    await type('Teléfono', '');
    await type('Ciudad', 'Cali');

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(await screen.findByText('Cliente actualizado exitosamente')).toBeTruthy();
    expect(await screen.findByText('Cali')).toBeTruthy();
    expect(api.customerRequests.at(-1)).toMatchObject({
      method: 'PATCH',
      id: 'c-marcela',
      body: { firstName: 'Marcela', phone: null, city: 'Cali', email: 'marcela@correo.test' },
    });
    expect(api.customerRequests.at(-1)?.body).not.toHaveProperty('isActive');
  });

  it('desactiva con confirmación y vuelve a activar', async () => {
    await openDetail();
    await fireEvent.press(await screen.findByRole('button', { name: 'Desactivar cliente' }));
    expect(screen.getByText('¿Desactivar a Marcela Ortiz?')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Sí, desactivar' }));

    expect(await screen.findByText('Cliente desactivado exitosamente')).toBeTruthy();
    expect(await screen.findByText('Cliente desactivado:', { exact: false })).toBeTruthy();
    expect(screen.getByText('Inactivo')).toBeTruthy();
    expect(api.customerRequests.at(-1)?.body).toEqual({ isActive: false });

    await fireEvent.press(screen.getByRole('button', { name: 'Activar cliente' }));

    expect(await screen.findByText('Cliente activado exitosamente')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Cliente desactivado:', { exact: false })).toBeNull());
    expect(api.customerRequests.at(-1)?.body).toEqual({ isActive: true });
  });

  it('elimina con confirmación y vuelve a la lista sin el cliente', async () => {
    await openDetail();
    await fireEvent.press(await screen.findByRole('button', { name: 'Eliminar cliente' }));
    expect(screen.getByText('¿Eliminar cliente?')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Sí, eliminar' }));

    expect(await screen.findByText('Cliente eliminado exitosamente')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Marcela Ortiz' })).toBeNull());
  });

  it('con ventas no lo elimina y ofrece desactivarlo', async () => {
    api.customersWithSales.set('c-marcela', 9);
    await openDetail();
    await fireEvent.press(await screen.findByRole('button', { name: 'Eliminar cliente' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Sí, eliminar' }));

    expect(await screen.findByText('No se puede eliminar')).toBeTruthy();
    expect(screen.getByText('Marcela Ortiz tiene 9 ventas asociadas. Desactívalo en su lugar.')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Desactivar cliente, desde el aviso' }));

    expect(await screen.findByText('Cliente desactivado exitosamente')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('No se puede eliminar')).toBeNull());
  });

  it('la lista filtra Activos, Inactivos y Todos', async () => {
    hold(marcela, customer('Héctor', 'Muñoz', { isActive: false }));
    await openCustomers();
    await screen.findByRole('button', { name: 'Marcela Ortiz' });
    expect(screen.queryByRole('button', { name: 'Héctor Muñoz' })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Inactivos' }));
    expect(await screen.findByRole('button', { name: 'Héctor Muñoz' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Marcela Ortiz' })).toBeNull());

    await fireEvent.press(screen.getByRole('button', { name: 'Todos' }));
    expect(await screen.findByRole('button', { name: 'Marcela Ortiz' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Héctor Muñoz' })).toBeTruthy();
    expect(screen.getByText('Inactivo')).toBeTruthy();
    expect(api.customerQueries.at(-1)?.get('status')).toBe('all');
  });
});

describe('clientes del administrador', () => {
  beforeEach(() => {
    api.role = 'ADMIN';
    hold(marcela);
  });

  it('crea clientes como en la web, pero no filtra por estado ni los cambia', async () => {
    await openDetail();

    expect(await screen.findByText('Marcela Ortiz')).toBeTruthy();
    for (const name of ['Editar', 'Desactivar cliente', 'Eliminar cliente']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    await act(async () => router.back());
    expect(screen.queryByRole('button', { name: 'Inactivos' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Nuevo cliente' })).toBeTruthy();
  });

  it('si abre la edición por su dirección, vuelve al inicio', async () => {
    await openCustomers();
    await screen.findByRole('button', { name: 'Marcela Ortiz' });

    await act(async () => router.push({ pathname: '/customers/edit/[id]', params: { id: 'c-marcela' } }));

    await waitFor(() => expect(screen.queryByLabelText('Nombre')).toBeNull());
    expect(api.customerRequests).toEqual([]);
  });
});
