import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { assistantConnection, fakeApi, ME, PASSWORD } from '../../../test/stubs/fake-api';
import { BusinessSections, ProfileCard } from './more-screen';
import type { MoreSection } from './sections';

let api: ReturnType<typeof fakeApi>;

async function openMore() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Más, tab/ }));
}

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('pestaña Más', () => {
  it('reemplaza a Perfil: arriba la tarjeta de la persona y debajo Tu negocio', async () => {
    await openMore();

    expect(screen.queryByRole('button', { name: /^Perfil, tab/ })).toBeNull();
    expect(await screen.findByRole('button', { name: /^Mi perfil, .*Propietario/ })).toBeTruthy();
    expect(screen.getByText(ME.user.name)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cerrar sesión' })).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Tu negocio' })).toBeTruthy();
    const rows = screen.getAllByRole('button', { name: /^(Reportes|Compras|Cuentas por pagar|Préstamos|Gastos|Equipo|Bitácora del negocio),/ });
    expect(rows.map((row) => row.props.accessibilityLabel.split(',')[0])).toEqual(['Reportes', 'Compras', 'Cuentas por pagar', 'Préstamos', 'Gastos', 'Equipo', 'Bitácora del negocio']);
    expect(screen.getByText('Ventas, inventario, financieros y clientes')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Asistentes conectados/ })).toBeNull();
  });

  it('el administrador no ve el grupo Tu negocio', async () => {
    api.role = 'ADMIN';

    await openMore();

    expect(await screen.findByRole('button', { name: /^Mi perfil, .*Administrador/ })).toBeTruthy();
    expect(screen.queryByRole('header', { name: 'Tu negocio' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Bitácora del negocio/ })).toBeNull();
  });

  it('Mi perfil muestra quién eres', async () => {
    await openMore();
    await fireEvent.press(await screen.findByRole('button', { name: /^Mi perfil/ }));

    expect(await screen.findByText(ME.user.email)).toBeTruthy();
    expect(screen.getByText('Propietario')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cerrar sesión' })).toBeNull();
  });

  it('Cerrar sesión está en Más, también para el administrador', async () => {
    api.role = 'ADMIN';
    await openMore();

    await fireEvent.press(await screen.findByRole('button', { name: 'Cerrar sesión' }));

    expect(await screen.findByText('Bienvenido')).toBeTruthy();
  });

  it('los asistentes conectados se abren dentro de Mi perfil', async () => {
    api.assistantConnections = [assistantConnection('c-1')];
    await openMore();
    await fireEvent.press(await screen.findByRole('button', { name: /^Mi perfil/ }));

    expect(await screen.findByRole('header', { name: 'Asistentes conectados' })).toBeTruthy();
    expect(await screen.findByText('claude.ai')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Desconectar Claude' })).toBeTruthy();
  });
});

describe('secciones por rol', () => {
  const sections: MoreSection[] = [
    { key: 'comun', title: 'Sección común', icon: 'star', href: '/profile', roles: ['OWNER', 'ADMIN'] },
    { key: 'dueno', title: 'Solo del propietario', icon: 'star', href: '/profile', roles: ['OWNER'] },
  ];

  it('una sección marcada solo para el propietario no le aparece al administrador', async () => {
    await render(<BusinessSections sections={sections} role="ADMIN" />);

    expect(screen.getByText('Sección común')).toBeTruthy();
    expect(screen.queryByText('Solo del propietario')).toBeNull();
  });

  it('el propietario ve las dos', async () => {
    await render(<BusinessSections sections={sections} role="OWNER" />);

    expect(screen.getByText('Sección común')).toBeTruthy();
    expect(screen.getByText('Solo del propietario')).toBeTruthy();
  });

  it('sin rol conocido no muestra Tu negocio pero la tarjeta de la persona se ve igual', async () => {
    await render(
      <>
        <ProfileCard me={undefined} />
        <BusinessSections sections={sections} role={undefined} />
      </>,
    );

    expect(screen.getByRole('button', { name: 'Mi perfil' })).toBeTruthy();
    expect(screen.queryByRole('header', { name: 'Tu negocio' })).toBeNull();
    expect(screen.queryByText('Sección común')).toBeNull();
  });
});
