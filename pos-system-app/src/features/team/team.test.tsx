import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { clearNotice } from '@/features/expenses/notice';
import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, member, PASSWORD } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const CENTRO = { id: 's-centro', name: 'Tienda Centro' };
const NORTE = { id: 's-norte', name: 'Tienda Norte' };

const lucia = member('u-lucia', 'Lucía Vargas', { store: CENTRO });
const daniel = member('u-daniel', 'Daniel Rojas', { store: NORTE, emailVerified: false });
const camilo = member('u-camilo', 'Camilo Ortiz', { store: CENTRO, status: 'INACTIVE' });
const paula = member('u-paula', 'Paula Gómez', { role: 'OWNER' });
const myself = member(ME.user.id, ME.user.name, { role: 'OWNER', email: ME.user.email });

async function openTeam() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Más, tab/ }));
  await fireEvent.press(await screen.findByRole('button', { name: /^Equipo,/ }));
}

async function openMember(name: string) {
  await openTeam();
  await fireEvent.press(await screen.findByRole('button', { name }));
  await screen.findByLabelText('Nombre');
}

const type = (label: string, value: string) => fireEvent.changeText(screen.getByLabelText(label), value);
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const save = () => press('Actualizar usuario');
const toggleActive = (value: boolean) => fireEvent(screen.getByRole('switch', { name: 'Usuario activo' }), 'valueChange', value);

beforeEach(async () => {
  api = fakeApi();
  api.members = [myself, paula, lucia, daniel, camilo];
  api.stores = [CENTRO, NORTE];
  serveWith(api);
  clearNotice();
  await signOut();
  queryClient.clear();
});

