import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';
import { watchLeaveWarning } from '../../../test/leaving';
import { serveWith } from '../../../test/screens';
import { fakeApi, ME, PASSWORD, product, detail, taxon, unitTaxon, openShift } from '../../../test/stubs/fake-api';

jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));
jest.mock('expo-file-system', () => ({
  File: class extends Blob {
    constructor(uri: string) {
      super([uri], { type: 'image/jpeg' });
    }
  },
}));
jest.mock('expo-image-manipulator', () => ({ SaveFormat: { WEBP: 'webp' }, ImageManipulator: {} }));

const library = jest.mocked(ImagePicker.launchImageLibraryAsync);

let api: ReturnType<typeof fakeApi>;

async function openApp(initialUrl = '/products') {
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl });
}

async function openForm() {
  await openApp();
  await fireEvent.press(await screen.findByRole('button', { name: 'Nuevo producto' }));
  await screen.findByRole('button', { name: 'Crear producto' });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Crear producto' })).toBeEnabled());
}

const press = async (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));
const type = async (label: string, value: string) => fireEvent.changeText(screen.getByLabelText(label), value);

async function choose(field: string, option: string) {
  await press(new RegExp(`^${field}:`));
  await fireEvent.press(await screen.findByRole('radio', { name: option }));
}

async function fillRequired() {
  await type('Nombre del producto', 'Lentejas 500 g');
  await choose('Categoría', 'Granos');
  await choose('Marca', 'Del Campo');
  await choose('Unidad de medida', 'Unidad (und)');
  await type('Costo promedio', '3.100');
  await type('Precio de venta', '4.200');
  await type('Stock actual', '40');
  await type('Stock mínimo', '10');
}

const save = () => press('Crear producto');

beforeEach(async () => {
  jest.clearAllMocks();
  api = fakeApi();
  api.categories = [taxon('Granos')];
  api.brands = [taxon('Del Campo')];
  api.unitMeasures = [unitTaxon('Unidad', 'und')];
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('crear un producto', () => {
  it('el propietario lo crea con los campos de la web y lo ve en su detalle', async () => {
    await openForm();
    await fillRequired();
    await type('Código de barras', '7701234500087');
    await type('SKU', 'LEN-500');
    await type('Descripción', 'Bolsa de 500 g');
    await save();

    expect(await screen.findByText('Bolsa de 500 g')).toBeTruthy();
    expect(api.productRequests).toEqual([
      {
        key: null,
        body: {
          name: 'Lentejas 500 g',
          categoryId: 't-Granos',
          brandId: 't-Del Campo',
          unitMeasureId: 't-Unidad',
          barcode: '7701234500087',
          sku: 'LEN-500',
          description: 'Bolsa de 500 g',
          costPrice: 3100,
          salePrice: 4200,
          currentStock: 40,
          minStock: 10,
        },
      },
    ]);
  });

  it('aparece de inmediato en la lista de productos y al vender', async () => {
    api.currentShift = openShift('Caja 1');
    await openForm();
    await fillRequired();
    await save();
    await screen.findByRole('button', { name: 'Cambiar foto' });
    await act(async () => router.back());

    expect(await screen.findByText('Lentejas 500 g')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /^Vender, tab/ }));

    await fireEvent.changeText(await screen.findByLabelText('Buscar producto'), 'Lent');
    expect(await screen.findByRole('button', { name: 'Agregar Lentejas 500 g' })).toBeTruthy();
  });

  it('muestra el margen mientras se escribe y avisa si es menor del 20 %', async () => {
    await openForm();
    await type('Costo promedio', '3.100');
    await type('Precio de venta', '4.200');

    expect(screen.getByText('35,5 %')).toBeTruthy();
    expect(screen.getByText(/1\.100/)).toBeTruthy();
    expect(screen.queryByText(/El margen de ganancia es bajo/)).toBeNull();

    await type('Precio de venta', '3.400');

    expect(screen.getByText('9,7 %')).toBeTruthy();
    expect(screen.getByText(/El margen de ganancia es bajo \(menos del 20%\)/)).toBeTruthy();
  });
});

