import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import * as ImagePicker from 'expo-image-picker';

import { queryClient, signIn, signOut } from '@/features/session/app-session';
import { OFFLINE_MESSAGE } from '@/features/session/sign-in-error';
import { serveWith } from '../../../test/screens';
import { detail, fakeApi, ME, PASSWORD, product } from '../../../test/stubs/fake-api';

// The phone's camera and gallery: each test says what they answer.
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));
// A file of the phone; here its content is its own address.
jest.mock('expo-file-system', () => ({
  File: class extends Blob {
    constructor(uri: string) {
      super([uri], { type: 'image/jpeg' });
    }
  },
}));

// The phone's resizer: records what it was asked and answers a file of that size.
const mockResizes: { uri: string; width?: number; height?: number; format?: string }[] = [];
let mockResizerFails = false;
jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { WEBP: 'webp' },
  ImageManipulator: {
    manipulate: (uri: string) => ({
      resize: (size: { width?: number; height?: number }) => ({
        renderAsync: async () => {
          if (mockResizerFails) throw new Error('no memory');
          return {
            saveAsync: async ({ format }: { format: string }) => {
              mockResizes.push({ uri, ...size, format });
              return { uri: 'file:///reducida.webp' };
            },
          };
        },
      }),
    }),
  },
}));

const camera = jest.mocked(ImagePicker.launchCameraAsync);
const library = jest.mocked(ImagePicker.launchImageLibraryAsync);
const cameraPermission = jest.mocked(ImagePicker.requestCameraPermissionsAsync);

const picked = (uri: string, width = 800, height = 600) => ({
  canceled: false as const,
  assets: [{ uri, width, height }],
});
const permission = (granted: boolean) =>
  ({ granted }) as unknown as Awaited<ReturnType<typeof ImagePicker.requestCameraPermissionsAsync>>;

let api: ReturnType<typeof fakeApi>;

const ARROZ = detail('Arroz', { salePrice: 2400, costPrice: 1800 });

/** Signed in, on the detail of Arroz opened from the list. */
async function openArroz() {
  api.products = [product('Arroz', { salePrice: 2400 })];
  api.details.set(ARROZ.id, ARROZ);
  await signIn(ME.user.email, PASSWORD);
  await renderRouter('./src/app', { initialUrl: '/products' });
  await fireEvent.press(await screen.findByLabelText(/^Arroz(,|$)/));
  await screen.findByText('Precio de venta');
}

const press = async (name: string) => fireEvent.press(await screen.findByRole('button', { name }));

/** What the photo on screen is loaded from. */
const photoShown = () => JSON.stringify(screen.getByLabelText('Foto de Arroz').props.source);

beforeEach(async () => {
  for (const mock of [camera, library, cameraPermission]) mock.mockReset();
  mockResizes.length = 0;
  mockResizerFails = false;
  cameraPermission.mockResolvedValue(permission(true));
  api = fakeApi();
  serveWith(api);
  await signOut();
  queryClient.clear();
});

describe('editar el precio', () => {
  it('el propietario guarda un precio nuevo y lo ve en el detalle y en la lista', async () => {
    await openArroz();

    await press('Editar');
    await fireEvent.changeText(screen.getByLabelText('Nuevo precio de venta'), '3.100');
    await press('Guardar');

    expect(await screen.findByText(/3\.100/)).toBeTruthy();
    expect(screen.queryByLabelText('Nuevo precio de venta')).toBeNull();
    expect(api.productChanges).toEqual([{ id: ARROZ.id, body: { salePrice: 3100 } }]);

    await act(async () => router.back());
    await waitFor(() => expect(within(screen.getByLabelText('Arroz')).getByText(/3\.100/)).toBeTruthy());
  });
});

