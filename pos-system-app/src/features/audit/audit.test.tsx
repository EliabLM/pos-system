import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { auditLog, fakeApi, member, ME, PASSWORD, sale } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

async function openMore() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Más, tab/ }));
}

async function openAudit() {
  await openMore();
  await fireEvent.press(await screen.findByRole('button', { name: /^Bitácora del negocio/ }));
}

const row = (label: string | RegExp) => screen.findByRole('button', { name: label });
const lastQuery = () => Object.fromEntries(api.auditQueries.at(-1) ?? []);
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

async function applyFilters(choose: () => Promise<void> | void) {
  await fireEvent.press(await screen.findByRole('button', { name: /^Filtros/ }));
  await choose();
  await fireEvent.press(screen.getByRole('button', { name: 'Aplicar' }));
}

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('Bitácora en la app: quién la ve', () => {
  it('el propietario la abre desde Más', async () => {
    api.auditLogs = [auditLog('a1')];

    await openAudit();

    expect(await row(/^Venta registrada/)).toBeTruthy();
  });

  it('el administrador no ve la entrada en Más', async () => {
    api.role = 'ADMIN';

    await openMore();

    expect(await screen.findByRole('button', { name: /^Mi perfil/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Bitácora del negocio/ })).toBeNull();
  });

  it('el administrador que llega a la ruta no ve nada ni pide registros', async () => {
    api.role = 'ADMIN';
    api.auditLogs = [auditLog('a1')];
    await signIn(ME.user.email, PASSWORD);

    await renderRouter('./src/app', { initialUrl: '/audit' });

    await waitFor(() => expect(screen.queryByText('Venta registrada')).toBeNull());
    expect(screen.queryByRole('button', { name: /^Filtros/ })).toBeNull();
    expect(api.auditQueries).toEqual([]);
  });
});

describe('lista de la Bitácora', () => {
  it('agrupa por día, con Hoy y Ayer, y cada fila dice hora, quién, qué y sobre qué', async () => {
    api.auditLogs = [
      auditLog('a1', { createdAt: daysAgo(0) }),
      auditLog('a2', {
        createdAt: daysAgo(1),
        event: 'product.updated',
        eventLabel: 'Producto editado',
        theme: 'CATALOG',
        themeLabel: 'Catálogo',
        description: 'Ron añejo: precio de venta $ 10.000 → $ 12.000',
        user: { id: 'u2', name: 'Luis Administrador' },
        channel: 'WEB',
      }),
      auditLog('a3', { createdAt: '2026-11-03T15:30:00.000Z' }),
    ];

    await openAudit();

    expect(await screen.findByRole('header', { name: 'Hoy' })).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Ayer' })).toBeTruthy();
    expect(screen.getByRole('header', { name: /martes, 3 de noviembre de 2026/i })).toBeTruthy();
    const yesterday = within(await row(/^Producto editado/));
    expect(yesterday.getByText('Luis Administrador')).toBeTruthy();
    expect(yesterday.getByText('Catálogo')).toBeTruthy();
    expect(yesterday.getByText('Ron añejo: precio de venta $ 10.000 → $ 12.000')).toBeTruthy();
    expect(within((await screen.findAllByRole('button', { name: /^Venta registrada/ }))[0]!).getByText(/\d:\d\d/)).toBeTruthy();
  });

  it('dice quién cuando fue un asistente, una persona que ya no existe o alguien sin sesión', async () => {
    api.auditLogs = [
      auditLog('a1', {
        eventLabel: 'Venta registrada',
        channel: 'ASSISTANT',
        assistant: { name: 'Claude', domain: 'claude.ai' },
      }),
      auditLog('a2', { eventLabel: 'Turno abierto', user: null }),
      auditLog('a3', { event: 'auth.login_failed', eventLabel: 'Intento fallido de entrar', user: null }),
    ];

    await openAudit();

    expect(await screen.findByText('Ana Propietaria · Asistente (Claude, claude.ai)')).toBeTruthy();
    expect(screen.getByText('Persona eliminada')).toBeTruthy();
    expect(screen.getByText('Alguien sin sesión')).toBeTruthy();
  });

  it('un registro que no se reconoce se lee «Hizo un cambio» y un dato personal sale sin asteriscos', async () => {
    api.auditLogs = [
      auditLog('a1', { event: null, eventLabel: null, theme: null, themeLabel: null, description: '' }),
      auditLog('a2', {
        event: 'seller.updated',
        eventLabel: 'Vendedor editado',
        theme: 'CATALOG',
        themeLabel: 'Catálogo',
        description: 'Dato personal: nombre cambiado',
      }),
    ];

    await openAudit();

    expect(await row(/^Hizo un cambio/)).toBeTruthy();
    expect(screen.getByText('Dato personal: nombre cambiado')).toBeTruthy();
    expect(screen.queryByText(/\*\*\*/)).toBeNull();
  });

  it('«Cargar más» trae las siguientes por el cursor y desaparece al final', async () => {
    api.pageSize = 2;
    api.auditLogs = [
      auditLog('a1', { eventLabel: 'Primera' }),
      auditLog('a2', { eventLabel: 'Segunda' }),
      auditLog('a3', { eventLabel: 'Tercera' }),
    ];

    await openAudit();
    await row(/^Segunda/);
    expect(screen.queryByRole('button', { name: /^Tercera/ })).toBeNull();

    await fireEvent.press(await screen.findByRole('button', { name: 'Cargar más' }));

    expect(await row(/^Tercera/)).toBeTruthy();
    expect(lastQuery().cursor).toBe('2');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Cargar más' })).toBeNull());
  });

  it('sin registros lo dice, y con filtros dice que no hay con esos filtros', async () => {
    await openAudit();
    expect(await screen.findByText('Todavía no hay registros en la Bitácora')).toBeTruthy();

    await applyFilters(() => fireEvent.press(screen.getByRole('radio', { name: 'Caja' })));

    expect(await screen.findByText('No hay registros con estos filtros')).toBeTruthy();
  });

  it('si falla, lo dice y deja reintentar', async () => {
    api.failAudit = true;
    api.auditLogs = [auditLog('a1')];
    await openAudit();
    expect(await screen.findByRole('alert')).toBeTruthy();

    api.failAudit = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await row(/^Venta registrada/)).toBeTruthy();
  });
});

