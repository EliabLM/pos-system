import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { clearNotice } from '@/features/expenses/notice';
import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, PASSWORD, paymentMethod, shop, taxon, unitTaxon } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

async function openSection(title: string) {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: /^Más, tab/ }));
  await fireEvent.press(await screen.findByRole('button', { name: /^Configuración,/ }));
  await fireEvent.press(await screen.findByRole('button', { name: new RegExp(`^${title},`) }));
}

const type = (label: string, value: string) => fireEvent.changeText(screen.getByLabelText(label), value);
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));
const toggle = (value: boolean) => fireEvent(screen.getByRole('switch', { name: 'Activo' }), 'valueChange', value);
const row = (name: string) => screen.queryByRole('button', { name: new RegExp(`^${name}`) });

async function openItem(name: string) {
  await fireEvent.press(await screen.findByRole('button', { name: new RegExp(`^${name}`) }));
  await screen.findByLabelText('Nombre');
}

async function openNew() {
  await fireEvent.press(await screen.findByRole('button', { name: 'Nuevo' }));
  await screen.findByLabelText('Nombre');
}

const invalidated = (queryKeys: unknown[][]) =>
  queryKeys.map((queryKey) => queryClient.getQueryState(queryKey)?.isInvalidated);

const watch = (queryKeys: unknown[][]) => queryKeys.forEach((queryKey) => queryClient.setQueryData(queryKey, []));

beforeEach(async () => {
  api = fakeApi();
  api.stores = [shop('Tienda Centro')];
  api.categories = [
    { ...taxon('Granos'), description: 'Arroz, fríjol, lenteja' },
    { ...taxon('Mecato'), isActive: false, description: null },
  ];
  api.brands = [{ ...taxon('Del Campo'), description: 'Granos' }];
  api.unitMeasures = [{ ...unitTaxon('Kilogramo', 'kg'), productCount: 18 }, { ...unitTaxon('Litro', 'L'), productCount: 1 }];
  api.paymentMethods = [paymentMethod('Efectivo', 'CASH'), paymentMethod('Billetera digital', 'OTHER')];
  serveWith(api);
  clearNotice();
  await signOut();
  queryClient.clear();
});

