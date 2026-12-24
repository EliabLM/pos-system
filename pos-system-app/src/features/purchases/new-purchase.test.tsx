import { beforeEach, describe, expect, it } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';

import { dayKey } from '@/features/audit/format';
import { typedDay } from '@/features/expenses/format';
import { clearNotice } from '@/features/expenses/notice';
import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';
import { watchLeaveWarning } from '../../../test/leaving';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, PASSWORD, product, supplier, taxon, unitTaxon } from '../../../test/stubs/fake-api';

let api: ReturnType<typeof fakeApi>;

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const type = async (label: string, text: string) => fireEvent.changeText(await screen.findByLabelText(label), text);

async function openNewPurchase() {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: '/purchases' });
  await press('Nueva compra');
  await screen.findByLabelText('Fecha de compra');
}

async function pickSupplier(name = 'Distribuidora Sur') {
  await press(/^Proveedor: /);
  await press(new RegExp(`^Elegir ${name}`));
}

async function addProduct(name: string) {
  await press('Agregar producto');
  await press(new RegExp(`^Elegir ${name}`));
}

async function fill() {
  await openNewPurchase();
  await pickSupplier();
  await addProduct('Arroz');
  await type('Cantidad de Arroz', '24');
}

beforeEach(async () => {
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
  clearNotice();
  api.suppliers = [
    supplier('Distribuidora Sur', { email: 'ventas@sur.test', taxId: '900111222' }),
    supplier('Granja Alta'),
  ];
  api.categories = [taxon('Granos')];
  api.brands = [taxon('Del Campo')];
  api.unitMeasures = [unitTaxon('Unidad', 'und')];
  api.products = [
    product('Arroz', { sku: 'ARR-500', costPrice: 2450, currentStock: 3 }),
    product('Panela', { costPrice: 1800, currentStock: 0 }),
  ];
});

const KEY = expect.stringMatching(/^[0-9a-f-]{36}$/);

