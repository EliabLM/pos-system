import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { renderRouter } from 'expo-router/testing-library';
import { Share } from 'react-native';

import { clearNotice } from '@/features/expenses/notice';
import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';
import { serveWith } from '../../../test/screens';
import { fakeApi, invitation, ME, PASSWORD } from '../../../test/stubs/fake-api';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const copy = jest.mocked(Clipboard.setStringAsync);
const share = jest.spyOn(Share, 'share');

let api: ReturnType<typeof fakeApi>;

const CENTRO = { id: 's-centro', name: 'Tienda Centro' };
const NORTE = { id: 's-norte', name: 'Tienda Norte' };

const martha = invitation('martha.l@correo-ejemplo.co', CENTRO, { expiresAt: '2026-12-23T15:00:00.000Z' });
const nuevo = invitation('nuevo.admin@correo-ejemplo.co', NORTE);

async function openTeam() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Más, tab/ }));
  await fireEvent.press(await screen.findByRole('button', { name: /^Equipo,/ }));
}

async function openInvite() {
  await openTeam();
  await fireEvent.press(await screen.findByRole('button', { name: 'Invitar' }));
  await screen.findByLabelText('Correo del administrador');
}

const type = (value: string) => fireEvent.changeText(screen.getByLabelText('Correo del administrador'), value);
const leaveEmail = () => fireEvent(screen.getByLabelText('Correo del administrador'), 'blur');
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const createButton = () => screen.getByRole('button', { name: 'Crear invitación' });

async function chooseStore(name: string) {
  await press('Tienda del administrador: Seleccionar tienda');
  await fireEvent.press(await screen.findByRole('radio', { name }));
}

async function create(email: string, store: string) {
  await openInvite();
  await chooseStore(store);
  await type(email);
  await press('Crear invitación');
  await screen.findByText('Invitación creada');
}

beforeEach(async () => {
  api = fakeApi();
  api.stores = [CENTRO, NORTE];
  serveWith(api);
  copy.mockClear();
  share.mockReset();
  share.mockResolvedValue({ action: 'sharedAction', activityType: undefined });
  clearNotice();
  await signOut();
  queryClient.clear();
});

describe('invitaciones pendientes', () => {
  it('muestra cada una con su tienda y cuándo vence', async () => {
    api.invitations = [nuevo, martha];
    await openTeam();

    expect(await screen.findByText('Invitaciones pendientes')).toBeTruthy();
    expect(screen.getByText(nuevo.email)).toBeTruthy();
    expect(screen.getByText('Tienda Norte · vence el 26 dic 2026')).toBeTruthy();
    expect(screen.getByText('Tienda Centro · vence el 23 dic 2026')).toBeTruthy();
  });

  it('sin pendientes no muestra la tarjeta', async () => {
    await openTeam();

    await screen.findByText('No hay usuarios');
    await waitFor(() => expect(api.requests).toContain('GET /api/v1/invitations'));
    expect(screen.queryByText('Invitaciones pendientes')).toBeNull();
  });

  it('copia el enlace de la web y lo avisa, sin mostrarlo', async () => {
    api.invitations = [martha];
    await openTeam();

    await fireEvent.press(await screen.findByRole('button', { name: `Copiar el enlace de ${martha.email}` }));

    expect(await screen.findByText('Enlace copiado')).toBeTruthy();
    expect(copy).toHaveBeenCalledWith(martha.url);
    expect(screen.queryByText(martha.url)).toBeNull();
  });

  it('si no puede copiar, lo dice', async () => {
    api.invitations = [martha];
    copy.mockRejectedValueOnce(new Error('sin portapapeles'));
    await openTeam();

    await fireEvent.press(await screen.findByRole('button', { name: `Copiar el enlace de ${martha.email}` }));

    expect(await screen.findByText('No se pudo copiar el enlace. Inténtalo de nuevo')).toBeTruthy();
  });

  it('revoca sin confirmación y la quita de la lista', async () => {
    api.invitations = [martha];
    await openTeam();

    await fireEvent.press(await screen.findByRole('button', { name: `Revocar la invitación de ${martha.email}` }));

    expect(await screen.findByText('Invitación revocada')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(martha.email)).toBeNull());
    expect(api.invitationRequests).toEqual([{ method: 'DELETE', id: martha.id }]);
  });

  it('dice por qué no se pudo revocar y vuelve a leer la lista', async () => {
    api.invitations = [martha];
    api.invitationRefusal = { method: 'DELETE', status: 404, detail: 'Invitación no encontrada' };
    await openTeam();
    const revoke = await screen.findByRole('button', { name: `Revocar la invitación de ${martha.email}` });
    api.invitations = [nuevo];

    await fireEvent.press(revoke);

    expect(await screen.findByText('Invitación no encontrada')).toBeTruthy();
    expect(await screen.findByText(nuevo.email)).toBeTruthy();
    expect(screen.queryByText(martha.email)).toBeNull();
    expect(screen.queryByText('Invitación revocada')).toBeNull();
  });

  it('si no puede volver a leer la lista tras revocar, lo dice y deja reintentar', async () => {
    api.invitations = [martha, nuevo];
    await openTeam();
    const revoke = await screen.findByRole('button', { name: `Revocar la invitación de ${martha.email}` });
    api.failInvitationReads = true;

    await fireEvent.press(revoke);

    expect(await screen.findByText('No pudimos leer las invitaciones', {}, { timeout: 5000 })).toBeTruthy();
    api.failInvitationReads = false;
    await press('Reintentar');
    await waitFor(() => expect(screen.queryByText(martha.email)).toBeNull());
    expect(screen.getByText(nuevo.email)).toBeTruthy();
  });
});