describe('precio bajo el costo', () => {
  const warning = () => screen.queryByText(/Precio bajo el costo\./);

  it('avisa la pérdida por unidad si el precio es menor que el costo y deja crear', async () => {
    await openForm();
    await fillRequired();
    await type('Costo promedio', '9.120');
    await type('Precio de venta', '8.750');

    expect(warning()).toBeTruthy();
    expect(screen.getByText(/Esto resultará en pérdidas: \$\s?370 por unidad/)).toBeTruthy();
    expect(screen.getByText(/Puedes guardarlo así si lo haces a propósito \(liquidar, promoción\)/)).toBeTruthy();

    await save();
    await screen.findByRole('button', { name: 'Cambiar foto' });
    expect(api.productRequests[0]?.body).toMatchObject({ costPrice: 9120, salePrice: 8750 });
  });

  it('avisa también si se escribe a mano un costo mayor que el precio, y se va al corregir', async () => {
    await openForm();
    await type('Precio de venta', '4.200');
    expect(warning()).toBeNull();

    await type('Costo promedio', '5.000');
    expect(warning()).toBeTruthy();
    expect(screen.getByText(/\$\s?800 por unidad/)).toBeTruthy();

    await type('Costo promedio', '4.000');
    expect(warning()).toBeNull();
  });

  it('no avisa con el precio igual al costo ni con el costo en 0', async () => {
    await openForm();
    await type('Costo promedio', '4.200');
    await type('Precio de venta', '4.200');
    expect(warning()).toBeNull();

    await type('Costo promedio', '0');
    await type('Precio de venta', '100');
    expect(warning()).toBeNull();
  });

  it('el administrador no llega al formulario y no ve el aviso', async () => {
    api.role = 'ADMIN';
    await openApp('/products/new');

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Crear producto' })).toBeNull());
    expect(warning()).toBeNull();
  });
});

describe('validaciones', () => {
  it('marca todos los campos obligatorios y no envía nada', async () => {
    await openForm();
    await save();

    for (const message of [
      'Revisa los campos marcados.',
      'El nombre es requerido',
      'La categoría es requerida',
      'La marca es requerida',
      'La unidad de medida es requerida',
      'El costo es requerido',
      'El precio de venta es requerido',
      'El stock actual es requerido',
      'El stock mínimo es requerido',
    ]) {
      expect(screen.getByText(message)).toBeTruthy();
    }
    expect(api.productRequests).toEqual([]);
  });

  it('pide un nombre de 3 letras, montos positivos y stocks enteros', async () => {
    await openForm();
    await fillRequired();
    await type('Nombre del producto', 'Le');
    await type('Costo promedio', '0');
    await type('Precio de venta', 'abc');
    await type('Stock actual', '-1');
    await type('Stock mínimo', '2,5');
    await save();

    expect(screen.getByText('Debe ingresar mínimo 3 caracteres')).toBeTruthy();
    expect(screen.getByText('Solo se permite ingresar números positivos')).toBeTruthy();
    expect(screen.getByText('Debe ingresar un valor válido')).toBeTruthy();
    expect(screen.getByText('El valor mínimo permitido es 0')).toBeTruthy();
    expect(screen.getByText('Solo se permite ingresar números enteros')).toBeTruthy();
    expect(api.productRequests).toEqual([]);
  });

  it.each([
    ['Código de barras', 'barcode', 'Ya existe un producto con ese código de barras en la organización'],
    ['SKU', 'sku', 'Ya existe un producto con ese SKU en la organización'],
  ])('si el %s ya existe lo dice y conserva lo escrito', async (label, field, message) => {
    api.details.set('p-viejo', detail('Viejo', { id: 'p-viejo', [field]: 'REPETIDO' }));
    await openForm();
    await fillRequired();
    await type(label, 'REPETIDO');
    await save();

    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.getByDisplayValue('Lentejas 500 g')).toBeTruthy();

    await type(label, 'OTRO');
    expect(screen.queryByText(message)).toBeNull();
    await save();

    expect(await screen.findByRole('button', { name: 'Cambiar foto' })).toBeTruthy();
    expect(api.productRequests).toHaveLength(2);
  });
});