describe('nueva compra', () => {
  it('arma la compra con el costo del producto, suma el total y la guarda pendiente', async () => {
    await openNewPurchase();
    expect(screen.getByLabelText('Fecha de compra').props.value).toBe(typedDay(dayKey(new Date())));
    expect(screen.getByText('No hay productos agregados')).toBeTruthy();

    await pickSupplier();
    await addProduct('Arroz');
    expect(screen.getByLabelText('Precio unitario de Arroz').props.value).toBe('2.450');
    expect(screen.getByLabelText('Cantidad de Arroz').props.value).toBe('1');
    await press('Sumar uno a Arroz');
    await press('Sumar uno a Arroz');
    await press('Restar uno a Arroz');
    expect(screen.getByLabelText('Cantidad de Arroz').props.value).toBe('2');
    await addProduct('Panela');
    await type('Cantidad de Panela', '10');
    await type('Precio unitario de Panela', '2.000');
    expect(screen.getByLabelText(/^Total: \$\s?24\.900$/)).toBeTruthy();
    expect(screen.getByLabelText(/^Subtotal de Panela: \$\s?20\.000$/)).toBeTruthy();
    await type('Notas adicionales (opcional)', 'Pedido de la semana');
    await press('Guardar pendiente');

    expect(await screen.findByText('Compra creada exitosamente')).toBeTruthy();
    expect(await screen.findByRole('button', { name: /Distribuidora Sur, \$\s?24\.900/ })).toBeTruthy();
    expect(api.purchaseRequests).toEqual([
      {
        key: KEY,
        body: {
          supplierId: 'su-Distribuidora Sur',
          notes: 'Pedido de la semana',
          items: [
            { productId: 'p-Arroz', quantity: 2, unitCost: 2450 },
            { productId: 'p-Panela', quantity: 10, unitCost: 2000 },
          ],
        },
      },
    ]);
    expect(api.receiveRequests).toEqual([]);
  });

  it('«Guardar y recibir» la crea y abre «Recibir» para decir cómo se paga, sin recibirla todavía', async () => {
    await fill();

    await press('Guardar y recibir');

    expect(await screen.findByRole('header', { name: 'Recibir COMP-20261221-0001' })).toBeTruthy();
    expect(api.purchaseRequests).toHaveLength(1);
    expect(api.receiveRequests).toEqual([]);
    expect(api.purchases[0]?.status).toBe('PENDING');

    fireEvent.press(await screen.findByRole('radio', { name: /^Queda debiendo/ }));
    await press('Recibir compra');
    await press('Listo');

    expect(await screen.findByLabelText('Estado: Con saldo')).toBeTruthy();
    expect(api.receiveRequests).toEqual([{ id: 'pu-COMP-20261221-0001', key: KEY, body: null }]);
    expect(api.purchases[0]?.status).toBe('RECEIVED');
  });

  it('«Cancelar» en «Recibir» deja la compra pendiente', async () => {
    await fill();
    await press('Guardar y recibir');
    await screen.findByRole('header', { name: 'Recibir COMP-20261221-0001' });

    await press('Cancelar');

    expect(await screen.findByLabelText('Estado: Pendiente')).toBeTruthy();
    expect(api.receiveRequests).toEqual([]);
  });

  it('sin proveedor ni productos marca qué falta y no envía nada', async () => {
    await openNewPurchase();

    await press('Guardar y recibir');

    expect(screen.getByText('Para guardar, escoge el proveedor y agrega al menos un producto.')).toBeTruthy();
    expect(screen.getByText('Debes seleccionar un proveedor')).toBeTruthy();
    expect(screen.getByText('Debes agregar al menos un producto a la compra')).toBeTruthy();
    expect(api.purchaseRequests).toEqual([]);
  });

  it('no deja una fecha futura, una cantidad vacía ni un precio mal escrito', async () => {
    await fill();
    await type('Fecha de compra', '01/01/2099');
    await type('Cantidad de Arroz', '');
    await type('Precio unitario de Arroz', '1,2,3');

    await press('Guardar pendiente');

    expect(screen.getByText('La fecha no puede ser futura')).toBeTruthy();
    expect(screen.getByText('La cantidad debe ser mayor a 0')).toBeTruthy();
    expect(screen.getByText('Revisa el precio')).toBeTruthy();
    expect(api.purchaseRequests).toEqual([]);
  });

  it('con una fecha pasada la envía con el día de Colombia', async () => {
    await fill();
    await type('Fecha de compra', '05/12/2026');

    await press('Guardar pendiente');

    await screen.findByText('Compra creada exitosamente');
    expect(api.purchaseRequests[0]?.body.purchaseDate).toBe('2026-12-05T12:00:00-05:00');
  });

  it('el proveedor se busca y se puede cambiar; un producto ya agregado no se repite', async () => {
    await openNewPurchase();
    await press(/^Proveedor: /);
    await type('Buscar proveedor', '900111');
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Elegir Granja Alta/ })).toBeNull());
    await press(/^Elegir Distribuidora Sur/);
    await addProduct('Arroz');

    await press('Agregar producto');
    const again = await screen.findByRole('button', { name: /^Elegir Arroz, ARR-500 · costo \$\s?2\.450, Agregado/ });
    await fireEvent.press(again);

    expect(screen.getAllByLabelText('Cantidad de Arroz')).toHaveLength(1);
  });

  it('desde el selector se crea un producto y se vuelve a la compra sin perder lo escrito', async () => {
    await fill();

    await press('Agregar producto');
    await press('Crear producto');
    await screen.findByLabelText('Nombre del producto');
    await type('Nombre del producto', 'Lentejas');
    for (const [field, option] of [['Categoría', 'Granos'], ['Marca', 'Del Campo'], ['Unidad de medida', 'Unidad (und)']]) {
      await press(new RegExp(`^${field}:`));
      await fireEvent.press(await screen.findByRole('radio', { name: option }));
    }
    for (const [field, value] of [['Costo promedio', '900'], ['Precio de venta', '1.500'], ['Stock actual', '0'], ['Stock mínimo', '1']]) {
      await type(field as string, value as string);
    }
    await press('Crear producto');

    expect(await screen.findByText('Producto creado. Ya está disponible en el buscador.')).toBeTruthy();
    expect(screen.getByLabelText('Cantidad de Arroz').props.value).toBe('24');
  });

  it('se puede quitar un producto', async () => {
    await fill();

    await press('Quitar Arroz');

    expect(screen.getByText('No hay productos agregados')).toBeTruthy();
    expect(screen.getByLabelText(/^Total: \$\s?0$/)).toBeTruthy();
  });

  it('si la API la rechaza, muestra el motivo y conserva lo escrito', async () => {
    await fill();
    api.suppliers = [];

    await press('Guardar pendiente');

    expect(
      await screen.findByText(/No se pudo guardar la compra\. El proveedor especificado no existe\. Lo que escribiste sigue aquí/),
    ).toBeTruthy();
    expect(screen.getByLabelText('Cantidad de Arroz').props.value).toBe('24');
  });

  it('si no se sabe si se guardó, bloquea lo escrito, avisa al salir y reintentar no la crea dos veces', async () => {
    const warning = watchLeaveWarning();
    await fill();
    api.dropNextPurchaseAnswer = true;

    await press('Guardar pendiente');

    expect(await screen.findByText(new RegExp(OFFLINE_MESSAGE))).toBeTruthy();
    expect(screen.queryByText(/No se pudo guardar la compra/)).toBeNull();
    expect(screen.getByText(/No sabemos si se guardó/)).toBeTruthy();
    expect(screen.getByLabelText('Cantidad de Arroz').props.editable).toBe(false);
    await act(async () => router.back());
    expect(warning.times()).toBe(1);
    await warning.choose('Quedarme');

    api.offline = false;
    await press('Reintentar');

    expect(await screen.findByText('Compra creada exitosamente')).toBeTruthy();
    expect(api.purchaseRequests).toHaveLength(2);
    expect(api.purchaseRequests[1]?.key).toBe(api.purchaseRequests[0]?.key);
    expect(api.purchases).toHaveLength(1);
  });
});

