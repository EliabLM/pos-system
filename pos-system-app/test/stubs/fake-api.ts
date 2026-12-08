/** The part of pos-system-server the app talks to, with its cookie name. */
export function fakeApi() {
  const sessions = new Set<string>();
  const requests: string[] = [];
  let next = 0;
  const api = {
    /** `METHOD /path` of every request received. */
    requests,
    offline: false,
    /** What `/me` answers to a valid session. */
    meStatus: 200,
    /** Deletes every session, as signing the user out from the web does. */
    revokeAll: () => sessions.clear(),
    openSessions: () => sessions.size,
    fetch: async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const request = new Request(input, init);
      const { pathname } = new URL(request.url);
      requests.push(`${request.method} ${pathname}`);
      if (api.offline) throw new TypeError('Network request failed');

      const token = /pos-api\.session_token=([^;]+)/.exec(request.headers.get('cookie') ?? '')?.[1];
      const valid = token !== undefined && sessions.has(token);
      const cookie = (value: string, maxAge: number) => ({
        'set-cookie': `pos-api.session_token=${value}; Max-Age=${maxAge}; Path=/; HttpOnly`,
      });

      if (pathname === '/api/auth/sign-in/email') {
        const body = (await request.json()) as { email: string; password: string };
        if (body.email !== ME.user.email || body.password !== PASSWORD) {
          return Response.json(
            { code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password' },
            { status: 401 },
          );
        }
        const created = `token-${++next}`;
        sessions.add(created);
        return Response.json({ token: created }, { headers: cookie(created, 604800) });
      }
      if (pathname === '/api/auth/sign-out') {
        if (token) sessions.delete(token);
        return Response.json({ success: true }, { headers: cookie('', 0) });
      }
      if (pathname === '/api/auth/get-session') {
        return valid
          ? Response.json({ session: { id: token }, user: ME.user }, { headers: cookie(token, 604800) })
          : Response.json(null);
      }
      if (pathname === '/api/v1/me') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.meStatus !== 200) return problem(api.meStatus, 'No tienes acceso a ninguna organización');
        return Response.json(ME);
      }
      return problem(404, 'La ruta no existe');
    },
  };
  return api;
}

const problem = (status: number, detail: string) =>
  Response.json({ type: 'about:blank', title: detail, status, detail }, { status });

export const PASSWORD = 'Clave-de-prueba-1';

export const ME = {
  user: { id: 'u1', name: 'Ana Propietaria', email: 'ana@pos.test' },
  organization: { id: 'o1', name: 'Tienda Ana' },
  role: 'OWNER' as const,
  store: null,
};

/** The four methods of expo-secure-store that the session needs, in memory. */
export function memoryStorage() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    getItemAsync: async (key: string) => items.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => void items.set(key, value),
  };
}
