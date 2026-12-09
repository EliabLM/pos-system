import type { Product, ProductDetail } from '@pos/dto-types';

/** The part of pos-system-server the app talks to, with its cookie name. */
export function fakeApi() {
  const sessions = new Set<string>();
  const requests: string[] = [];
  let next = 0;
  const api = {
    /** `METHOD /path` of every request received. */
    requests,
    /** Query of every `/products` request received. */
    productQueries: [] as URLSearchParams[],
    offline: false,
    /** What `/me` answers to a valid session. */
    meStatus: 200,
    /** The catalogue of the organization, already in the API's order. */
    products: [] as Product[],
    /** The detail of each product by id; the API answers 404 for the rest. */
    details: new Map<string, ProductDetail>(),
    /** Answers every `/products` request with a server error. */
    failProducts: false,
    /** Most products per page, whatever `limit` asks: a page may bring fewer. */
    pageSize: 20,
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
      const detailId = /^\/api\/v1\/products\/([^/]+)$/.exec(pathname)?.[1];
      if (detailId) {
        if (!valid) return problem(401, 'No autenticado');
        if (api.failProducts) return problem(500, 'Error interno');
        const found = api.details.get(decodeURIComponent(detailId));
        return found ? Response.json(found) : problem(404, 'No existe ese producto');
      }
      if (pathname === '/api/v1/products') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.failProducts) return problem(500, 'Error interno');
        const query = new URL(request.url).searchParams;
        api.productQueries.push(query);
        const search = query.get('search')?.toLowerCase() ?? '';
        const found = api.products.filter((item) =>
          [item.name, item.sku, item.barcode].some((field) => field?.toLowerCase().includes(search)),
        );
        // The cursor of the fake is the position where the next page starts.
        const start = Number(query.get('cursor') ?? 0);
        const end = start + Math.min(Number(query.get('limit') ?? 20), api.pageSize);
        return Response.json({
          data: found.slice(start, end),
          pageInfo: { nextCursor: end < found.length ? String(end) : null },
        });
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

/** A product as the API lists it, for an administrator (no cost). */
export const product = (name: string, fields: Partial<Product> = {}): Product => ({
  id: `p-${name}`,
  name,
  sku: null,
  barcode: null,
  salePrice: 2500,
  currentStock: 10,
  minStock: 2,
  isActive: true,
  imageUrl: null,
  ...fields,
});

/** The detail of a product as the API gives it; `costPrice` only when given (an owner). */
export const detail = (name: string, fields: Partial<ProductDetail> = {}): ProductDetail => ({
  ...product(name),
  description: null,
  category: null,
  brand: null,
  unitMeasure: null,
  ...fields,
});
