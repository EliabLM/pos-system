import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { clearNotice } from '@/features/expenses/notice';
import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, PASSWORD, supplier } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

async function openSuppliers() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Más, tab/ }));
  await fireEvent.press(await screen.findByRole('button', { name: /^Configuración,/ }));
  await fireEvent.press(await screen.findByRole('button', { name: /^Proveedores,/ }));
  await screen.findByRole('button', { name: /^Lácteos Pradera/ });
}

async function openDetail(name: string) {
  await openSuppliers();
  await fireEvent.press(screen.getByRole('button', { name: new RegExp(`^${name}`) }));
  await screen.findByRole('header', { name });
}

async function openNew() {
  await openSuppliers();
  await press('Nuevo');
  await screen.findByLabelText('Nombre');
}

async function openEdit(name: string) {
  await openDetail(name);
  await press('Editar');
  await screen.findByLabelText('Nombre');
}

const type = (label: string, value: string) => fireEvent.changeText(screen.getByLabelText(label), value);
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));
const toggle = (value: boolean) => fireEvent(screen.getByRole('switch', { name: 'Activo' }), 'valueChange', value);
const row = (name: string) => screen.queryByRole('button', { name: new RegExp(`^${name}`) });
const written = () => api.supplierRequests.map(({ method, id, body }) => ({ method, id, body }));

const SABANA = 'su-Distribuidora La Sabana';

beforeEach(async () => {
  api = fakeApi();
  api.suppliers = [
    supplier('Distribuidora La Sabana', {
      contactName: 'Ricardo Peña',
      email: 'pedidos@lasabana.test',
      phone: '601 744 2290',
      taxId: '900.318.442-1',
      address: 'Av. Américas #68-40',
      city: 'Bogotá',
      department: 'Cundinamarca',
    }),
    supplier('Lácteos Pradera Verde', { contactName: 'Óscar Gil', taxId: '900.774.019-8' }),
    supplier('Molinos del Sur', { isActive: false }),
  ];
  api.pageSize = 2;
  api.supplierStatistics.set(SABANA, {
    totalPurchases: 12,
    totalSpent: 6_184_200,
    averagePurchase: 515_350,
    lastPurchaseDate: new Date().toISOString(),
  });
  api.supplierPurchases.set(
    SABANA,
    (
      [
        ['C-0221', 'RECEIVED', 511_200],
        ['C-0214', 'PENDING', 488_000],
        ['C-0203', 'CANCELLED', 612_400],
        ['C-0190', 'RECEIVED', 205_000],
        ['C-0180', 'RECEIVED', 100_000],
        ['C-0170', 'RECEIVED', 90_000],
      ] as const
    ).map(([purchaseNumber, status, total]) => ({
      id: purchaseNumber,
      purchaseNumber,
      status,
      total,
      purchaseDate: new Date(Date.now() - 9 * 86_400_000).toISOString(),
    })),
  );
  serveWith(api);
  clearNotice();
  await signOut();
  queryClient.clear();
});

describe('lista de proveedores', () => {
  it('Configuración la muestra con la cuenta de todos', async () => {
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app', { initialUrl: '/settings' });

    expect(await screen.findByRole('button', { name: 'Proveedores, A quién le compras, 3' })).toBeTruthy();
  });

  it('trae los activos de todas las páginas con su contacto y su NIT', async () => {
    await openSuppliers();

    expect(
      screen.getByRole('button', { name: 'Distribuidora La Sabana, Ricardo Peña · NIT 900.318.442-1' }),
    ).toBeTruthy();
    expect(row('Molinos del Sur')).toBeNull();
  });

  it('filtra por inactivos y por todos', async () => {
    await openSuppliers();

    await press('Inactivos');
    expect(screen.getByRole('button', { name: 'Molinos del Sur, Inactivo' })).toBeTruthy();
    expect(row('Lácteos Pradera')).toBeNull();

    await press('Todos');
    expect(row('Molinos del Sur')).toBeTruthy();
    expect(row('Lácteos Pradera')).toBeTruthy();
  });

  it.each(['sabana', 'ricardo', 'pedidos@', '744', '318.442'])(
    'busca «%s» en nombre, contacto, correo, teléfono y NIT',
    async (search) => {
      await openSuppliers();

      await type('Buscar por nombre', search);

      expect(row('Distribuidora La Sabana')).toBeTruthy();
      expect(row('Lácteos Pradera')).toBeNull();
    },
  );

  it('dice cuando la búsqueda no encuentra nada', async () => {
    await openSuppliers();

    await type('Buscar por nombre', 'zzz');

    expect(screen.getByText('Ningún resultado para «zzz».')).toBeTruthy();
  });
});

