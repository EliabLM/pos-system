import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeApi, ME, memoryStorage, PASSWORD } from '../../../test/stubs/fake-api';
import { createSession } from './session';

let api: ReturnType<typeof fakeApi>;
let storage: ReturnType<typeof memoryStorage>;
let onExpired: ReturnType<typeof vi.fn<() => void>>;

/** What a start of the app builds: only `storage` survives a restart. */
const openApp = () => createSession({ apiUrl: 'https://api.pos.test', storage, onExpired });

const stored = () => [...storage.items.values()].join('');

beforeEach(() => {
  api = fakeApi();
  storage = memoryStorage();
  onExpired = vi.fn<() => void>();
  vi.stubGlobal('fetch', api.fetch);
});
afterEach(() => vi.unstubAllGlobals());

describe('guardar la sesión', () => {
  it('iniciar sesión la guarda y permite ver quién soy', async () => {
    const session = openApp();

    await expect(session.signIn(' Ana@POS.test ', PASSWORD)).resolves.toBeNull();

    expect(stored()).toContain('token-1');
    await expect(session.loadMe()).resolves.toEqual(ME);
  });
});

describe('sobrevivir a cerrar la app', () => {
  it('al abrirla de nuevo sigue la sesión', async () => {
    await openApp().signIn(ME.user.email, PASSWORD);

    await expect(openApp().loadMe()).resolves.toEqual(ME);
  });

  it('sin sesión guardada no pregunta nada a la API', async () => {
    await expect(openApp().loadMe()).resolves.toBeNull();

    expect(api.requests).toEqual([]);
  });

  // The API renews the session in the database when /me reads it, but only
  // /api/auth hands the new expiry to the phone.
  it('renueva la cookie guardada antes de preguntar quién soy', async () => {
    const session = openApp();
    await session.signIn(ME.user.email, PASSWORD);
    api.requests.length = 0;

    await session.loadMe();

    expect(api.requests).toEqual(['GET /api/auth/get-session', 'GET /api/v1/me']);
  });
});

describe('borrar la sesión', () => {
  it('cerrar sesión la borra del teléfono y de la API', async () => {
    const session = openApp();
    await session.signIn(ME.user.email, PASSWORD);

    await session.signOut();

    expect(stored()).not.toContain('token-1');
    expect(api.openSessions()).toBe(0);
    await expect(openApp().loadMe()).resolves.toBeNull();
  });

  it('sin conexión también la borra del teléfono', async () => {
    const session = openApp();
    await session.signIn(ME.user.email, PASSWORD);
    api.offline = true;

    await expect(session.signOut()).resolves.toBeUndefined();

    expect(stored()).not.toContain('token-1');
  });
});

describe('un 401 vuelve al inicio de sesión', () => {
  it('una sesión revocada se borra del teléfono y avisa', async () => {
    const session = openApp();
    await session.signIn(ME.user.email, PASSWORD);
    api.revokeAll();

    await expect(session.loadMe()).resolves.toBeNull();

    expect(stored()).not.toContain('token-1');
    expect(onExpired).toHaveBeenCalled();
  });

  it('cualquier otro fallo conserva la sesión', async () => {
    const session = openApp();
    await session.signIn(ME.user.email, PASSWORD);

    api.meStatus = 403;
    await expect(session.loadMe()).rejects.toThrow('No tienes acceso a ninguna organización');
    api.offline = true;
    await expect(session.loadMe()).rejects.toThrow('Network request failed');

    expect(stored()).toContain('token-1');
    expect(onExpired).not.toHaveBeenCalled();
  });
});

describe('cuando no puede iniciar sesión', () => {
  it('con una contraseña equivocada dice que los datos no son válidos', async () => {
    await expect(openApp().signIn(ME.user.email, 'otra-clave')).resolves.toBe(
      'Correo electrónico o contraseña inválidos',
    );
    expect(stored()).not.toContain('token');
  });

  it.each([
    [429, 'Too many requests. Please try again later.', 'Demasiados intentos de inicio de sesión. Espera un minuto e inténtalo de nuevo'],
    [403, 'Su cuenta ha sido desactivada. Por favor contacte a soporte', 'Su cuenta ha sido desactivada. Por favor contacte a soporte'],
    [500, 'Internal Server Error', 'No se pudo iniciar sesión. Inténtalo más tarde'],
  ])('ante un %i muestra un mensaje en español', async (status, message, shown) => {
    vi.stubGlobal('fetch', async () => Response.json({ message }, { status }));

    await expect(openApp().signIn(ME.user.email, PASSWORD)).resolves.toBe(shown);
  });

  it('sin conexión lo dice', async () => {
    api.offline = true;

    await expect(openApp().signIn(ME.user.email, PASSWORD)).resolves.toBe(
      'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo',
    );
  });
});