describe('errores al guardar el precio', () => {
  it('sin red lo dice y reintentar guarda', async () => {
    await openArroz();
    await press('Editar');
    await fireEvent.changeText(screen.getByLabelText('Nuevo precio de venta'), '3100');
    api.offline = true;
    await press('Guardar');

    expect(await screen.findByText(OFFLINE_MESSAGE)).toBeTruthy();

    api.offline = false;
    await press('Reintentar');

    expect(await screen.findByText(/3\.100/)).toBeTruthy();
    expect(screen.queryByText(OFFLINE_MESSAGE)).toBeNull();
  });

  it('un precio que no es un número mayor que cero no se envía', async () => {
    await openArroz();
    await press('Editar');
    await fireEvent.changeText(screen.getByLabelText('Nuevo precio de venta'), '0');
    await press('Guardar');

    expect(await screen.findByText('Escribe un precio mayor que cero')).toBeTruthy();
    expect(api.productChanges).toEqual([]);
  });

  it('cancelar deja el precio como estaba', async () => {
    await openArroz();
    await press('Editar');
    await fireEvent.changeText(screen.getByLabelText('Nuevo precio de venta'), '9999');
    await press('Cancelar');

    expect(screen.queryByLabelText('Nuevo precio de venta')).toBeNull();
    expect(screen.getByText(/2\.400/)).toBeTruthy();
    expect(api.productChanges).toEqual([]);
  });
});

describe('administrador', () => {
  it('no ve Editar ni Cambiar foto', async () => {
    api.role = 'ADMIN';
    await openArroz();

    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cambiar foto' })).toBeNull();
  });
});

describe('cambiar la foto', () => {
  it('de la galería: la sube, la asocia por su clave y la muestra', async () => {
    library.mockResolvedValue(picked('file:///galeria.jpg'));
    await openArroz();

    await press('Cambiar foto');
    await press('Elegir de la galería');

    expect(await screen.findByLabelText('Foto de Arroz')).toBeTruthy();
    expect(photoShown()).toContain('/api/v1/images/o1/products/foto-1.webp');
    expect(api.uploads).toEqual(['file:///galeria.jpg']);
    expect(api.productChanges).toEqual([{ id: ARROZ.id, body: { imageKey: 'o1/products/foto-1.webp' } }]);
  });
});

describe('foto con la cámara', () => {
  it('pide permiso, toma la foto, la sube y la muestra', async () => {
    camera.mockResolvedValue(picked('file:///camara.jpg'));
    await openArroz();

    await press('Cambiar foto');
    await press('Tomar foto');

    expect(await screen.findByLabelText('Foto de Arroz')).toBeTruthy();
    expect(cameraPermission).toHaveBeenCalled();
    expect(api.uploads).toEqual(['file:///camara.jpg']);
  });

  it('sin permiso de cámara dice cómo darlo y no la abre', async () => {
    cameraPermission.mockResolvedValue(permission(false));
    await openArroz();

    await press('Cambiar foto');
    await press('Tomar foto');

    expect(await screen.findByText(/no tiene permiso para usar la cámara/)).toBeTruthy();
    expect(camera).not.toHaveBeenCalled();
  });

  it('si la cámara no abre lo dice', async () => {
    camera.mockRejectedValue(new Error('no camera'));
    await openArroz();

    await press('Cambiar foto');
    await press('Tomar foto');

    expect(await screen.findByText('No se pudo abrir la cámara o la galería')).toBeTruthy();
  });

  it('salir de la cámara sin foto no sube nada', async () => {
    camera.mockResolvedValue({ canceled: true, assets: null });
    await openArroz();

    await press('Cambiar foto');
    await press('Tomar foto');
    await press('Cancelar');

    expect(screen.getByRole('button', { name: 'Cambiar foto' })).toBeTruthy();
    expect(api.uploads).toEqual([]);
  });
});

describe('fotos grandes', () => {
  const choose = async (width: number, height: number) => {
    library.mockResolvedValue(picked('file:///grande.jpg', width, height));
    await openArroz();
    await press('Cambiar foto');
    await press('Elegir de la galería');
  };

  it.each([
    ['apaisada (24,5 MP de un iPhone)', 5712, 4284, { width: 1600 }],
    ['vertical', 4284, 5712, { height: 1600 }],
  ])('una foto %s se reduce a 1600 px de lado mayor antes de subirla', async (_, width, height, size) => {
    await choose(width, height);

    expect(await screen.findByLabelText('Foto de Arroz')).toBeTruthy();
    expect(mockResizes).toEqual([{ uri: 'file:///grande.jpg', ...size, format: 'webp' }]);
    expect(api.uploads).toEqual(['file:///reducida.webp']);
  });

  it('una foto que ya cabe en 1600 px se sube como está', async () => {
    await choose(1600, 1200);

    expect(await screen.findByLabelText('Foto de Arroz')).toBeTruthy();
    expect(mockResizes).toEqual([]);
    expect(api.uploads).toEqual(['file:///grande.jpg']);
  });

  it('si el teléfono no puede reducirla lo dice y no sube nada', async () => {
    mockResizerFails = true;
    await choose(5712, 4284);

    expect(await screen.findByText('No se pudo preparar la foto. Intenta con otra')).toBeTruthy();
    expect(api.uploads).toEqual([]);
  });
});