describe('detalle del proveedor', () => {
  it('muestra las cifras, las 5 compras más recientes y sus datos', async () => {
    await openDetail('Distribuidora La Sabana');

    expect(await screen.findByLabelText('Total compras: 12')).toBeTruthy();
    expect(screen.getByLabelText(/^Total gastado: .*6\.184\.200/)).toBeTruthy();
    expect(screen.getByLabelText(/^Compra promedio: .*515\.350/)).toBeTruthy();
    expect(screen.getByLabelText(/^Última compra: hace/)).toBeTruthy();
    expect(await screen.findByLabelText(/^Compra C-0221, Recibido, .*511\.200, hace 9 días/)).toBeTruthy();
    expect(screen.getByLabelText(/^Compra C-0214, Pendiente,/)).toBeTruthy();
    expect(screen.getByLabelText(/^Compra C-0203, Cancelado,/)).toBeTruthy();
    expect(screen.getByLabelText(/^Compra C-0180,/)).toBeTruthy();
    expect(screen.queryByLabelText(/^Compra C-0170,/)).toBeNull();
    expect(screen.getByText('Ricardo Peña')).toBeTruthy();
    expect(screen.getByText('900.318.442-1')).toBeTruthy();
    expect(screen.getByText('pedidos@lasabana.test')).toBeTruthy();
    expect(screen.getByText('601 744 2290')).toBeTruthy();
    expect(screen.getByText('Av. Américas #68-40, Bogotá, Cundinamarca')).toBeTruthy();
    expect(screen.getByText('Creado')).toBeTruthy();
    expect(screen.getByText('Última actualización')).toBeTruthy();
  });

  it('dice cuando no tiene contacto ni compras', async () => {
    api.suppliers = [supplier('Lácteos Pradera Verde')];
    await openDetail('Lácteos Pradera Verde');

    expect(await screen.findByText('No hay compras registradas')).toBeTruthy();
    expect(screen.getByText('Sin contacto registrado')).toBeTruthy();
    expect(screen.getByLabelText('Última compra: Sin compras')).toBeTruthy();
  });

  it('avisa si no puede leer las cifras y las vuelve a pedir', async () => {
    api.failSupplierHistory = true;
    await openDetail('Distribuidora La Sabana');
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Reintentar' })).toHaveLength(2));

    api.failSupplierHistory = false;
    for (const retry of screen.getAllByRole('button', { name: 'Reintentar' })) await fireEvent.press(retry);

    expect(await screen.findByLabelText('Total compras: 12')).toBeTruthy();
    expect(await screen.findByLabelText(/^Compra C-0221,/)).toBeTruthy();
  });

  it('desactiva tras confirmar y luego activa', async () => {
    await openDetail('Distribuidora La Sabana');

    await press('Desactivar proveedor');
    expect(
      screen.getByText(
        '¿Estás seguro de desactivar a Distribuidora La Sabana? No saldrá al crear compras; sus compras anteriores se conservan.',
      ),
    ).toBeTruthy();
    expect(written()).toEqual([]);
    await press('Aceptar');

    expect(await screen.findByText('Proveedor desactivado exitosamente')).toBeTruthy();
    expect(await screen.findByText('Inactivo')).toBeTruthy();
    expect(written()).toEqual([{ method: 'PATCH', id: SABANA, body: { isActive: false } }]);

    await press('Activar proveedor');
    await press('Aceptar');

    expect(await screen.findByText('Proveedor activado exitosamente')).toBeTruthy();
    expect(written()[1]).toEqual({ method: 'PATCH', id: SABANA, body: { isActive: true } });
  });

  it('elimina tras confirmar y vuelve a la lista', async () => {
    await openDetail('Distribuidora La Sabana');

    await press('Eliminar proveedor');
    expect(
      screen.getByText('¿Estás seguro de eliminar a Distribuidora La Sabana? Esta acción no se puede deshacer.'),
    ).toBeTruthy();
    await press('Sí, eliminar');

    expect(await screen.findByText('Proveedor eliminado exitosamente')).toBeTruthy();
    expect(screen).toHavePathname('/settings/suppliers');
    await waitFor(() => expect(row('Distribuidora La Sabana')).toBeNull());
    expect(written()).toEqual([{ method: 'DELETE', id: SABANA, body: null }]);
  });

  it('con compras no se elimina y ofrece desactivarlo', async () => {
    api.suppliersWithPurchases.set(SABANA, 12);
    await openDetail('Distribuidora La Sabana');

    await press('Eliminar proveedor');
    await press('Sí, eliminar');

    expect(
      await screen.findByText(
        'No se puede eliminar el proveedor porque tiene compras o saldos iniciales registrados. Desactívalo en su lugar.',
      ),
    ).toBeTruthy();
    await press('Desactivar en su lugar');

    expect(await screen.findByText('Proveedor desactivado exitosamente')).toBeTruthy();
    expect(written()[1]).toEqual({ method: 'PATCH', id: SABANA, body: { isActive: false } });
  });
});