describe('Configuración', () => {
  it('lista las secciones en el orden de la web con su cuenta', async () => {
    await signIn(ME.user.email, PASSWORD);
    await renderRouter('./src/app', { initialUrl: '/settings' });

    await screen.findByRole('button', { name: 'Métodos de pago, Con qué te pagan, 2' });
    expect(screen.getByRole('button', { name: 'Categorías, Grupos de productos, 2' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Marcas, Marca de cada producto, 1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Unidades de medida, Cómo se cuenta cada producto, 2' })).toBeTruthy();
    const titles = screen
      .getAllByRole('button', { name: /^(Tiendas|Categorías|Marcas|Unidades de medida|Métodos de pago),/ })
      .map((button) => String(button.props.accessibilityLabel).split(',')[0]);
    expect(titles).toEqual(['Tiendas', 'Categorías', 'Marcas', 'Unidades de medida', 'Métodos de pago']);
  });

  it.each(['categories', 'brands', 'unit-measures', 'payment-methods'])(
    'el administrador que llega a /settings/%s vuelve a Inicio',
    async (section) => {
      api.role = 'ADMIN';
      await signIn(ME.user.email, PASSWORD);
      await renderRouter('./src/app', { initialUrl: `/settings/${section}` });

      await waitFor(() => expect(screen).toHavePathname('/'));
    },
  );
});

describe.each([
  {
    title: 'Categorías',
    path: '/api/v1/categories',
    intro: 'Agrupan los productos en el catálogo, los filtros y los reportes.',
    listed: 'Granos, Arroz, fríjol, lenteja',
    item: 'Granos',
    fields: { Nombre: 'Lácteos', Descripción: 'Leche y quesos' },
    body: { name: 'Lácteos', description: 'Leche y quesos' },
    createButton: 'Crear categoría',
    deleteButton: 'Eliminar categoría',
    confirm: '¿Estás seguro de eliminar «Granos»? Deja de aparecer en las listas; lo que ya la usa la conserva.',
    created: 'Categoría creada exitosamente',
    updated: 'Categoría actualizada exitosamente',
    deleted: 'Categoría eliminada exitosamente',
    refreshed: [['categories'], ['product-form', 'categories'], ['products'], ['product', 'p-1'], ['reports']],
  },
  {
    title: 'Marcas',
    path: '/api/v1/brands',
    intro: 'La marca de cada producto, para buscar y filtrar.',
    listed: 'Del Campo, Granos',
    item: 'Del Campo',
    fields: { Nombre: 'Mar Azul', Descripción: '' },
    body: { name: 'Mar Azul', description: null },
    createButton: 'Crear marca',
    deleteButton: 'Eliminar marca',
    confirm: '¿Estás seguro de eliminar «Del Campo»? Deja de aparecer en las listas; lo que ya la usa la conserva.',
    created: 'Marca creada exitosamente',
    updated: 'Marca actualizada exitosamente',
    deleted: 'Marca eliminada exitosamente',
    refreshed: [['brands'], ['product-form', 'brands'], ['products'], ['product', 'p-1'], ['reports']],
  },
  {
    title: 'Unidades de medida',
    path: '/api/v1/unit-measures',
    intro: 'Cómo se cuenta cada producto al vender y en el stock.',
    listed: 'Kilogramo, kg · 18 productos',
    item: 'Kilogramo',
    fields: { Nombre: 'Paquete', Abreviación: 'paq' },
    body: { name: 'Paquete', abbreviation: 'paq' },
    createButton: 'Crear unidad',
    deleteButton: 'Eliminar unidad',
    confirm: '¿Estás seguro de eliminar «Kilogramo»? Deja de aparecer en las listas.',
    created: 'Unidad de medida creada exitosamente',
    updated: 'Unidad de medida actualizada exitosamente',
    deleted: 'Unidad de medida eliminada exitosamente',
    refreshed: [['unit-measures'], ['product-form', 'units'], ['products'], ['product', 'p-1']],
  },
  {
    title: 'Métodos de pago',
    path: '/api/v1/payment-methods',
    intro: 'Los medios con que te pagan. Los activos aparecen al vender.',
    listed: 'Billetera digital, Otro',
    item: 'Billetera digital',
    fields: { Nombre: 'Nequi' },
    body: { name: 'Nequi', type: 'TRANSFER' },
    createButton: 'Crear método de pago',
    deleteButton: 'Eliminar método de pago',
    confirm: '¿Estás seguro de eliminar «Billetera digital»? Deja de aparecer en las listas; lo que ya lo usa lo conserva.',
    created: 'Método de pago creado exitosamente',
    updated: 'Método de pago actualizado exitosamente',
    deleted: 'Método de pago eliminado exitosamente',
    refreshed: [['payment-methods'], ['sales'], ['shift'], ['reports'], ['dashboard']],
  },
])('$title', (section) => {
  async function chooseType() {
    if (section.title !== 'Métodos de pago') return;
    await press(/^Tipo de método de pago:/);
    await fireEvent.press(screen.getByRole('radio', { name: 'Transferencia' }));
  }

  it('lista con su descripción, crea y avisa', async () => {
    await openSection(section.title);
    expect(await screen.findByRole('button', { name: section.listed })).toBeTruthy();
    expect(screen.getByText(section.intro)).toBeTruthy();

    await openNew();
    for (const [label, value] of Object.entries(section.fields)) await type(label, value);
    await chooseType();
    await press(section.createButton);

    expect(await screen.findByText(section.created)).toBeTruthy();
    expect(await screen.findByRole('button', { name: new RegExp(`^${section.body.name}`) })).toBeTruthy();
    expect(api.catalogRequests).toEqual([
      { method: 'POST', path: section.path, body: { ...section.body, isActive: true } },
    ]);
  });

  it('edita, desactiva y reactiva', async () => {
    await openSection(section.title);
    await openItem(section.item);
    await type('Nombre', `${section.item} 2`);
    await toggle(false);
    await press('Guardar cambios');

    expect(await screen.findByText(section.updated)).toBeTruthy();
    await waitFor(() => expect(row(section.item)).toBeNull());
    await press('Inactivos');
    await openItem(`${section.item} 2`);
    await toggle(true);
    await press('Guardar cambios');

    await waitFor(() => expect(row(`${section.item} 2`)).toBeNull());
    await press('Activos');
    expect(row(`${section.item} 2`)).toBeTruthy();
  });

  it('elimina tras confirmar y refresca lo que la usa', async () => {
    await openSection(section.title);
    await openItem(section.item);
    watch(section.refreshed);

    await press(section.deleteButton);
    expect(screen.getByText(section.confirm)).toBeTruthy();
    await press('Sí, eliminar');

    expect(await screen.findByText(section.deleted)).toBeTruthy();
    await waitFor(() => expect(row(section.item)).toBeNull());
    expect(api.catalogRequests).toEqual([expect.objectContaining({ method: 'DELETE', body: null })]);
    expect(invalidated(section.refreshed)).toEqual(section.refreshed.map(() => true));
  });
});

describe('validaciones de la web', () => {
  it('la categoría pide 3 caracteres', async () => {
    await openSection('Categorías');
    await openNew();

    await type('Nombre', 'ab');
    await press('Crear categoría');

    expect(screen.getByText('Debe ingresar mínimo 3 caracteres')).toBeTruthy();
    expect(api.catalogRequests).toEqual([]);
  });

  it('la unidad pide 2 caracteres y una abreviación de hasta 10', async () => {
    await openSection('Unidades de medida');
    await openNew();

    await type('Nombre', 'K');
    await press('Crear unidad');
    expect(screen.getByText('Debe ingresar mínimo 2 caracteres')).toBeTruthy();
    expect(screen.getByText('La abreviación es requerida')).toBeTruthy();
    expect(screen.getByText('Se ve junto a la cantidad: 2 kg, 3 und.')).toBeTruthy();

    await type('Abreviación', 'abcdefghijk');
    expect(screen.getByText('Máximo 10 caracteres')).toBeTruthy();
    expect(api.catalogRequests).toEqual([]);
  });

  it('el método de pago pide el tipo', async () => {
    await openSection('Métodos de pago');
    await openNew();
    expect(screen.getByText('Aparece al vender')).toBeTruthy();

    await type('Nombre', 'Nequi');
    await press('Crear método de pago');
    expect(screen.getByText('El tipo de método de pago es requerido')).toBeTruthy();

    await press(/^Tipo de método de pago:/);
    expect(screen.getAllByRole('radio').map((option) => option.props.accessibilityLabel)).toEqual([
      'Tarjeta',
      'Efectivo',
      'Cheque',
      'Crédito',
      'Transferencia',
      'Otro',
    ]);
    expect(api.catalogRequests).toEqual([]);
  });

  it('una abreviación repetida se dice bajo la abreviación', async () => {
    await openSection('Unidades de medida');
    await openNew();

    await type('Nombre', 'Kilo');
    await type('Abreviación', 'kg');
    await press('Crear unidad');

    expect(await screen.findByText('Ya existe una unidad de medida con esta abreviación')).toBeTruthy();
    await type('Abreviación', 'kl');
    expect(screen.queryByText('Ya existe una unidad de medida con esta abreviación')).toBeNull();
  });
});

describe('unidad en uso', () => {
  it('no se elimina: lo dice y ofrece desactivarla', async () => {
    api.unitsInUse.set('t-Kilogramo', 18);
    await openSection('Unidades de medida');
    await openItem('Kilogramo');
    await press('Eliminar unidad');
    await press('Sí, eliminar');

    expect(
      await screen.findByText('No se puede eliminar la unidad de medida porque está siendo usada por 18 producto(s)'),
    ).toBeTruthy();
    await press('Desactivar en su lugar');

    expect(await screen.findByText('Unidad de medida actualizada exitosamente')).toBeTruthy();
    expect(api.catalogRequests.at(-1)).toEqual({
      method: 'PATCH',
      path: '/api/v1/unit-measures/t-Kilogramo',
      body: { isActive: false },
    });
  });
});
