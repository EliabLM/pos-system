import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { assistantConnection, fakeApi, ME, PASSWORD } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

async function openAssistants() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Más, tab/ }));
  await fireEvent.press(await screen.findByRole('button', { name: /^Asistentes conectados/ }));
}

const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));

const KEY = expect.stringMatching(/^[0-9a-f-]{36}$/);

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
  api.assistantConnections = [
    assistantConnection('c-1', { lastUsedAt: '2026-12-11T20:05:00.000Z' }),
    assistantConnection('c-2', {
      assistant: { name: 'Otro asistente', domain: 'otro.example.com' },
      organization: { id: 'o2', name: 'Segunda tienda' },
      access: 'READ',
    }),
  ];
});

describe('asistentes conectados', () => {
  it('muestra de cada uno el asistente, su dominio, la organización, el permiso, la fecha y el último uso', async () => {
    await openAssistants();

    expect(await screen.findByRole('header', { name: 'Asistentes conectados' })).toBeTruthy();
    expect(await screen.findByText('Claude')).toBeTruthy();
    expect(screen.getByText('claude.ai')).toBeTruthy();
    expect(screen.getByText(/Operar · Don Pepe/)).toBeTruthy();
    expect(screen.getByText(/Consultar · Segunda tienda/)).toBeTruthy();
    expect(screen.getAllByText(/Conectado el 10 de dic.*2026/)).toHaveLength(2);
    expect(screen.getByText(/Último uso: 11\/12\/2026, 3:05/)).toBeTruthy();
    expect(screen.getByText('Sin uso todavía')).toBeTruthy();
  });

  it('desconecta uno, después de confirmar', async () => {
    await openAssistants();
    await fireEvent.press(await screen.findByRole('button', { name: 'Desconectar Claude' }));
    expect(api.disconnectRequests).toEqual([]);

    await press('Sí, desconectar');

    await waitFor(() => expect(screen.queryByText('claude.ai')).toBeNull());
    expect(screen.getByText('Otro asistente')).toBeTruthy();
    expect(api.disconnectRequests).toEqual([{ id: 'c-1', key: KEY }]);
  });

  it('cancelar no desconecta nada', async () => {
    await openAssistants();
    await fireEvent.press(await screen.findByRole('button', { name: 'Desconectar Claude' }));
    await press('Cancelar');

    expect(screen.queryByRole('button', { name: 'Sí, desconectar' })).toBeNull();
    expect(api.disconnectRequests).toEqual([]);
  });

  it('sin conexión al desconectar, lo dice y el reintento usa la misma clave', async () => {
    await openAssistants();
    await fireEvent.press(await screen.findByRole('button', { name: 'Desconectar Claude' }));
    api.offline = true;
    await press('Sí, desconectar');
    expect(await screen.findByRole('alert')).toBeTruthy();

    api.offline = false;
    await press('Reintentar');

    await waitFor(() => expect(screen.queryByText('claude.ai')).toBeNull());
    expect(api.sentKeys).toHaveLength(2);
    expect(api.sentKeys[0]).toBe(api.sentKeys[1]);
  });

  it('si ya no existía, lo dice y la lista se pone al día', async () => {
    await openAssistants();
    await fireEvent.press(await screen.findByRole('button', { name: 'Desconectar Claude' }));
    api.assistantConnections = api.assistantConnections.filter((item) => item.id !== 'c-1');
    await press('Sí, desconectar');

    await waitFor(() => expect(screen.queryByText('claude.ai')).toBeNull());
  });

  it('sin asistentes lo dice', async () => {
    api.assistantConnections = [];
    await openAssistants();

    expect(await screen.findByText('No tienes asistentes conectados.')).toBeTruthy();
  });

  it('si la lista no carga, ofrece reintentar', async () => {
    api.offlinePaths.add('/api/v1/assistant-connections');
    await openAssistants();

    const retry = await screen.findByRole('button', { name: 'Reintentar' }, { timeout: 3000 });
    api.offlinePaths.clear();
    await fireEvent.press(retry);

    expect(await screen.findByText('Claude')).toBeTruthy();
  });
});