describe('formulario de proveedor', () => {
  it('pide el nombre y un email válido antes de enviar', async () => {
    await openNew();

    await type('Email', 'pedidos@');
    await press('Crear proveedor');

    expect(screen.getByText('Revisa los campos marcados.')).toBeTruthy();
    expect(screen.getByText('Nombre es requerido')).toBeTruthy();
    expect(screen.getByText('Email inválido')).toBeTruthy();
    expect(written()).toEqual([]);
  });

  it('crea el proveedor con lo escrito, vuelve a la lista y refresca el selector de compras', async () => {
    await openNew();
    queryClient.setQueryData(['suppliers', ''], []);

    await type('Nombre', '  Granja Alta S.A.S. ');
    await type('Nombre de contacto', 'Liliana Mora');
    await type('NIT', '901.207.556-3');
    await press('Crear proveedor');

    expect(await screen.findByText('Proveedor creado exitosamente')).toBeTruthy();
    expect(screen).toHavePathname('/settings/suppliers');
    expect(await screen.findByRole('button', { name: /^Granja Alta S\.A\.S\., Liliana Mora/ })).toBeTruthy();
    expect(written()).toEqual([
      {
        method: 'POST',
        id: null,
        body: {
          name: 'Granja Alta S.A.S.',
          contactName: 'Liliana Mora',
          email: null,
          phone: null,
          taxId: '901.207.556-3',
          address: null,
          city: null,
          department: null,
          isActive: true,
        },
      },
    ]);
    expect(queryClient.getQueryState(['suppliers', ''])?.isInvalidated).toBe(true);
  });

  it('muestra el NIT repetido sin perder lo escrito', async () => {
    await openNew();

    await type('Nombre', 'Otro');
    await type('NIT', '900.774.019-8');
    await press('Crear proveedor');

    expect(await screen.findByText('Ya existe un proveedor con ese NIT/RUC')).toBeTruthy();
    expect(screen.getByDisplayValue('Otro')).toBeTruthy();
    await type('NIT', '900');
    expect(screen.queryByText('Ya existe un proveedor con ese NIT/RUC')).toBeNull();
  });

  it('edita el proveedor y vuelve a su detalle', async () => {
    await openEdit('Distribuidora La Sabana');

    await type('Teléfono', '');
    await toggle(false);
    await press('Guardar cambios');

    expect(await screen.findByText('Proveedor actualizado exitosamente')).toBeTruthy();
    expect(screen).toHavePathname(`/settings/suppliers/${SABANA}`);
    expect(await screen.findByText('Inactivo')).toBeTruthy();
    expect(written()[0]).toMatchObject({ method: 'PATCH', id: SABANA, body: { phone: null, isActive: false } });
  });

  it('elimina desde la edición y vuelve a la lista', async () => {
    await openEdit('Distribuidora La Sabana');

    await press('Eliminar proveedor');
    await press('Sí, eliminar');

    expect(await screen.findByText('Proveedor eliminado exitosamente')).toBeTruthy();
    expect(screen).toHavePathname('/settings/suppliers');
  });
});

describe('administrador', () => {
  it.each([
    '/settings/suppliers',
    '/settings/suppliers/new',
    `/settings/suppliers/${encodeURIComponent(SABANA)}`,
    `/settings/suppliers/${encodeURIComponent(SABANA)}/edit`,
  ])('que llega a %s vuelve a Inicio sin pedir proveedores', async (initialUrl) => {
    api.role = 'ADMIN';
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app', { initialUrl });

    await waitFor(() => expect(screen).toHavePathname('/'));
    expect(api.supplierQueries).toEqual([]);
    expect(api.supplierReads).toEqual([]);
  });
});