describe('filtros de la Bitácora', () => {
  beforeEach(() => {
    api.members = [
      member('u1', 'Ana Propietaria', { role: 'OWNER' }),
      member('u2', 'Luis Administrador'),
      member('u3', 'Marta Retirada', { status: 'DELETED' }),
    ];
    api.auditLogs = [
      auditLog('a1', { eventLabel: 'Venta de Ana', createdAt: '2026-12-19T15:00:00.000Z' }),
      auditLog('a2', {
        eventLabel: 'Venta de Luis',
        createdAt: '2026-12-18T15:00:00.000Z',
        user: { id: 'u2', name: 'Luis Administrador' },
      }),
      auditLog('a3', {
        eventLabel: 'Turno de Luis',
        createdAt: '2026-12-10T15:00:00.000Z',
        theme: 'CASH',
        themeLabel: 'Caja',
        user: { id: 'u2', name: 'Luis Administrador' },
      }),
      auditLog('a4', { eventLabel: 'Turno del asistente', theme: 'CASH', themeLabel: 'Caja', channel: 'ASSISTANT', assistant: { name: 'Claude', domain: 'claude.ai' }, createdAt: '2026-12-17T15:00:00.000Z' }),
    ];
  });

  it('por sobre qué, con los ocho temas', async () => {
    await openAudit();
    await row(/^Venta de Ana/);
    await fireEvent.press(screen.getByRole('button', { name: /^Filtros/ }));

    for (const theme of ['Ventas', 'Caja', 'Inventario', 'Compras', 'Gastos', 'Catálogo', 'Usuarios', 'Negocio']) {
      expect(screen.getByRole('radio', { name: theme })).toBeTruthy();
    }
    await fireEvent.press(screen.getByRole('radio', { name: 'Caja' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Aplicar' }));

    expect(await row(/^Turno de Luis/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Venta de Ana/ })).toBeNull());
    expect(lastQuery().theme).toBe('CASH');
  });

  it('por quién: una persona, también una dada de baja, o el asistente', async () => {
    await openAudit();
    await row(/^Venta de Ana/);
    await applyFilters(async () => fireEvent.press(await screen.findByRole('radio', { name: 'Luis Administrador' })));

    await waitFor(() => expect(lastQuery().userId).toBe('u2'));
    expect(lastQuery().channel).toBeUndefined();
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Venta de Ana/ })).toBeNull());

    await fireEvent.press(screen.getByRole('button', { name: /^Filtros/ }));
    expect(await screen.findByRole('radio', { name: 'Marta Retirada (dado de baja)' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: 'El asistente' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Aplicar' }));

    expect(await row(/^Turno del asistente/)).toBeTruthy();
    expect(lastQuery().channel).toBe('ASSISTANT');
    expect(lastQuery().userId).toBeUndefined();
  });

  it('por fechas en días de Colombia', async () => {
    await openAudit();
    await row(/^Venta de Ana/);
    await applyFilters(async () => {
      await fireEvent.changeText(screen.getByLabelText('Desde'), '15/12/2026');
      await fireEvent.changeText(screen.getByLabelText('Hasta'), '18/12/2026');
    });

    await waitFor(() => expect(lastQuery()).toMatchObject({ from: '2026-12-15', to: '2026-12-18' }));
    expect(await row(/^Venta de Luis/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Venta de Ana/ })).toBeNull());
    expect(screen.queryByRole('button', { name: /^Turno de Luis/ })).toBeNull();
  });

  it('funcionan juntos y «Quitar filtros» los limpia', async () => {
    await openAudit();
    await row(/^Venta de Ana/);
    await applyFilters(async () => {
      await fireEvent.press(screen.getByRole('radio', { name: 'Caja' }));
      await fireEvent.press(await screen.findByRole('radio', { name: 'Luis Administrador' }));
      await fireEvent.changeText(screen.getByLabelText('Desde'), '01/12/2026');
      await fireEvent.changeText(screen.getByLabelText('Hasta'), '19/12/2026');
    });

    await waitFor(() =>
      expect(lastQuery()).toMatchObject({ theme: 'CASH', userId: 'u2', from: '2026-12-01', to: '2026-12-19' }),
    );
    expect(await row(/^Turno de Luis/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Turno del asistente/ })).toBeNull());
    expect(screen.getByRole('button', { name: 'Filtros (3)' })).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: /^Filtros/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Quitar filtros' }));

    expect(await row(/^Venta de Ana/)).toBeTruthy();
    expect(lastQuery().theme).toBeUndefined();
    expect(lastQuery().userId).toBeUndefined();
    expect(lastQuery().from).toBeUndefined();
  });

  it('una fecha mal escrita o al revés no se aplica', async () => {
    await openAudit();
    await row(/^Venta de Ana/);
    const before = api.auditQueries.length;
    await fireEvent.press(screen.getByRole('button', { name: /^Filtros/ }));

    await fireEvent.changeText(screen.getByLabelText('Desde'), '31/02/2026');
    expect(screen.getByText('Escribe la fecha como DD/MM/AAAA')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Aplicar' }));

    await fireEvent.changeText(screen.getByLabelText('Desde'), '19/12/2026');
    await fireEvent.changeText(screen.getByLabelText('Hasta'), '10/12/2026');
    expect(screen.getByText('«Desde» no puede ser después de «Hasta»')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Aplicar' }));

    expect(api.auditQueries.length).toBe(before);
  });
});