describe('crear un proveedor desde la compra', () => {
  async function openSupplierForm() {
    await press(/^Proveedor: /);
    await press('Crear proveedor');
    await screen.findByRole('header', { name: 'Crear proveedor' });
  }

  async function filledPurchase() {
    await openNewPurchase();
    await addProduct('Arroz');
    await type('Cantidad de Arroz', '24');
    await type('Precio unitario de Arroz', '2.100');
    await openSupplierForm();
  }

  const purchaseKept = () => {
    expect(screen.getByLabelText('Cantidad de Arroz').props.value).toBe('24');
    expect(screen.getByLabelText('Precio unitario de Arroz').props.value).toBe('2.100');
  };

  it('el selector lo ofrece, también cuando la búsqueda no encuentra nada', async () => {
    await openNewPurchase();
    await press(/^Proveedor: /);
    expect(await screen.findByRole('button', { name: 'Crear proveedor' })).toBeTruthy();

    await type('Buscar proveedor', 'nadie');

    expect(await screen.findByText('No se encontraron proveedores')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Crear proveedor' })).toBeTruthy();
  });

  it('al guardar queda elegido y la compra conserva productos, cantidades y costos', async () => {
    await filledPurchase();
    await type('Nombre', 'Lácteos del Valle');
    await type('NIT', '901555333-1');

    await press('Crear proveedor');

    expect(await screen.findByRole('button', { name: 'Proveedor: Lácteos del Valle' })).toBeTruthy();
    expect(screen.getByText('Proveedor creado correctamente')).toBeTruthy();
    purchaseKept();
    expect(api.supplierRequests).toEqual([
      {
        method: 'POST',
        id: null,
        body: {
          name: 'Lácteos del Valle',
          contactName: null,
          email: null,
          phone: null,
          taxId: '901555333-1',
          address: null,
          city: null,
          department: null,
          isActive: true,
        },
      },
    ]);
  });

  it('cancelar vuelve al selector sin perder la compra', async () => {
    await filledPurchase();
    await type('Nombre', 'Lácteos del Valle');

    await press('Cancelar');

    expect(await screen.findByLabelText('Buscar proveedor')).toBeTruthy();
    purchaseKept();
    expect(api.supplierRequests).toEqual([]);
  });

  it('un NIT repetido se dice en el formulario sin borrar lo escrito', async () => {
    await filledPurchase();
    await type('Nombre', 'Otra Sur');
    await type('NIT', '900111222');

    await press('Crear proveedor');

    expect(await screen.findByText(/Ya existe un proveedor con ese NIT\/RUC/)).toBeTruthy();
    expect(screen.getByLabelText('Nombre').props.value).toBe('Otra Sur');
    expect(screen.getByLabelText('NIT').props.value).toBe('900111222');
    purchaseKept();
  });

  it('valida como la alta corta de la web y no envía nada', async () => {
    await openNewPurchase();
    await openSupplierForm();
    await type('Nombre', 'A');
    await type('Email', 'sin-arroba');
    await type('Teléfono', '123');
    await type('NIT', '12');

    await press('Crear proveedor');

    expect(screen.getByText('El nombre debe tener al menos 2 caracteres')).toBeTruthy();
    expect(screen.getByText('Email inválido')).toBeTruthy();
    expect(screen.getByText('El teléfono debe tener al menos 7 caracteres')).toBeTruthy();
    expect(screen.getByText('El NIT/ID Fiscal debe tener al menos 5 caracteres')).toBeTruthy();
    expect(api.supplierRequests).toEqual([]);
  });
});