describe('sin saber si se guardó', () => {
  it('conserva lo escrito y reintentar lo guarda', async () => {
    await openForm();
    await fillRequired();
    api.offline = true;
    await save();

    expect(await screen.findByText(new RegExp(OFFLINE_MESSAGE))).toBeTruthy();
    expect(screen.getByText(/No sabemos si se guardó/)).toBeTruthy();
    expect(screen.getByDisplayValue('Lentejas 500 g')).toBeTruthy();
    expect(screen.getByText(/sin SKU ni código de barras podría quedar repetido/)).toBeTruthy();

    api.offline = false;
    await press('Reintentar');

    expect(await screen.findByRole('button', { name: 'Cambiar foto' })).toBeTruthy();
    expect(api.productRequests).toHaveLength(1);
  });

  it('el aviso y la confirmación al salir siguen aunque edites, hasta que la API responda', async () => {
    const warning = watchLeaveWarning();
    await openForm();
    await fillRequired();
    api.offline = true;
    await save();
    await screen.findByText(/No sabemos si se guardó/);

    await type('Nombre del producto', 'Lentejas 1 kg');
    await type('SKU', 'LEN-1000');

    expect(screen.getByText(/podría quedar repetido/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
    await act(async () => router.back());
    expect(warning.times()).toBe(1);
    await warning.choose('Quedarme');
    expect(screen.getByDisplayValue('Lentejas 1 kg')).toBeTruthy();
  });

  it.each([403, 429])('un %i al reintentar no aclara si el primer envío se guardó', async (status) => {
    await openForm();
    await fillRequired();
    api.offline = true;
    await save();
    await screen.findByText(/No sabemos si se guardó/);

    api.offline = false;
    api.refuseNextProduct = status;
    await press('Reintentar');

    expect(await screen.findByText(/No se pudo crear el producto/)).toBeTruthy();
    expect(screen.getByText(/No sabemos si se guardó/)).toBeTruthy();
  });

  it('un rechazo de la API aclara la duda y ya se puede salir', async () => {
    const warning = watchLeaveWarning();
    api.details.set('p-viejo', detail('Viejo', { id: 'p-viejo', sku: 'REPETIDO' }));
    await openForm();
    await fillRequired();
    await type('SKU', 'REPETIDO');
    api.offline = true;
    await save();
    await screen.findByText(/No sabemos si se guardó/);

    api.offline = false;
    await press('Reintentar');
    await screen.findByText('Ya existe un producto con ese SKU en la organización');

    expect(screen.queryByText(/No sabemos si se guardó/)).toBeNull();
    await act(async () => router.back());
    expect(warning.times()).toBe(0);
  });

  it('si el intento sí se había guardado, el código repetido lo explica', async () => {
    await openForm();
    await fillRequired();
    await type('SKU', 'LEN-500');
    api.dropNextProductAnswer = true;
    await save();
    await screen.findByText(/No sabemos si se guardó/);
    expect(screen.queryByText(/podría quedar repetido/)).toBeNull();

    api.offline = false;
    await press('Reintentar');

    expect(await screen.findByText('Ya existe un producto con ese SKU en la organización')).toBeTruthy();
    expect(screen.getByText(/Puede que el intento anterior sí se haya guardado/)).toBeTruthy();
  });
});

describe('foto', () => {
  it('la sube antes de crear y queda en el producto', async () => {
    library.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///galeria.jpg', width: 800, height: 600 }] });
    await openForm();
    await fillRequired();
    await press(/^Agregar foto/);
    await press('Elegir de la galería');
    expect(await screen.findByLabelText('Foto escogida')).toBeTruthy();
    expect(api.uploads).toEqual([]);

    await save();

    expect(await screen.findByLabelText('Foto de Lentejas 500 g')).toBeTruthy();
    expect(api.uploads).toEqual(['file:///galeria.jpg']);
    expect(api.productRequests[0]?.body.imageKey).toBe('o1/products/foto-1.webp');
  });

  it('se puede quitar antes de guardar', async () => {
    library.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///galeria.jpg', width: 800, height: 600 }] });
    await openForm();
    await fillRequired();
    await press(/^Agregar foto/);
    await press('Elegir de la galería');
    await screen.findByLabelText('Foto escogida');
    await press('Quitar foto');
    await save();

    await screen.findByRole('button', { name: 'Cambiar foto' });
    expect(api.uploads).toEqual([]);
    expect(api.productRequests[0]?.body.imageKey).toBeUndefined();
  });
});

describe('atributos del giro', () => {
  it('una licorera pide grado y volumen', async () => {
    api.businessType = 'liquor_store';
    await openForm();
    await fillRequired();
    await save();

    expect(screen.getByText('El grado alcohólico es obligatorio para licoreras')).toBeTruthy();
    expect(screen.getByText('El volumen es obligatorio para licoreras')).toBeTruthy();

    await type('Grado alcohólico (%)', '4,5');
    await type('Volumen (ml)', '330');
    await save();

    await screen.findByRole('button', { name: 'Cambiar foto' });
    expect(api.productRequests[0]?.body).toMatchObject({ alcoholGrade: 4.5, volume: 330 });
  });

  it('una zapatería puede anotar talla, color y modelo', async () => {
    api.businessType = 'shoe_store';
    await openForm();
    await fillRequired();
    await type('Talla', '38');
    await type('Color', 'Negro');
    await type('Modelo', 'Clásico');
    await save();

    await screen.findByRole('button', { name: 'Cambiar foto' });
    expect(api.productRequests[0]?.body).toMatchObject({ size: '38', color: 'Negro', model: 'Clásico' });
  });
});

describe('administrador', () => {
  it('no ve Nuevo', async () => {
    api.role = 'ADMIN';
    api.products = [product('Arroz')];
    await openApp();

    expect(await screen.findByText('Arroz')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Nuevo producto' })).toBeNull();
  });

  it('abrir la pantalla directamente lo saca de ella', async () => {
    api.role = 'ADMIN';
    await openApp('/products/new');

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Crear producto' })).toBeNull());
  });
});