describe('detalle de un registro', () => {
  it('muestra el antes y el después de cada campo que cambió', async () => {
    api.auditLogs = [
      auditLog('a1', {
        event: 'product.updated',
        eventLabel: 'Producto editado',
        theme: 'CATALOG',
        themeLabel: 'Catálogo',
        description: 'Ron añejo: precio de venta $ 10.000 → $ 12.000',
        changes: [
          { field: 'salePrice', label: 'Precio de venta', before: '$ 10.000', after: '$ 12.000' },
          { field: 'categoryId', label: 'Categoría', before: null, after: 'Licores' },
        ],
      }),
    ];

    await openAudit();
    await fireEvent.press(await row(/^Producto editado/));

    expect(await screen.findByRole('header', { name: 'Producto editado' })).toBeTruthy();
    expect(screen.getByText('Qué cambió')).toBeTruthy();
    const price = within(screen.getByLabelText('Precio de venta'));
    expect(price.getByText('$ 10.000')).toBeTruthy();
    expect(price.getByText('$ 12.000')).toBeTruthy();
    const category = within(screen.getByLabelText('Categoría'));
    expect(category.getByText('—')).toBeTruthy();
    expect(category.getByText('Licores')).toBeTruthy();
    expect(screen.getByText('Ana Propietaria')).toBeTruthy();
    expect(screen.getByText('Catálogo')).toBeTruthy();
    expect(api.auditDetailReads).toEqual(['a1']);
  });

  it('un alta muestra los datos guardados, sin antes ni después', async () => {
    api.auditLogs = [
      auditLog('a1', { eventLabel: 'Categoría creada', changes: [{ field: 'name', label: 'Nombre', before: null, after: 'Bebidas' }] }),
      auditLog('a2', { eventLabel: 'Categoría borrada', changes: [{ field: 'name', label: 'Nombre', before: 'Gaseosas', after: null }] }),
    ];
    await openAudit();

    await fireEvent.press(await row(/^Categoría creada/));
    expect(await screen.findByText('Datos guardados')).toBeTruthy();
    expect(within(screen.getByLabelText('Nombre')).getByText('Bebidas')).toBeTruthy();
    expect(screen.queryByText('Antes')).toBeNull();
  });

  it('un borrado dice los datos que tenía', async () => {
    api.auditLogs = [
      auditLog('a2', { eventLabel: 'Categoría borrada', changes: [{ field: 'name', label: 'Nombre', before: 'Gaseosas', after: null }] }),
    ];
    await openAudit();

    await fireEvent.press(await row(/^Categoría borrada/));

    expect(await screen.findByText('Datos que tenía')).toBeTruthy();
    expect(within(screen.getByLabelText('Nombre')).getByText('Gaseosas')).toBeTruthy();
  });

  it('un dato personal se lee «Dato personal» y un registro sin cambios guardados lo dice', async () => {
    api.auditLogs = [
      auditLog('a1', {
        eventLabel: 'Vendedor editado',
        changes: [{ field: 'name', label: 'Nombre', before: 'Dato personal', after: 'Dato personal' }],
      }),
      auditLog('a2', { event: null, eventLabel: null, theme: null, themeLabel: null, description: '', changes: [] }),
    ];
    await openAudit();

    await fireEvent.press(await row(/^Vendedor editado/));
    expect(await screen.findAllByText('Dato personal')).toHaveLength(2);
    expect(screen.queryByText(/\*\*\*/)).toBeNull();
  });

  it('un registro desconocido se lee «Hizo un cambio» y dice que no guardó datos', async () => {
    api.auditLogs = [auditLog('a2', { event: null, eventLabel: null, theme: null, themeLabel: null, description: '', changes: [] })];
    await openAudit();

    await fireEvent.press(await row(/^Hizo un cambio/));

    expect(await screen.findByRole('header', { name: 'Hizo un cambio' })).toBeTruthy();
    expect(screen.getByText('Este registro no guardó datos de lo que cambió.')).toBeTruthy();
  });

  it('el enlace abre la venta; sin enlace no hay botón', async () => {
    api.sales = [sale('A-000001')];
    api.auditLogs = [
      auditLog('a1', { eventLabel: 'Venta registrada', link: { type: 'sale', id: api.sales[0]!.id, label: 'A-000001' } }),
      auditLog('a2', { eventLabel: 'Producto borrado', link: null }),
    ];
    await openAudit();

    await fireEvent.press(await row(/^Producto borrado/));
    await screen.findByRole('header', { name: 'Producto borrado' });
    expect(screen.queryByRole('button', { name: /^Ver (la venta|el producto|la compra)/ })).toBeNull();
  });

  it('el enlace de una venta abre su pantalla', async () => {
    api.sales = [sale('A-000001')];
    api.auditLogs = [
      auditLog('a1', { eventLabel: 'Venta registrada', link: { type: 'sale', id: api.sales[0]!.id, label: 'A-000001' } }),
    ];
    await openAudit();
    await fireEvent.press(await row(/^Venta registrada/));

    await fireEvent.press(await screen.findByRole('button', { name: 'Ver la venta A-000001' }));

    expect(await screen.findByText(/A-000001/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ver la venta A-000001' })).toBeNull();
  });

  it.each([
    ['product', 'Ver el producto Ron añejo'],
    ['purchase', 'Ver la compra C-000001'],
  ] as const)('el enlace de %s se llama «%s»', async (type, name) => {
    api.auditLogs = [
      auditLog('a1', {
        eventLabel: 'Algo',
        link: { type, id: 'x1', label: type === 'product' ? 'Ron añejo' : 'C-000001' },
      }),
    ];
    await openAudit();

    await fireEvent.press(await row(/^Algo/));

    expect(await screen.findByRole('button', { name })).toBeTruthy();
  });
});