describe('lista de usuarios', () => {
  it('muestra los activos con su rol, tienda, último acceso y marcas', async () => {
    await openTeam();

    const row = await screen.findByRole('button', { name: 'Daniel Rojas' });
    expect(within(row).getByText(daniel.email)).toBeTruthy();
    expect(within(row).getByText('Administrador')).toBeTruthy();
    expect(within(row).getByText('Tienda Norte · Nunca entró')).toBeTruthy();
    expect(within(row).getByText('Email sin verificar')).toBeTruthy();
    expect(within(screen.getByRole('button', { name: ME.user.name })).getByText('Tú')).toBeTruthy();
    expect(within(screen.getByRole('button', { name: 'Paula Gómez' })).getByText('Propietario')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Camilo Ortiz' })).toBeNull();
    expect(api.memberQueries.at(-1)?.get('status')).toBe('active');
  });

  it('abre en Usuarios; Nuevo vendedor solo está en la pestaña Vendedores', async () => {
    await openTeam();
    await screen.findByRole('button', { name: 'Lucía Vargas' });
    expect(screen.getByRole('tab', { name: 'Usuarios' }).props.accessibilityState.selected).toBe(true);
    expect(screen.queryByRole('button', { name: 'Nuevo vendedor' })).toBeNull();

    await fireEvent.press(screen.getByRole('tab', { name: 'Vendedores' }));
    expect(await screen.findByRole('button', { name: 'Nuevo vendedor' })).toBeTruthy();

    await fireEvent.press(screen.getByRole('tab', { name: 'Usuarios' }));
    expect(await screen.findByRole('button', { name: 'Lucía Vargas' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Nuevo vendedor' })).toBeNull());
  });

  it('filtra por inactivos y todos', async () => {
    await openTeam();
    await screen.findByRole('button', { name: 'Lucía Vargas' });

    await press('Inactivos');
    const row = await screen.findByRole('button', { name: 'Camilo Ortiz' });
    expect(within(row).getByText('Inactivo')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Lucía Vargas' })).toBeNull());

    await press('Todos');
    expect(await screen.findByRole('button', { name: 'Lucía Vargas' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Camilo Ortiz' })).toBeTruthy();
  });

  it('sin conexión ofrece reintentar', async () => {
    api.offlinePaths.add('/api/v1/users');
    await openTeam();

    await screen.findByRole('button', { name: 'Reintentar' }, { timeout: 5000 });
    api.offlinePaths.clear();
    await press('Reintentar');

    expect(await screen.findByRole('button', { name: 'Lucía Vargas' })).toBeTruthy();
  });

  it('el administrador no ve Equipo y el enlace directo no lo abre', async () => {
    api.role = 'ADMIN';
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app', { initialUrl: '/team' });

    await screen.findByRole('button', { name: /^Más, tab/ });
    await fireEvent.press(screen.getByRole('button', { name: /^Más, tab/ }));

    expect(screen.queryByRole('button', { name: /^Equipo,/ })).toBeNull();
    expect(api.memberQueries).toEqual([]);
  });
});

describe('editar un usuario', () => {
  it('de un administrador muestra sus datos; el email y el rol no se cambian', async () => {
    await openMember('Lucía Vargas');

    expect(screen.getByLabelText('Nombre').props.value).toBe('Lucía Vargas');
    expect(screen.getByLabelText('Email').props.editable).toBe(false);
    expect(screen.getByText('El email no se puede editar en usuarios existentes.')).toBeTruthy();
    expect(screen.getByText('Acceso limitado a operaciones de venta')).toBeTruthy();
    expect(screen.getByText('No se cambia')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tienda: Tienda Centro' })).toBeTruthy();
  });

  it('guarda solo lo que cambió y vuelve a la lista', async () => {
    await openMember('Lucía Vargas');
    await type('Nombre', 'Lucía Vargas Ruiz');
    await press('Tienda: Tienda Centro');
    await fireEvent.press(await screen.findByRole('radio', { name: 'Tienda Norte' }));

    await save();

    expect(await screen.findByText('Usuario actualizado exitosamente')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Lucía Vargas Ruiz' })).toBeTruthy();
    expect(api.memberRequests).toEqual([
      { method: 'PATCH', id: 'u-lucia', body: { name: 'Lucía Vargas Ruiz', storeId: 's-norte' } },
    ]);
  });

  it('pide nombre de al menos 3 caracteres y que las contraseñas coincidan', async () => {
    await openMember('Lucía Vargas');
    await type('Nombre', 'Lu');
    await type('Nueva contraseña (opcional)', 'Inventada#2026');
    await type('Confirmar nueva contraseña', 'Inventada#2025');

    await save();

    expect(await screen.findByText('Revisa los campos marcados.')).toBeTruthy();
    expect(screen.getByText('Debe ingresar mínimo 3 caracteres')).toBeTruthy();
    expect(screen.getByText('Las contraseñas no coinciden')).toBeTruthy();
    expect(api.memberRequests).toEqual([]);
  });

  it('cambia la contraseña y avisa que se cerraron las sesiones', async () => {
    await openMember('Lucía Vargas');
    await type('Nueva contraseña (opcional)', 'Inventada#2026');
    await type('Confirmar nueva contraseña', 'Inventada#2026');

    await save();

    expect(
      await screen.findByText('Contraseña cambiada: se cerraron las sesiones y se desconectaron los asistentes del usuario'),
    ).toBeTruthy();
    expect(api.memberRequests).toEqual([{ method: 'PASSWORD', id: 'u-lucia', body: { password: 'Inventada#2026' } }]);
  });

  it('muestra por qué la API rechaza una contraseña y no guarda nada más', async () => {
    api.passwordRefusal = 'La contraseña debe tener al menos una letra mayúscula';
    await openMember('Lucía Vargas');
    await type('Nombre', 'Lucía V');
    await type('Nueva contraseña (opcional)', 'clave123');
    await type('Confirmar nueva contraseña', 'clave123');

    await save();

    expect(await screen.findByText('La contraseña debe tener al menos una letra mayúscula')).toBeTruthy();
    expect(screen.getByText('Revisa los campos marcados.')).toBeTruthy();
    expect(api.memberRequests.map((request) => request.method)).toEqual(['PASSWORD']);
  });

  it('dice que la contraseña sí cambió si lo demás no se pudo guardar', async () => {
    api.memberRefusal = { method: 'PATCH', status: 409, detail: 'Un administrador no puede quedar sin tienda' };
    await openMember('Lucía Vargas');
    await type('Nombre', 'Lucía V');
    await type('Nueva contraseña (opcional)', 'Inventada#2026');
    await type('Confirmar nueva contraseña', 'Inventada#2026');

    await save();

    expect(
      await screen.findByText(
        'La contraseña se cambió, pero no se guardó lo demás: Un administrador no puede quedar sin tienda',
      ),
    ).toBeTruthy();
    expect(screen.getByLabelText('Nueva contraseña (opcional)').props.value).toBe('');
    expect(screen.getByLabelText('Nombre').props.value).toBe('Lucía V');
  });

  it('si al guardar no puede volver a leer el usuario, lo dice sin quitar el formulario', async () => {
    api.memberRefusal = { method: 'PATCH', status: 409, detail: 'Ya existe un usuario con ese email' };
    await openMember('Lucía Vargas');
    await type('Nombre', 'Lucía V');
    api.failMemberReads = true;

    await save();

    expect(await screen.findByText('No pudimos leer el usuario')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
    expect(screen.getByLabelText('Nombre').props.value).toBe('Lucía V');

    api.failMemberReads = false;
    await press('Reintentar');
    await waitFor(() => expect(screen.queryByText('No pudimos leer el usuario')).toBeNull());
  });

  it.each([
    ['sin respuesta', () => (api.dropMemberAnswer = 'PATCH')],
    ['con un 500', () => (api.memberRefusal = { method: 'PATCH', status: 500, detail: 'Error interno' })],
  ])('con la contraseña guardada y lo demás %s, no afirma que no se guardó', async (_case, fail) => {
    fail();
    await openMember('Lucía Vargas');
    await type('Nombre', 'Lucía V');
    await type('Nueva contraseña (opcional)', 'Inventada#2026');
    await type('Confirmar nueva contraseña', 'Inventada#2026');

    await save();

    expect(
      await screen.findByText(
        'La contraseña se cambió, pero no sabemos si se guardó lo demás. Revisa los datos e inténtalo de nuevo',
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/no se guardó lo demás/)).toBeNull();
    expect(screen.getByLabelText('Nueva contraseña (opcional)').props.value).toBe('');
  });

  it('deja ver la contraseña escrita', async () => {
    await openMember('Lucía Vargas');
    expect(screen.getByLabelText('Nueva contraseña (opcional)').props.secureTextEntry).toBe(true);

    await press('Mostrar contraseña');

    expect(screen.getByLabelText('Nueva contraseña (opcional)').props.secureTextEntry).toBe(false);
  });

  it('desactiva con confirmación y lo avisa antes de guardar', async () => {
    await openMember('Lucía Vargas');

    await toggleActive(false);
    expect(
      await screen.findByText('¿Estás seguro de desactivar a Lucía Vargas? No podrá iniciar sesión hasta que lo actives.'),
    ).toBeTruthy();
    await press('Aceptar');
    expect(screen.getByText(/Los usuarios inactivos no podrán iniciar sesión/)).toBeTruthy();
    expect(api.memberRequests).toEqual([]);

    await save();

    expect(await screen.findByText('Usuario actualizado exitosamente')).toBeTruthy();
    expect(api.memberRequests).toEqual([{ method: 'PATCH', id: 'u-lucia', body: { isActive: false } }]);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Lucía Vargas' })).toBeNull());
  });

  it('cancelar la confirmación lo deja activo', async () => {
    await openMember('Lucía Vargas');
    await toggleActive(false);

    await fireEvent.press((await screen.findAllByRole('button', { name: 'Cancelar' })).at(-1)!);

    expect(screen.getByRole('switch', { name: 'Usuario activo' }).props.value).toBe(true);
    expect(screen.queryByText(/Los usuarios inactivos/)).toBeNull();
  });

  it('reactiva a un inactivo', async () => {
    await openTeam();
    await press('Inactivos');
    await fireEvent.press(await screen.findByRole('button', { name: 'Camilo Ortiz' }));
    await screen.findByLabelText('Nombre');

    await toggleActive(true);
    await save();

    expect(await screen.findByText('Usuario actualizado exitosamente')).toBeTruthy();
    expect(api.memberRequests).toEqual([{ method: 'PATCH', id: 'u-camilo', body: { isActive: true } }]);
  });

  it('elimina con confirmación', async () => {
    await openMember('Lucía Vargas');
    await press('Eliminar usuario');
    expect(
      await screen.findByText('¿Estás seguro de eliminar a Lucía Vargas? Esta acción se puede revertir.'),
    ).toBeTruthy();

    await press('Sí, eliminar');

    expect(await screen.findByText('Usuario eliminado exitosamente')).toBeTruthy();
    expect(api.memberRequests).toEqual([{ method: 'DELETE', id: 'u-lucia' }]);
  });

  it('dice por qué no se puede eliminar', async () => {
    const detail = 'No se puede eliminar el usuario. Tiene 4 transacción(es) asociada(s)';
    api.memberRefusal = { method: 'DELETE', status: 409, detail };
    await openMember('Lucía Vargas');
    await press('Eliminar usuario');

    await press('Sí, eliminar');

    expect(await screen.findByText(detail)).toBeTruthy();
  });

  it('en tu propio usuario no hay contraseña, estado ni eliminar', async () => {
    await openMember(ME.user.name);

    expect(
      screen.getByText('Es tu usuario: no puedes desactivarlo ni eliminarlo. Tu contraseña no se cambia desde Usuarios.'),
    ).toBeTruthy();
    expect(screen.queryByLabelText('Nueva contraseña (opcional)')).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Eliminar usuario' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Tienda (opcional): Ninguna' })).toBeTruthy();
  });

  it('a otro propietario tampoco se le desactiva ni elimina', async () => {
    await openMember('Paula Gómez');

    expect(screen.getByText(/No puedes cambiar el rol, desactivar ni eliminar a otro propietario/)).toBeTruthy();
    expect(screen.queryByLabelText('Nueva contraseña (opcional)')).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Eliminar usuario' })).toBeNull();
  });

  it('a otro propietario desactivado sí se le puede activar', async () => {
    api.members = [myself, { ...paula, status: 'INACTIVE' }];
    await openTeam();
    await press('Inactivos');
    await fireEvent.press(await screen.findByRole('button', { name: 'Paula Gómez' }));
    await screen.findByLabelText('Nombre');

    await toggleActive(true);
    await save();

    expect(api.memberRequests).toEqual([{ method: 'PATCH', id: 'u-paula', body: { isActive: true } }]);
  });

  it('sin conexión al guardar conserva lo escrito y lo dice', async () => {
    await openMember('Lucía Vargas');
    await type('Nombre', 'Lucía V');
    api.offline = true;

    await save();

    expect(await screen.findByText(OFFLINE_MESSAGE, {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByLabelText('Nombre').props.value).toBe('Lucía V');
  });
});
