import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { clearNotice } from '@/features/expenses/notice';
import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { cashRegister, fakeApi, ME, PASSWORD, shop } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const centro = shop('Tienda Centro');
const norte = shop('Tienda Norte');
const sur = shop('Tienda Sur');

async function openSettings() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Más, tab/ }));
  await fireEvent.press(await screen.findByRole('button', { name: /^Configuración,/ }));
}

async function openRegisters() {
  await openSettings();
  await fireEvent.press(await screen.findByRole('button', { name: /^Cajas,/ }));
  await screen.findByRole('header', { name: 'Tienda Centro' });
}

const type = (label: string, value: string) => fireEvent.changeText(screen.getByLabelText(label), value);
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));
const card = (store: string) => within(screen.getByLabelText(`Cajas de ${store}`));
const add = (store: string) => press(`Agregar caja en ${store}`);

async function act(register: string, action: string) {
  await press(`Acciones de ${register}`);
  await press(action);
}

beforeEach(async () => {
  api = fakeApi();
  api.stores = [centro, norte, sur];
  api.cashRegisters = [
    cashRegister('Caja principal', centro),
    cashRegister('Caja 2', centro),
    cashRegister('Caja rápida', centro, { isActive: false }),
    cashRegister('Caja principal', norte, { id: 'r-norte' }),
  ];
  serveWith(api);
  clearNotice();
  await signOut();
  queryClient.clear();
});