describe('otra foto con la misma dirección', () => {
  it('después de guardar, se vuelve a subir', async () => {
    // The phone may hand over a new photo at the address of the previous one.
    library.mockResolvedValue(picked('file:///galeria.jpg'));
    await openArroz();
    await press('Cambiar foto');
    await press('Elegir de la galería');
    await screen.findByLabelText('Foto de Arroz');

    await press('Cambiar foto');
    await press('Elegir de la galería');

    await waitFor(() => expect(api.productChanges).toHaveLength(2));
    expect(api.uploads).toHaveLength(2);
    expect(api.productChanges[1]).toEqual({ id: ARROZ.id, body: { imageKey: 'o1/products/foto-2.webp' } });
  });
});

describe('subida que falla', () => {
  const choosePhoto = async () => {
    library.mockResolvedValue(picked('file:///galeria.jpg'));
    await press('Cambiar foto');
    await press('Elegir de la galería');
  };

  it('sin red lo dice, no cambia el producto y reintentar sube la misma foto', async () => {
    await openArroz();
    api.offlinePaths.add('/api/v1/images');
    await choosePhoto();

    expect(await screen.findByText(OFFLINE_MESSAGE)).toBeTruthy();
    expect(screen.getByLabelText('Arroz sin foto')).toBeTruthy();
    expect(api.productChanges).toEqual([]);

    api.offlinePaths.clear();
    await press('Reintentar');

    expect(await screen.findByLabelText('Foto de Arroz')).toBeTruthy();
    expect(screen.queryByText(OFFLINE_MESSAGE)).toBeNull();
    expect(api.uploads).toEqual(['file:///galeria.jpg']);
    // The photo was chosen once.
    expect(library).toHaveBeenCalledTimes(1);
  });

  it('si la foto subió pero no se guardó, reintentar no la sube otra vez', async () => {
    await openArroz();
    api.offlinePaths.add(`/api/v1/products/${ARROZ.id}`);
    await choosePhoto();

    expect(await screen.findByText(OFFLINE_MESSAGE)).toBeTruthy();
    expect(screen.getByLabelText('Arroz sin foto')).toBeTruthy();

    api.offlinePaths.clear();
    await press('Reintentar');

    expect(await screen.findByLabelText('Foto de Arroz')).toBeTruthy();
    expect(api.uploads).toHaveLength(1);
    expect(api.productChanges).toEqual([{ id: ARROZ.id, body: { imageKey: 'o1/products/foto-1.webp' } }]);
  });

  it.each([
    [403, 'Acción no autorizada'],
    [413, 'La imagen supera el máximo de 5 MB'],
    [415, 'Formato no permitido. Usa JPG, PNG o WebP'],
    [422, 'La imagen supera el máximo de 24 megapíxeles'],
  ])('si la API no acepta la foto (%i) dice por qué, sin ofrecer reintentar', async (status, detail) => {
    api.rejectUploads = { status, detail };
    await openArroz();
    await choosePhoto();

    expect(await screen.findByText(detail)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Cambiar foto' })).toBeTruthy();
    expect(api.productChanges).toEqual([]);
  });
});

describe('con mala señal', () => {
  it('si releer el producto falla, el detalle y la edición siguen en pantalla', async () => {
    await openArroz();
    await press('Editar');
    await fireEvent.changeText(screen.getByLabelText('Nuevo precio de venta'), '3100');

    // What happens on coming back to the app, as from the camera.
    api.failProducts = true;
    await act(async () => queryClient.refetchQueries({ queryKey: ['product'] }));

    expect(await screen.findByText('Error interno')).toBeTruthy();
    expect(screen.getByLabelText('Nuevo precio de venta').props.value).toBe('3100');
  });
});