describe('invitar un administrador', () => {
  it('crea la invitación y entrega el enlace para copiar o compartir', async () => {
    await create('  Nuevo.Admin@correo-ejemplo.co ', 'Tienda Norte');

    expect(api.invitationRequests).toEqual([
      { method: 'POST', body: { email: 'nuevo.admin@correo-ejemplo.co', storeId: 's-norte' } },
    ]);
    expect(screen.getByText(/Debe entrar o crear su cuenta con ese correo/)).toBeTruthy();
    expect(screen.getByText('pos.ejemplo.co/invitacion/7f3c…a91')).toBeTruthy();

    await press('Copiar');
    expect(await screen.findByText('Enlace copiado')).toBeTruthy();
    expect(copy).toHaveBeenCalledWith(api.invitations[0]?.url);

    await press('Compartir');
    expect(share).toHaveBeenCalledWith({ message: api.invitations[0]?.url });
  });

  it('Invitar a otro deja el formulario en blanco', async () => {
    await create('nuevo.admin@correo-ejemplo.co', 'Tienda Norte');

    await press('Invitar a otro');

    expect(screen.getByLabelText('Correo del administrador').props.value).toBe('');
    expect(screen.getByRole('button', { name: 'Tienda del administrador: Seleccionar tienda' })).toBeTruthy();
  });

  it('Listo vuelve a Equipo con la invitación pendiente', async () => {
    await create('nuevo.admin@correo-ejemplo.co', 'Tienda Norte');

    await press('Listo');

    expect(await screen.findByText('Invitaciones pendientes')).toBeTruthy();
    expect(screen.getByText('nuevo.admin@correo-ejemplo.co')).toBeTruthy();
  });

  it('no deja crear sin tienda ni con un correo inválido, y lo marca al salir del campo', async () => {
    await openInvite();
    expect(createButton().props.accessibilityState.disabled).toBe(true);

    await type('nuevo.admin@correo');
    expect(screen.queryByText('Email inválido')).toBeNull();
    await leaveEmail();

    expect(screen.getByText('Email inválido')).toBeTruthy();
    expect(screen.getByText('Selecciona una tienda válida')).toBeTruthy();
    expect(createButton().props.accessibilityState.disabled).toBe(true);

    await type('nuevo.admin@correo.co');
    await chooseStore('Tienda Centro');
    expect(screen.queryByText('Email inválido')).toBeNull();
    expect(screen.queryByText('Selecciona una tienda válida')).toBeNull();
    expect(createButton().props.accessibilityState.disabled).toBe(false);
  });

  it('muestra por qué la API la rechaza y conserva lo escrito', async () => {
    api.invitationRefusal = { method: 'POST', status: 409, detail: 'Ese correo ya pertenece a la organización' };
    await openInvite();
    await chooseStore('Tienda Centro');
    await type('lucia.vargas@correo-ejemplo.co');

    await press('Crear invitación');

    expect(await screen.findByText('Ese correo ya pertenece a la organización')).toBeTruthy();
    expect(screen.getByLabelText('Correo del administrador').props.value).toBe('lucia.vargas@correo-ejemplo.co');

    await type('otra@correo-ejemplo.co');
    expect(screen.queryByText('Ese correo ya pertenece a la organización')).toBeNull();
  });

  it('sin conexión lo dice y conserva lo escrito', async () => {
    await openInvite();
    await chooseStore('Tienda Centro');
    await type('otra@correo-ejemplo.co');
    api.offline = true;

    await press('Crear invitación');

    expect(await screen.findByText(OFFLINE_MESSAGE, {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByLabelText('Correo del administrador').props.value).toBe('otra@correo-ejemplo.co');
  });

  it('si no puede leer las tiendas, ofrece reintentar', async () => {
    api.offlinePaths.add('/api/v1/stores');
    await openInvite();

    await screen.findByRole('button', { name: 'Reintentar las tiendas' }, { timeout: 5000 });
    api.offlinePaths.clear();
    await press('Reintentar las tiendas');

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Reintentar las tiendas' })).toBeNull());
    await chooseStore('Tienda Centro');
  });

  it('el administrador no abre Invitar por la ruta', async () => {
    api.role = 'ADMIN';
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app', { initialUrl: '/team/invite' });

    await screen.findByRole('button', { name: /^Más, tab/ });
    expect(screen.queryByLabelText('Correo del administrador')).toBeNull();
    expect(api.requests.filter((request) => request.includes('/invitations'))).toEqual([]);
  });
});