describe('propietario', () => {
  it('ve la sección Cajas con su cuenta', async () => {
    await openSettings();

    expect(await screen.findByRole('button', { name: 'Cajas, Puntos de cobro de cada tienda, 4' })).toBeTruthy();
  });

  it('las ve agrupadas por tienda, con su estado, también las tiendas sin cajas', async () => {
    await openRegisters();

    expect(screen.getByText('Puntos de cobro de cada tienda. Toda tienda nace con su Caja principal.')).toBeTruthy();
    expect(card('Tienda Centro').getByText('3 cajas')).toBeTruthy();
    expect(card('Tienda Centro').getByLabelText('Caja rápida, Inactiva')).toBeTruthy();
    expect(card('Tienda Centro').getByLabelText('Caja 2, Activa')).toBeTruthy();
    expect(card('Tienda Norte').getByText('1 caja')).toBeTruthy();
    expect(card('Tienda Sur').getByText('0 cajas')).toBeTruthy();
    expect(card('Tienda Sur').getByText('Esta tienda no tiene cajas.')).toBeTruthy();
  });

  it('crea una caja en la tienda del campo y avisa', async () => {
    await openRegisters();

    await type('Nueva caja para Tienda Sur', '  Caja del patio ');
    await add('Tienda Sur');

    expect(await screen.findByText('Caja creada')).toBeTruthy();
    expect(await card('Tienda Sur').findByLabelText('Caja del patio, Activa')).toBeTruthy();
    expect(screen.getByLabelText('Nueva caja para Tienda Sur').props.value).toBe('');
    expect(api.cashRegisterRequests).toEqual([
      { method: 'POST', id: null, body: { storeId: sur.id, name: 'Caja del patio' } },
    ]);
  });

  it('sin nombre lo pide y no envía nada', async () => {
    await openRegisters();

    await add('Tienda Centro');

    expect(screen.getByText('Escribe el nombre de la caja')).toBeTruthy();
    expect(api.cashRegisterRequests).toEqual([]);
  });

  it('un nombre repetido se dice bajo su campo, conserva lo escrito y se puede corregir', async () => {
    await openRegisters();

    await type('Nueva caja para Tienda Centro', 'Caja 2');
    await add('Tienda Centro');

    expect(await card('Tienda Centro').findByText('Ya existe una caja con ese nombre en esta tienda')).toBeTruthy();
    expect(screen.getByLabelText('Nueva caja para Tienda Centro').props.value).toBe('Caja 2');
    await type('Nueva caja para Tienda Centro', 'Caja 3');
    expect(screen.queryByText('Ya existe una caja con ese nombre en esta tienda')).toBeNull();
  });

  it('un fallo de red se dice bajo el campo y conserva lo escrito', async () => {
    await openRegisters();
    await type('Nueva caja para Tienda Centro', 'Caja 3');

    api.offlinePaths.add('/api/v1/cash-registers');
    await add('Tienda Centro');

    expect(await card('Tienda Centro').findByRole('alert', {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByLabelText('Nueva caja para Tienda Centro').props.value).toBe('Caja 3');
  });

  it('renombra en la misma fila', async () => {
    await openRegisters();

    await act('Caja 2', 'Renombrar');
    expect(screen.getByLabelText('Nuevo nombre para Caja 2').props.value).toBe('Caja 2');
    await type('Nuevo nombre para Caja 2', 'Caja domicilios');
    await press('Guardar nombre');

    expect(await screen.findByText('Caja renombrada')).toBeTruthy();
    expect(await screen.findByLabelText('Caja domicilios, Activa')).toBeTruthy();
    expect(api.cashRegisterRequests).toEqual([
      { method: 'PATCH', id: 'r-Tienda Centro-Caja 2', body: { name: 'Caja domicilios' } },
    ]);
  });

  it('al renombrar, un nombre vacío o repetido se dice y sigue abierto, y cancelar lo deja como estaba', async () => {
    await openRegisters();
    await act('Caja 2', 'Renombrar');

    await type('Nuevo nombre para Caja 2', '  ');
    await press('Guardar nombre');
    expect(screen.getByText('Escribe el nombre de la caja')).toBeTruthy();

    await type('Nuevo nombre para Caja 2', 'Caja principal');
    await press('Guardar nombre');
    expect(await screen.findByText('Ya existe una caja con ese nombre en esta tienda')).toBeTruthy();

    await press('Cancelar');
    expect(screen.getByLabelText('Caja 2, Activa')).toBeTruthy();
    expect(screen.queryByLabelText('Nuevo nombre para Caja 2')).toBeNull();
  });

  it('desactiva y activa desde el menú', async () => {
    await openRegisters();

    await act('Caja 2', 'Desactivar');
    expect(await screen.findByText('Caja desactivada')).toBeTruthy();
    expect(await screen.findByLabelText('Caja 2, Inactiva')).toBeTruthy();

    await act('Caja rápida', 'Activar');
    expect(await screen.findByText('Caja activada')).toBeTruthy();
    expect(await screen.findByLabelText('Caja rápida, Activa')).toBeTruthy();
    expect(api.cashRegisterRequests.map(({ body }) => body)).toEqual([{ isActive: false }, { isActive: true }]);
  });

  it('si desactivar falla lo dice en el menú', async () => {
    await openRegisters();
    await press('Acciones de Caja 2');

    api.offlinePaths.add('/api/v1/cash-registers/r-Tienda%20Centro-Caja%202');
    await press('Desactivar');

    expect(await screen.findByRole('alert', {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Desactivar' })).toBeTruthy();
  });

  it('trae también las que no caben en una página', async () => {
    api.cashRegisters = Array.from({ length: 130 }, (_, index) => cashRegister(`Caja ${index}`, centro));

    await openRegisters();

    expect(card('Tienda Centro').getByText('130 cajas')).toBeTruthy();
  });

  it('sin conexión ofrece reintentar', async () => {
    api.offlinePaths.add('/api/v1/cash-registers');
    await openSettings();
    await fireEvent.press(await screen.findByRole('button', { name: /^Cajas,/ }));

    expect(await screen.findByText('No se pudieron cargar las cajas', {}, { timeout: 5000 })).toBeTruthy();
    api.offlinePaths.clear();
    await press('Reintentar');

    expect(await screen.findByRole('header', { name: 'Tienda Centro' })).toBeTruthy();
  });

  it('un refresco que falla deja en pantalla las cajas y lo escrito', async () => {
    await openRegisters();
    await type('Nueva caja para Tienda Centro', 'Caja 3');

    api.offlinePaths.add('/api/v1/cash-registers');
    void queryClient.refetchQueries({ queryKey: ['cash-registers'] });

    expect(await screen.findByText('No se pudieron cargar las cajas', {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByLabelText('Nueva caja para Tienda Centro').props.value).toBe('Caja 3');
  });

  it('al cambiar una tienda se vuelven a leer las cajas', async () => {
    await openSettings();
    await fireEvent.press(await screen.findByRole('button', { name: /^Tiendas,/ }));
    await fireEvent.press(await screen.findByRole('button', { name: /^Tienda Norte/ }));
    await screen.findByLabelText('Nombre');
    const reads = () => api.requests.filter((item) => item === 'GET /api/v1/cash-registers').length;
    const before = reads();

    await type('Nombre', 'Tienda Norte 2');
    await press('Guardar cambios');

    await screen.findByText('Tienda actualizada exitosamente');
    await waitFor(() => expect(reads()).toBeGreaterThan(before));
  });
});

describe('administrador', () => {
  beforeEach(() => {
    api.role = 'ADMIN';
    api.store = { id: centro.id, name: centro.name };
    api.stores = [centro];
  });

  it('en Más ve Configuración de su tienda, y dentro solo Cajas', async () => {
    await openSettings();

    expect(await screen.findByRole('button', { name: 'Cajas, Puntos de cobro de tu tienda, 3' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Tiendas/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Reportes/ })).toBeNull();
  });

  it('ve las cajas de su tienda, también la inactiva, sin poder cambiarlas', async () => {
    await openRegisters();

    expect(screen.getByText('Cajas de tu tienda asignada.')).toBeTruthy();
    expect(card('Tienda Centro').getByLabelText('Caja rápida, Inactiva')).toBeTruthy();
    expect(screen.queryByRole('header', { name: 'Tienda Norte' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Acciones de/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Agregar/ })).toBeNull();
    expect(screen.queryByLabelText(/^Nueva caja para/)).toBeNull();
    expect(api.requests).not.toContain('GET /api/v1/stores');
  });

  it('en Más el grupo se llama Tu tienda', async () => {
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app');
    await fireEvent.press(await screen.findByRole('button', { name: /^Más, tab/ }));

    expect(await screen.findByRole('button', { name: 'Configuración, Cajas de tu tienda' })).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Tu tienda' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('header', { name: 'Tu negocio' })).toBeNull());
  });
});
