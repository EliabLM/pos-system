import type {
  AssistantConnection,
  CancelSaleRequest,
  CashMovement,
  CreatePendingSaleRequest,
  CreateSaleRequest,
  Customer,
  CustomerBalance,
  CustomerDetail,
  DashboardKpis,
  DashboardStockAlerts,
  PaymentMethod,
  PendingSale,
  Product,
  ProductDetail,
  Purchase,
  PurchaseSummary,
  Sale,
  SalePaymentRequest,
  SaleSummary,
  Seller,
  Shift,
  ShiftCloseResult,
  ShiftHistoryItem,
  ShiftMovementRequest,
  ShiftOption,
  ShiftReport,
  StockEntryRequest,
  StockMovement,
  UpdateProductRequest,
} from '@pos/dto-types';

/** A category or a brand, as the API lists them. */
export interface Taxon {
  id: string;
  name: string;
  isActive: boolean;
}

export const taxon = (name: string): Taxon => ({ id: `t-${name}`, name, isActive: true });

/** The part of pos-system-server the app talks to, with its cookie name. */
export function fakeApi() {
  const sessions = new Set<string>();
  const requests: string[] = [];
  /** What each `Idempotency-Key` opened, to answer a retry the same. */
  const replies = new Map<string, { body: string; shift: Shift }>();
  /** The same for each retiro or ingreso. */
  const movementReplies = new Map<string, { body: string; movement: CashMovement }>();
  /** The same for each sale. */
  const saleReplies = new Map<string, { body: string; sale: Sale }>();
  /** The same for each annulment. */
  const cancelReplies = new Map<string, { body: string; sale: Sale }>();
  /** The same for each venta pendiente de aprobación and each withdrawal. */
  const pendingReplies = new Map<string, { body: string; pending: PendingSale }>();
  const withdrawReplies = new Map<string, PendingSale>();
  /** The same for each Entrada and Ajuste. */
  const stockReplies = new Map<string, { body: string; movements: StockMovement[] }>();
  /** The same for each reception of a compra. */
  const receiveReplies = new Map<string, Purchase>();
  /** The same for each abono. */
  const abonoReplies = new Map<string, { body: string; sale: Sale }>();
  let next = 0;
  const api = {
    /** `METHOD /path` of every request received. */
    requests,
    /** Query of every `/products` request received. */
    productQueries: [] as URLSearchParams[],
    offline: false,
    /** Paths that cannot be reached while the rest answers. */
    offlinePaths: new Set<string>(),
    /** What `/me` answers to a valid session. */
    meStatus: 200,
    /** The role of the person signed in. */
    role: 'OWNER' as 'OWNER' | 'ADMIN',
    /** The store of the person signed in, as `/me` says it: an owner has none. */
    store: null as { id: string; name: string } | null,
    /** The indicators of all stores, and those of one when the owner asks for it. */
    kpis: dashboardKpis(),
    kpisByStore: new Map<string, DashboardKpis>(),
    /** The alerts of `/dashboard/stock-alerts`, in the API's order, and those of one store. */
    stockAlerts: [] as StockAlert[],
    stockAlertsByStore: new Map<string, StockAlert[]>(),
    /** Answers every `/dashboard` request with a server error. */
    failDashboard: false,
    /** The shifts of other people still open or in closing, as `/shifts/unclosed` lists them. */
    unclosedShifts: [] as Shift[],
    /** The catalogue of the organization, already in the API's order. */
    products: [] as Product[],
    /** The detail of each product by id; the API answers 404 for the rest. */
    details: new Map<string, ProductDetail>(),
    /** The customers of the organization, already in the API's order. */
    customers: [] as Customer[],
    /** The detail of each customer by id; the API answers 404 for the rest. */
    customerDetails: new Map<string, CustomerDetail>(),
    /** Query of every `/customers` request received. */
    customerQueries: [] as URLSearchParams[],
    /** Answers every `/customers` request with a server error. */
    failCustomers: false,
    /** Answers every `/products` request with a server error. */
    failProducts: false,
    /** Product and body of every `PATCH /products/{id}` received. */
    productChanges: [] as { id: string; body: UpdateProductRequest }[],
    /** The content of every image uploaded; the n-th gets the key `o1/products/foto-n.webp`. */
    uploads: [] as string[],
    /** Answers every upload with this rejection. */
    rejectUploads: null as { status: number; detail: string } | null,
    /** The categories and brands of the organization, in the API's order. */
    categories: [] as Taxon[],
    brands: [] as Taxon[],
    /** Which category and brand each product (by id) belongs to. */
    classification: {} as Record<string, { categoryId?: string; brandId?: string }>,
    /** Query of every request received by categories and brands. */
    taxonQueries: [] as URLSearchParams[],
    /** Most products per page, whatever `limit` asks: a page may bring fewer. */
    pageSize: 20,
    /** What categories and brands answer. */
    taxonStatus: 200,
    taxonPageSize: 100,
    /** The cajas `/shifts/options` answers, in the API's order. */
    shiftOptions: [] as ShiftOption[],
    /** The open shift of the person signed in. */
    currentShift: null as Shift | null,
    /** `Idempotency-Key` and body of every `POST /shifts` received. */
    openRequests: [] as { key: string | null; body: unknown }[],
    /** Every `Idempotency-Key` sent, also the ones that never arrived (offline). */
    sentKeys: [] as string[],
    /** Shifts opened, once per key. */
    openedShifts: [] as Shift[],
    /** Saves the next opening and then the connection drops (`offline`) before the answer arrives. */
    dropNextOpenAnswer: false,
    /** `Idempotency-Key` and body of every movement received. */
    movementRequests: [] as { key: string | null; body: ShiftMovementRequest }[],
    /** Retiros e ingresos saved in the open shift, once per key. */
    movements: [] as CashMovement[],
    /** Sales of the open shift, as its summary counts them. */
    salesCount: 0,
    /** Answers every retiro with this rejection. */
    rejectWithdrawals: null as string | null,
    /** Like `dropNextOpenAnswer`, for a movement. */
    dropNextMovementAnswer: false,
    /** Saves the next write and then answers this server error. */
    failNextWriteAnswer: null as number | null,
    /** `/shifts/current` and `/options` answer as if no shift had been opened yet. */
    staleShiftReads: false,
    /** The historial `GET /shifts` answers, newest first. */
    shiftHistory: [] as ShiftHistoryItem[],
    /** Query of every `GET /shifts` request received. */
    historyQueries: [] as URLSearchParams[],
    /** The close report of each shift by id; the API answers 409 for the rest. */
    reports: new Map<string, ShiftReport>(),
    /** What the cash of the current shift should be; the count reveals it. */
    expectedCash: 50000,
    /** Shift id, `Idempotency-Key` and body of every count, close and forced close received. */
    countRequests: [] as { id: string; key: string | null; body: unknown }[],
    closeRequests: [] as { id: string; key: string | null; body: unknown }[],
    forceCloseRequests: [] as { id: string; key: string | null; body: unknown }[],
    /** Saves the next close and then the connection drops before the answer arrives. */
    dropNextCloseAnswer: false,
    /** The active sellers of the organization, in the API's order. */
    sellers: [] as Seller[],
    /** The active payment methods of the organization, in the API's order. */
    paymentMethods: [] as PaymentMethod[],
    /** `Idempotency-Key` and body of every `POST /sales` received. */
    saleRequests: [] as { key: string | null; body: CreateSaleRequest }[],
    /** Sales saved, once per key; the list answers them in this order. */
    sales: [] as Sale[],
    /** Query of every `GET /sales` request received. */
    saleQueries: [] as URLSearchParams[],
    /** The active stores of the organization. */
    stores: [] as { id: string; name: string }[],
    /** Like `dropNextOpenAnswer`, for a sale. */
    dropNextSaleAnswer: false,
    /** `Idempotency-Key` and body of every `POST /sales/{id}/cancel` received. */
    cancelRequests: [] as { key: string | null; body: CancelSaleRequest }[],
    /** Sales cancelled, once per key. */
    cancellations: 0,
    /** The rule that says no to cancelling, if any. */
    cancelDenial: null as { status: number; detail: string } | null,
    /** Like `dropNextOpenAnswer`, for an annulment. */
    dropNextCancelAnswer: false,
    /** Sale, `Idempotency-Key` and body of every abono received. */
    abonoRequests: [] as { saleId: string; key: string | null; body: SalePaymentRequest }[],
    /** Answers every abono with this rejection. */
    rejectAbonos: null as string | null,
    /** Like `dropNextOpenAnswer`, for an abono. */
    dropNextAbonoAnswer: false,
    /** What each customer (by id) owes; the rest owe nothing. */
    balances: new Map<string, CustomerBalance>(),
    /** The ventas pendientes de aprobación of whoever asks, newest first. */
    pendingSales: [] as PendingSale[],
    /** `Idempotency-Key` and body of every `POST /pending-sales` received. */
    pendingRequests: [] as { key: string | null; body: CreatePendingSaleRequest }[],
    /** Pending sale and `Idempotency-Key` of every withdrawal received. */
    withdrawRequests: [] as { id: string; key: string | null }[],
    /** Every approval and rejection received. */
    decisionRequests: [] as { id: string; decision: string; key: string | null }[],
    /** While set, approving answers 409 with this detail. */
    approvalRefusal: null as string | null,
    /** The compras of the organization, newest first. */
    purchases: [] as Purchase[],
    /** Every Entrada and Ajuste received. */
    stockRequests: [] as { type: string; key: string | null; body: StockEntryRequest }[],
    /** Like `dropNextOpenAnswer`, for an Entrada or an Ajuste. */
    dropNextStockAnswer: false,
    /** Compra and `Idempotency-Key` of every reception received. */
    receiveRequests: [] as { id: string; key: string | null }[],
    /** Like `dropNextOpenAnswer`, for a reception. */
    dropNextReceiveAnswer: false,
    /** The assistant connections of whoever asks, newest first. */
    assistantConnections: [] as AssistantConnection[],
    /** Every disconnection received. */
    disconnectRequests: [] as { id: string; key: string | null }[],
    /** Deletes every session, as signing the user out from the web does. */
    revokeAll: () => sessions.clear(),
    openSessions: () => sessions.size,
    fetch: async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const request = new Request(input, init);
      const { pathname } = new URL(request.url);
      requests.push(`${request.method} ${pathname}`);
      const sentKey = request.headers.get('idempotency-key');
      if (sentKey) api.sentKeys.push(sentKey);
      if (api.offline || api.offlinePaths.has(pathname)) throw new TypeError('Network request failed');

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
        return Response.json({ ...ME, role: api.role, store: api.store });
      }
      if (pathname === '/api/v1/dashboard/kpis' || pathname === '/api/v1/dashboard/stock-alerts') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.failDashboard) return problem(500, 'Error interno');
        const storeId = new URL(request.url).searchParams.get('storeId');
        if (pathname === '/api/v1/dashboard/kpis') {
          return Response.json((storeId && api.kpisByStore.get(storeId)) || api.kpis);
        }
        return Response.json({ data: (storeId && api.stockAlertsByStore.get(storeId)) || api.stockAlerts });
      }
      if (pathname === '/api/v1/assistant-connections') {
        if (!valid) return problem(401, 'No autenticado');
        return Response.json({ data: api.assistantConnections });
      }
      const connectionId = /^\/api\/v1\/assistant-connections\/([^/]+)$/.exec(pathname)?.[1];
      if (connectionId && request.method === 'DELETE') {
        if (!valid) return problem(401, 'No autenticado');
        api.disconnectRequests.push({ id: connectionId, key: sentKey });
        const left = api.assistantConnections.filter((item) => item.id !== connectionId);
        if (left.length === api.assistantConnections.length) return problem(404, 'No encontramos esa conexión');
        api.assistantConnections = left;
        return Response.json({ id: connectionId });
      }
      if (pathname === '/api/v1/shifts/current') {
        if (!valid) return problem(401, 'No autenticado');
        return Response.json({ shift: api.staleShiftReads ? null : api.currentShift });
      }
      if (pathname === '/api/v1/shifts/unclosed') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'Solo el propietario puede hacer un cierre forzado');
        // The API lists every shift of the organization, also the owner's own.
        return Response.json({ data: [...api.unclosedShifts, ...(api.currentShift ? [api.currentShift] : [])] });
      }
      if (pathname === '/api/v1/shifts/current/summary') {
        if (!valid) return problem(401, 'No autenticado');
        const total = (type: CashMovement['type']) =>
          api.movements.reduce((sum, item) => (item.type === type ? sum + item.amount : sum), 0);
        return Response.json({
          summary: api.currentShift && {
            shiftId: api.currentShift.id,
            deposits: total('DEPOSIT'),
            withdrawals: total('WITHDRAWAL'),
            salesCount: api.salesCount,
          },
        });
      }
      const movementsOf = /^\/api\/v1\/shifts\/([^/]+)\/movements$/.exec(pathname)?.[1];
      if (movementsOf && request.method === 'POST') {
        if (!valid) return problem(401, 'No autenticado');
        const key = request.headers.get('idempotency-key');
        const body = (await request.json()) as ShiftMovementRequest;
        api.movementRequests.push({ key, body });
        const replay = key ? movementReplies.get(key) : undefined;
        if (replay) {
          if (replay.body !== JSON.stringify(body)) return problem(422, 'Esta Idempotency-Key ya se usó con otra petición');
          return Response.json(replay.movement, { status: 201 });
        }
        if (api.currentShift?.status === 'CLOSING') return problem(409, 'Este turno está en cierre');
        if (body.type === 'WITHDRAWAL' && api.rejectWithdrawals) return problem(422, api.rejectWithdrawals);
        const movement: CashMovement = {
          id: `m-${api.movements.length + 1}`,
          shiftId: movementsOf,
          ...body,
          createdAt: '2026-12-09T14:00:00.000Z',
          createdBy: { id: ME.user.id, name: ME.user.name },
        };
        api.movements.push(movement);
        if (key) movementReplies.set(key, { body: JSON.stringify(body), movement });
        if (api.dropNextMovementAnswer) {
          api.dropNextMovementAnswer = false;
          api.offline = true;
          throw new TypeError('Network request failed');
        }
        if (api.failNextWriteAnswer) return failWrite();
        return Response.json(movement, { status: 201 });
      }
      if (pathname === '/api/v1/sellers' || pathname === '/api/v1/payment-methods') {
        if (!valid) return problem(401, 'No autenticado');
        const query = new URL(request.url).searchParams;
        return page<Seller | PaymentMethod>(pathname === '/api/v1/sellers' ? api.sellers : api.paymentMethods, query, 100);
      }
      if (pathname === '/api/v1/stores') {
        if (!valid) return problem(401, 'No autenticado');
        return page(api.stores, new URL(request.url).searchParams, 100);
      }
      if (pathname === '/api/v1/sales' && request.method === 'GET') {
        if (!valid) return problem(401, 'No autenticado');
        const query = new URL(request.url).searchParams;
        api.saleQueries.push(query);
        const [status, from, to, storeId] = ['status', 'from', 'to', 'storeId'].map((name) => query.get(name));
        // The business day of the sale: Colombia is UTC-5 all year.
        const dayOf = (item: Sale) => new Date(Date.parse(item.saleDate) - 5 * 3_600_000).toISOString().slice(0, 10);
        const found = api.sales.filter(
          (item) =>
            (!status || (status === 'OVERDUE' ? item.overdue : item.status === status)) &&
            (!from || dayOf(item) >= from) &&
            (!to || dayOf(item) <= to) &&
            (!storeId || item.store.id === storeId),
        );
        return page<SaleSummary>(found.map(toSummary), query, api.pageSize);
      }
      const cancelId = /^\/api\/v1\/sales\/([^/]+)\/cancel$/.exec(pathname)?.[1];
      if (cancelId) {
        if (!valid) return problem(401, 'No autenticado');
        const key = request.headers.get('idempotency-key');
        const body = (await request.json()) as CancelSaleRequest;
        api.cancelRequests.push({ key, body });
        const replay = key ? cancelReplies.get(key) : undefined;
        if (replay) {
          if (replay.body !== JSON.stringify(body)) return problem(422, 'Esta Idempotency-Key ya se usó con otra petición');
          return Response.json(replay.sale);
        }
        const index = api.sales.findIndex((item) => item.id === decodeURIComponent(cancelId));
        const found = api.sales[index];
        if (!found) return problem(404, 'Venta no encontrada');
        if (api.cancelDenial) return problem(api.cancelDenial.status, api.cancelDenial.detail);
        if (found.status === 'CANCELLED') return problem(409, 'La venta ya está anulada');
        const cancelled: Sale = { ...found, status: 'CANCELLED', overdue: false, balance: 0, cashInClosedShifts: 0 };
        api.sales[index] = cancelled;
        api.cancellations += 1;
        if (key) cancelReplies.set(key, { body: JSON.stringify(body), sale: cancelled });
        if (api.dropNextCancelAnswer) {
          api.dropNextCancelAnswer = false;
          api.offline = true;
          throw new TypeError('Network request failed');
        }
        return Response.json(cancelled);
      }
      const paidSale = /^\/api\/v1\/sales\/([^/]+)\/payments$/.exec(pathname)?.[1];
      if (paidSale && request.method === 'POST') {
        if (!valid) return problem(401, 'No autenticado');
        const saleId = decodeURIComponent(paidSale);
        const key = request.headers.get('idempotency-key');
        const body = (await request.json()) as SalePaymentRequest;
        api.abonoRequests.push({ saleId, key, body });
        const sent = JSON.stringify({ saleId, ...body });
        const replay = key ? abonoReplies.get(key) : undefined;
        if (replay) {
          if (replay.body !== sent) return problem(422, 'Esta Idempotency-Key ya se usó con otra petición');
          return Response.json(replay.sale, { status: 201 });
        }
        const found = api.sales.find((item) => item.id === saleId);
        if (!found) return problem(404, 'Venta no encontrada');
        const shift = api.currentShift;
        if (!shift) return problem(409, 'No tienes un turno abierto. Abre un turno para registrar abonos');
        if (shift.status === 'CLOSING') return problem(409, 'Este turno está en cierre');
        if (api.rejectAbonos) return problem(422, api.rejectAbonos);
        if (body.amount > found.balance) return problem(422, 'El abono supera el saldo por cobrar');
        const method = api.paymentMethods.find((candidate) => candidate.id === body.paymentMethodId);
        if (!method) throw new Error(`medio de pago desconocido ${body.paymentMethodId}`);
        const balance = found.balance - body.amount;
        const saved: Sale = {
          ...found,
          status: balance === 0 ? 'PAID' : found.status,
          overdue: balance === 0 ? false : found.overdue,
          paid: found.paid + body.amount,
          balance,
          payments: [
            ...found.payments,
            {
              id: `ab-${found.payments.length + 1}`,
              amount: body.amount,
              reference: body.reference ?? null,
              paymentDate: '2026-12-10T15:00:00.000Z',
              shiftId: shift.id,
              paymentMethod: { id: method.id, name: method.name, type: method.type },
            },
          ],
        };
        api.sales = api.sales.map((item) => (item.id === saleId ? saved : item));
        if (key) abonoReplies.set(key, { body: sent, sale: saved });
        if (api.dropNextAbonoAnswer) {
          api.dropNextAbonoAnswer = false;
          api.offline = true;
          throw new TypeError('Network request failed');
        }
        if (api.failNextWriteAnswer) return failWrite();
        return Response.json(saved, { status: 201 });
      }
      if (pathname === '/api/v1/pending-sales' && request.method === 'GET') {
        if (!valid) return problem(401, 'No autenticado');
        const params = new URL(request.url).searchParams;
        const status = params.get('status');
        return page(api.pendingSales.filter((item) => !status || item.status === status), params, 20);
      }
      if (pathname === '/api/v1/pending-sales/count') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'Solo el propietario decide sobre las ventas por aprobar');
        return Response.json({ pending: api.pendingSales.filter((item) => item.status === 'PENDING').length });
      }
      const [, decidedId, decision] = /^\/api\/v1\/pending-sales\/([^/]+)\/(approve|reject)$/.exec(pathname) ?? [];
      if (decidedId && decision && request.method === 'POST') {
        if (!valid) return problem(401, 'No autenticado');
        api.decisionRequests.push({ id: decidedId, decision, key: request.headers.get('idempotency-key') });
        if (api.role !== 'OWNER') return problem(403, 'Solo el propietario decide sobre las ventas por aprobar');
        const index = api.pendingSales.findIndex((item) => item.id === decidedId);
        const found = api.pendingSales[index];
        if (!found) return problem(404, 'Venta pendiente no encontrada');
        if (found.status !== 'PENDING') return problem(409, 'Esta venta ya fue aprobada');
        if (decision === 'approve' && api.approvalRefusal) return problem(409, api.approvalRefusal);
        const decided: PendingSale = {
          ...found,
          status: decision === 'approve' ? 'APPROVED' : 'REJECTED',
          saleId: decision === 'approve' ? 'v-A-000001' : null,
          resolvedBy: { id: ME.user.id, name: ME.user.name },
          resolvedAt: '2026-12-10T16:00:00.000Z',
          shortages: [],
        };
        api.pendingSales[index] = decided;
        return Response.json(decided);
      }
      if (pathname === '/api/v1/pending-sales' && request.method === 'POST') {
        if (!valid) return problem(401, 'No autenticado');
        const key = request.headers.get('idempotency-key');
        const body = (await request.json()) as CreatePendingSaleRequest;
        api.pendingRequests.push({ key, body });
        const replay = key ? pendingReplies.get(key) : undefined;
        if (replay) return Response.json(replay.pending, { status: 201 });
        if (api.role !== 'ADMIN') return problem(403, 'Solo un administrador envía una venta para aprobación');
        const items = body.items.map((item, index) => {
          const found = api.products.find((candidate) => candidate.id === item.productId);
          if (!found) throw new Error(`producto desconocido ${item.productId}`);
          return { id: `pi-${index}`, productId: found.id, productName: found.name, quantity: item.quantity, unitPrice: found.salePrice, subtotal: item.quantity * found.salePrice };
        });
        const pending = pendingSale(`ps-${api.pendingSales.length + 1}`, {
          total: items.reduce((sum, item) => sum + item.subtotal, 0),
          items,
          shortages: items.flatMap((item) => {
            const available = api.products.find((candidate) => candidate.id === item.productId)?.currentStock ?? 0;
            return item.quantity > available
              ? [{ productId: item.productId, productName: item.productName, requested: item.quantity, available }]
              : [];
          }),
        });
        api.pendingSales.unshift(pending);
        if (key) pendingReplies.set(key, { body: JSON.stringify(body), pending });
        return Response.json(pending, { status: 201 });
      }
      const withdrawId = /^\/api\/v1\/pending-sales\/([^/]+)\/withdraw$/.exec(pathname)?.[1];
      if (withdrawId && request.method === 'POST') {
        if (!valid) return problem(401, 'No autenticado');
        const key = request.headers.get('idempotency-key');
        api.withdrawRequests.push({ id: withdrawId, key });
        const replay = key ? withdrawReplies.get(key) : undefined;
        if (replay) return Response.json(replay);
        const index = api.pendingSales.findIndex((item) => item.id === withdrawId);
        const found = api.pendingSales[index];
        if (!found) return problem(404, 'Venta pendiente no encontrada');
        if (found.status !== 'PENDING') return problem(409, 'Esta venta ya no está pendiente');
        const withdrawn: PendingSale = {
          ...found,
          status: 'CANCELLED',
          reason: 'Retirada por quien la pidió',
          resolvedBy: { id: ME.user.id, name: ME.user.name },
          resolvedAt: '2026-12-10T16:00:00.000Z',
          shortages: [],
        };
        api.pendingSales[index] = withdrawn;
        if (key) withdrawReplies.set(key, withdrawn);
        return Response.json(withdrawn);
      }
      const pendingId = /^\/api\/v1\/pending-sales\/([^/]+)$/.exec(pathname)?.[1];
      if (pendingId) {
        if (!valid) return problem(401, 'No autenticado');
        const found = api.pendingSales.find((item) => item.id === decodeURIComponent(pendingId));
        return found ? Response.json(found) : problem(404, 'Venta pendiente no encontrada');
      }
      const saleId = /^\/api\/v1\/sales\/([^/]+)$/.exec(pathname)?.[1];
      if (saleId) {
        if (!valid) return problem(401, 'No autenticado');
        const found = api.sales.find((item) => item.id === decodeURIComponent(saleId));
        return found ? Response.json(found) : problem(404, 'Venta no encontrada');
      }
      if (pathname === '/api/v1/sales' && request.method === 'POST') {
        if (!valid) return problem(401, 'No autenticado');
        const key = request.headers.get('idempotency-key');
        const body = (await request.json()) as CreateSaleRequest;
        api.saleRequests.push({ key, body });
        const replay = key ? saleReplies.get(key) : undefined;
        if (replay) {
          if (replay.body !== JSON.stringify(body)) return problem(422, 'Esta Idempotency-Key ya se usó con otra petición');
          return Response.json(replay.sale, { status: 201 });
        }
        const shift = api.currentShift;
        if (!shift) return problem(409, 'No tienes un turno abierto en esta tienda. Abre un turno para vender');
        if (shift.status === 'CLOSING') return problem(409, 'Este turno está en cierre');
        const lines = body.items.map((item) => {
          const found = api.products.find((candidate) => candidate.id === item.productId);
          if (!found) throw new Error(`producto desconocido ${item.productId}`);
          return { item, product: found };
        });
        const shortages = lines
          .filter(({ item, product }) => item.quantity > product.currentStock)
          .map(({ item, product }) => ({
            productId: product.id,
            productName: product.name,
            requested: item.quantity,
            available: product.currentStock,
          }));
        if (body.approveWithoutStock && api.role !== 'OWNER') {
          return problem(403, 'Solo el propietario aprueba una venta sin stock');
        }
        if (shortages.length > 0 && !body.approveWithoutStock) {
          const [first] = shortages;
          return problem(
            409,
            `Stock insuficiente para ${first?.productName}. Disponible: ${first?.available}, Requerido: ${first?.requested}`,
            { shortages },
          );
        }
        const total = lines.reduce((sum, { item, product }) => sum + item.quantity * product.salePrice, 0);
        const paid = body.payments.reduce((sum, payment) => sum + payment.amount, 0);
        // The Entrada automática covers what is missing: the stock never goes below zero.
        for (const { item, product } of lines) product.currentStock = Math.max(0, product.currentStock - item.quantity);
        const methodOf = (id: string) => {
          const method = api.paymentMethods.find((candidate) => candidate.id === id);
          if (!method) throw new Error(`medio de pago desconocido ${id}`);
          return { id: method.id, name: method.name, type: method.type };
        };
        const seller = api.sellers.find((candidate) => candidate.id === body.sellerId);
        const buyer = api.customers.find((candidate) => candidate.id === body.customerId);
        const sale: Sale = {
          id: `v-${api.sales.length + 1}`,
          saleNumber: `A-${String(api.sales.length + 1).padStart(6, '0')}`,
          status: body.status,
          overdue: false,
          saleDate: '2026-12-09T15:00:00.000Z',
          dueDate: body.dueDate ?? null,
          notes: null,
          total,
          paid,
          balance: total - paid,
          approvedWithoutStock: shortages.length > 0,
          shiftId: shift.id,
          cashInClosedShifts: 0,
          store: shift.store,
          seller: { id: body.sellerId, name: seller?.name ?? '' },
          customer: buyer ? { id: buyer.id, name: `${buyer.firstName} ${buyer.lastName}` } : null,
          createdBy: { id: ME.user.id, name: ME.user.name },
          items: lines.map(({ item, product }, index) => ({
            id: `i-${index}`,
            productId: product.id,
            productName: product.name,
            quantity: item.quantity,
            unitPrice: product.salePrice,
            subtotal: item.quantity * product.salePrice,
          })),
          payments: body.payments.map((payment, index) => ({
            id: `pg-${index}`,
            amount: payment.amount,
            reference: null,
            paymentDate: '2026-12-09T15:00:00.000Z',
            shiftId: shift.id,
            paymentMethod: methodOf(payment.paymentMethodId),
          })),
          createdAt: '2026-12-09T15:00:00.000Z',
        };
        api.sales.push(sale);
        api.salesCount += 1;
        if (key) saleReplies.set(key, { body: JSON.stringify(body), sale });
        if (api.dropNextSaleAnswer) {
          api.dropNextSaleAnswer = false;
          api.offline = true;
          throw new TypeError('Network request failed');
        }
        if (api.failNextWriteAnswer) return failWrite();
        return Response.json(sale, { status: 201 });
      }
      if (pathname === '/api/v1/shifts/options') {
        if (!valid) return problem(401, 'No autenticado');
        return Response.json({
          data: api.staleShiftReads ? api.shiftOptions.map((option) => ({ ...option, openShift: null })) : api.shiftOptions,
        });
      }
      if (pathname === '/api/v1/shifts' && request.method === 'GET') {
        if (!valid) return problem(401, 'No autenticado');
        const query = new URL(request.url).searchParams;
        api.historyQueries.push(query);
        const date = query.get('date');
        const cashRegisterId = query.get('cashRegisterId');
        // Bogota is UTC-5: the business day of an instant.
        const day = (instant: string) => new Date(Date.parse(instant) - 5 * 3_600_000).toISOString().slice(0, 10);
        const found = api.shiftHistory.filter(
          (item) =>
            (!date || day(item.openedAt) === date) && (!cashRegisterId || item.cashRegister.id === cashRegisterId),
        );
        return page(found, query, api.pageSize);
      }
      const reportId = /^\/api\/v1\/shifts\/([^/]+)\/report$/.exec(pathname)?.[1];
      if (reportId) {
        if (!valid) return problem(401, 'No autenticado');
        const found = api.reports.get(decodeURIComponent(reportId));
        return found ? Response.json(found) : problem(409, 'El turno sigue abierto. Cierra el turno para ver el reporte');
      }
      if (pathname === '/api/v1/shifts' && request.method === 'POST') {
        if (!valid) return problem(401, 'No autenticado');
        const key = request.headers.get('idempotency-key');
        const body = (await request.json()) as { cashRegisterId: string; base: number };
        api.openRequests.push({ key, body });
        const replay = key ? replies.get(key) : undefined;
        if (replay) {
          if (replay.body !== JSON.stringify(body)) return problem(422, 'Esta Idempotency-Key ya se usó con otra petición');
          return Response.json(replay.shift, { status: 201 });
        }
        const option = api.shiftOptions.find((item) => item.id === body.cashRegisterId);
        if (!option) return problem(404, 'Caja no encontrada');
        if (option.openShift) return problem(409, 'La caja ya tiene un turno abierto');
        if (api.currentShift) return problem(409, 'Ya tienes un turno abierto. Ciérralo antes de abrir otro');
        const opened: Shift = {
          id: `s-${api.openedShifts.length + 1}`,
          status: 'OPEN',
          openedAt: '2026-12-09T13:00:00.000Z',
          base: body.base,
          lastCountedCash: option.lastCountedCash,
          baseDifference: option.lastCountedCash === null ? null : body.base - option.lastCountedCash,
          cashRegister: { id: option.id, name: option.name },
          store: option.store,
          openedBy: { id: ME.user.id, name: ME.user.name },
          count: null,
        };
        api.openedShifts.push(opened);
        api.currentShift = opened;
        option.openShift = { id: opened.id, openedAt: opened.openedAt, openedBy: opened.openedBy };
        if (key) replies.set(key, { body: JSON.stringify(body), shift: opened });
        if (api.dropNextOpenAnswer) {
          api.dropNextOpenAnswer = false;
          api.offline = true;
          throw new TypeError('Network request failed');
        }
        if (api.failNextWriteAnswer) return failWrite();
        return Response.json(opened, { status: 201 });
      }
      const step = /^\/api\/v1\/shifts\/([^/]+)\/(count|close|force-close)$/.exec(pathname);
      if (step && request.method === 'POST') {
        if (!valid) return problem(401, 'No autenticado');
        const [, id = '', action] = step;
        const key = request.headers.get('idempotency-key');
        const body = (await request.json()) as { countedCash?: number; note?: string | null };
        const received = { count: api.countRequests, close: api.closeRequests, 'force-close': api.forceCloseRequests };
        received[action as keyof typeof received].push({ id, key, body });
        const replay = key ? replies.get(key) : undefined;
        if (replay) return Response.json(replay.shift);
        const own = api.currentShift?.id === id;
        const found = own ? api.currentShift : api.unclosedShifts.find((shift) => shift.id === id);
        if (!found) return problem(409, 'El turno ya está cerrado');
        let saved: Shift | ShiftCloseResult;
        if (action === 'count') {
          if (found.status !== 'OPEN') return problem(409, 'Este turno está en cierre');
          const countedCash = body.countedCash ?? 0;
          const count = { countedCash, expectedCash: api.expectedCash, difference: countedCash - api.expectedCash };
          saved = { ...found, status: 'CLOSING', count };
        } else {
          if (found.status !== 'CLOSING') return problem(409, 'Primero registra el efectivo contado');
          // The close cancels the ventas pendientes of the shift.
          let cancelledPendingSales = 0;
          api.pendingSales = api.pendingSales.map((item) => {
            if (item.shiftId !== id || item.status !== 'PENDING') return item;
            cancelledPendingSales += 1;
            return { ...item, status: 'CANCELLED', reason: 'Turno cerrado sin aprobación', shortages: [] };
          });
          saved = { ...found, status: 'CLOSED', cancelledPendingSales };
        }
        const kept = saved.status === 'CLOSED' ? [] : [saved];
        if (own) api.currentShift = kept[0] ?? null;
        else api.unclosedShifts = api.unclosedShifts.flatMap((shift) => (shift.id === id ? kept : [shift]));
        if (key) replies.set(key, { body: JSON.stringify(body), shift: saved });
        if (action !== 'count' && api.dropNextCloseAnswer) {
          api.dropNextCloseAnswer = false;
          api.offline = true;
          throw new TypeError('Network request failed');
        }
        return Response.json(saved);
      }
      const balanceOf = /^\/api\/v1\/customers\/([^/]+)\/balance$/.exec(pathname)?.[1];
      if (balanceOf) {
        if (!valid) return problem(401, 'No autenticado');
        return Response.json(api.balances.get(decodeURIComponent(balanceOf)) ?? { balance: 0, sales: [], payments: [] });
      }
      const customerId = /^\/api\/v1\/customers\/([^/]+)$/.exec(pathname)?.[1];
      if (customerId) {
        if (!valid) return problem(401, 'No autenticado');
        if (api.failCustomers) return problem(500, 'Error interno');
        const found = api.customerDetails.get(decodeURIComponent(customerId));
        return found ? Response.json(found) : problem(404, 'No existe ese cliente');
      }
      if (pathname === '/api/v1/customers') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.failCustomers) return problem(500, 'Error interno');
        const query = new URL(request.url).searchParams;
        api.customerQueries.push(query);
        const search = query.get('search')?.toLowerCase() ?? '';
        const found = api.customers.filter((item) =>
          [`${item.firstName} ${item.lastName}`, item.document, item.phone].some((field) =>
            field?.toLowerCase().includes(search),
          ),
        );
        const start = Number(query.get('cursor') ?? 0);
        const end = start + Math.min(Number(query.get('limit') ?? 20), api.pageSize);
        return Response.json({
          data: found.slice(start, end),
          pageInfo: { nextCursor: end < found.length ? String(end) : null },
        });
      }
      if (pathname === '/api/v1/images' && request.method === 'POST') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        // React Native's types of FormData have no `get`.
        const form = (await request.formData()) as unknown as { get(name: string): Blob | null };
        const file = form.get('file');
        if (!file) return problem(400, 'Falta el archivo');
        if (api.rejectUploads) return problem(api.rejectUploads.status, api.rejectUploads.detail);
        api.uploads.push(await file.text());
        const key = `o1/products/foto-${api.uploads.length}.webp`;
        return Response.json({ key, url: `https://api.pos.test/api/v1/images/${key}` }, { status: 201 });
      }
      const stockType = /^\/api\/v1\/stock-movements\/(entries|adjustments)$/.exec(pathname)?.[1];
      if (stockType && request.method === 'POST') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        const key = request.headers.get('idempotency-key');
        const body = (await request.json()) as StockEntryRequest;
        api.stockRequests.push({ type: stockType, key, body });
        if (!key) return problem(400, 'Falta el encabezado Idempotency-Key');
        const replay = stockReplies.get(key);
        if (replay) {
          if (replay.body !== JSON.stringify(body)) return problem(422, 'Esta Idempotency-Key ya se usó con otra petición');
          return Response.json({ movements: replay.movements }, { status: 201 });
        }
        const movements = body.items.map(({ productId, quantity }): StockMovement => ({
          id: `sm-${++next}`,
          type: stockType === 'entries' ? 'IN' : 'ADJUSTMENT',
          quantity,
          ...moveStock(productId, (stock) => (stockType === 'entries' ? stock + quantity : quantity)),
          reason: body.reason ?? null,
          reference: null,
          storeId: null,
          createdAt: '2026-12-10T15:00:00.000Z',
          product: { id: productId, name: api.details.get(productId)?.name ?? '' },
          user: { id: ME.user.id, name: ME.user.name },
        }));
        stockReplies.set(key, { body: JSON.stringify(body), movements });
        if (api.dropNextStockAnswer) {
          api.dropNextStockAnswer = false;
          api.offline = true;
          throw new TypeError('Network request failed');
        }
        return Response.json({ movements }, { status: 201 });
      }
      if (pathname === '/api/v1/purchases') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        const query = new URL(request.url).searchParams;
        const status = query.get('status');
        const found = api.purchases.filter((item) => !status || item.status === status);
        return page(found.map(toPurchaseSummary), query, api.pageSize);
      }
      const receiveId = /^\/api\/v1\/purchases\/([^/]+)\/receive$/.exec(pathname)?.[1];
      if (receiveId && request.method === 'POST') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        const key = request.headers.get('idempotency-key');
        api.receiveRequests.push({ id: receiveId, key });
        if (!key) return problem(400, 'Falta el encabezado Idempotency-Key');
        const replay = receiveReplies.get(key);
        if (replay) return Response.json(replay);
        const found = api.purchases.find((item) => item.id === receiveId);
        if (!found) return problem(404, 'Compra no encontrada');
        if (found.status !== 'PENDING') return problem(409, 'Solo se pueden recibir compras pendientes');
        const received: Purchase = { ...found, status: 'RECEIVED', receivedDate: '2026-12-11T15:00:00.000Z' };
        api.purchases = api.purchases.map((item) => (item.id === received.id ? received : item));
        for (const item of received.items) moveStock(item.productId, (stock) => stock + item.quantity);
        receiveReplies.set(key, received);
        if (api.dropNextReceiveAnswer) {
          api.dropNextReceiveAnswer = false;
          api.offline = true;
          throw new TypeError('Network request failed');
        }
        return Response.json(received);
      }
      const purchaseId = /^\/api\/v1\/purchases\/([^/]+)$/.exec(pathname)?.[1];
      if (purchaseId) {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        const found = api.purchases.find((item) => item.id === purchaseId);
        return found ? Response.json(found) : problem(404, 'Compra no encontrada');
      }
      const detailId = /^\/api\/v1\/products\/([^/]+)$/.exec(pathname)?.[1];
      if (detailId) {
        if (!valid) return problem(401, 'No autenticado');
        if (api.failProducts) return problem(500, 'Error interno');
        const found = api.details.get(decodeURIComponent(detailId));
        if (!found) return problem(404, 'No existe ese producto');
        if (request.method !== 'PATCH') return Response.json(found);
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        const body = (await request.json()) as UpdateProductRequest;
        api.productChanges.push({ id: found.id, body });
        const saved: ProductDetail = {
          ...found,
          ...(body.salePrice !== undefined ? { salePrice: body.salePrice } : {}),
          ...(body.imageKey ? { imageUrl: `https://api.pos.test/api/v1/images/${body.imageKey}` } : {}),
        };
        api.details.set(saved.id, saved);
        api.products = api.products.map((item) =>
          item.id === saved.id ? { ...item, salePrice: saved.salePrice, imageUrl: saved.imageUrl } : item,
        );
        return Response.json(saved);
      }
      if (pathname === '/api/v1/products') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.failProducts) return problem(500, 'Error interno');
        const query = new URL(request.url).searchParams;
        api.productQueries.push(query);
        const search = query.get('search')?.toLowerCase() ?? '';
        const categoryId = query.get('categoryId');
        const brandId = query.get('brandId');
        const found = api.products.filter(
          (item) =>
            [item.name, item.sku, item.barcode].some((field) => field?.toLowerCase().includes(search)) &&
            (!categoryId || api.classification[item.id]?.categoryId === categoryId) &&
            (!brandId || api.classification[item.id]?.brandId === brandId),
        );
        return page(found, query, api.pageSize);
      }
      if (pathname === '/api/v1/categories' || pathname === '/api/v1/brands') {
        if (!valid) return problem(401, 'No autenticado');
        const query = new URL(request.url).searchParams;
        api.taxonQueries.push(query);
        if (api.taxonStatus !== 200) return problem(api.taxonStatus, 'Error del servidor');
        const all = pathname === '/api/v1/categories' ? api.categories : api.brands;
        return page(all, query, api.taxonPageSize);
      }
      return problem(404, 'La ruta no existe');
    },
  };
  /** Leaves a product with another stock, in its detail and in the list; answers both figures. */
  function moveStock(productId: string, next: (stock: number) => number) {
    const found = api.details.get(productId);
    const previousStock = found?.currentStock ?? 0;
    const newStock = next(previousStock);
    if (found) api.details.set(productId, { ...found, currentStock: newStock });
    api.products = api.products.map((item) => (item.id === productId ? { ...item, currentStock: newStock } : item));
    return { previousStock, newStock };
  }
  function failWrite() {
    const status = api.failNextWriteAnswer ?? 500;
    api.failNextWriteAnswer = null;
    return problem(status, 'Ocurrió un error inesperado');
  }
  return api;
}

/** The cursor of the fake is the position where the next page starts. */
function page<Item>(items: Item[], query: URLSearchParams, pageSize: number) {
  const start = Number(query.get('cursor') ?? 0);
  const end = start + Math.min(Number(query.get('limit') ?? 20), pageSize);
  return Response.json({
    data: items.slice(start, end),
    pageInfo: { nextCursor: end < items.length ? String(end) : null },
  });
}

const problem = (status: number, detail: string, extensions: Record<string, unknown> = {}) =>
  Response.json({ type: 'about:blank', title: detail, status, detail, ...extensions }, { status });

export const PASSWORD = 'Clave-de-prueba-1';

export const ME = {
  user: { id: 'u1', name: 'Ana Propietaria', email: 'ana@pos.test' },
  organization: { id: 'o1', name: 'Tienda Ana' },
  role: 'OWNER' as const,
  store: null,
};

export type StockAlert = DashboardStockAlerts['data'][number];

type Day = DashboardKpis['today'];

/** The indicators as the API gives them: today against yesterday, with the change already computed. */
export function dashboardKpis(
  today: Day = { revenue: 0, salesCount: 0, averageTicket: 0 },
  yesterday: Day = { revenue: 0, salesCount: 0, averageTicket: 0 },
  change: Day = { revenue: 0, salesCount: 0, averageTicket: 0 },
): DashboardKpis {
  return { date: '2026-12-11', today, yesterday, change };
}

/** An alert of a product at or under its minimum stock. */
export const stockAlert = (productName: string, fields: Partial<StockAlert> = {}): StockAlert => ({
  productId: `p-${productName}`,
  productName,
  productImage: null,
  currentStock: 2,
  minStock: 10,
  stockDifference: -8,
  percentageRemaining: 20,
  severity: 'warning',
  dailySalesAverage: 1,
  daysUntilStockout: 2,
  categoryName: null,
  brandName: null,
  sku: null,
  barcode: null,
  ...fields,
});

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
  alcoholGrade: null,
  volume: null,
  size: null,
  color: null,
  model: null,
  ...fields,
});

/** A customer as the API lists it. */
export const customer = (firstName: string, lastName: string, fields: Partial<Customer> = {}): Customer => ({
  id: `c-${firstName}-${lastName}`,
  firstName,
  lastName,
  email: null,
  phone: null,
  document: null,
  documentType: null,
  isActive: true,
  ...fields,
});

/** The detail of a customer as the API gives it. */
export const customerDetail = (
  firstName: string,
  lastName: string,
  fields: Partial<CustomerDetail> = {},
): CustomerDetail => ({ ...customer(firstName, lastName), address: null, city: null, department: null, ...fields });

/** An active seller of the organization. */
export const seller = (name: string): Seller => ({ id: `se-${name}`, name, isActive: true });

/** An active payment method of the organization. */
export const paymentMethod = (name: string, type: PaymentMethod['type']): PaymentMethod => ({
  id: `pm-${name}`,
  name,
  type,
  isActive: true,
});

/** A caja where a shift can be opened, free unless `openShift` says who holds it. */
export const shiftOption = (name: string, fields: Partial<ShiftOption> = {}): ShiftOption => ({
  id: `r-${name}`,
  name,
  store: { id: 'st1', name: 'Tienda Centro' },
  lastCountedCash: null,
  openShift: null,
  ...fields,
});

/** An open shift of the person signed in. */
export const openShift = (cashRegister: string, fields: Partial<Shift> = {}): Shift => ({
  id: 's-abierto',
  status: 'OPEN',
  openedAt: '2026-12-09T13:00:00.000Z',
  base: 50000,
  lastCountedCash: null,
  baseDifference: null,
  cashRegister: { id: `r-${cashRegister}`, name: cashRegister },
  store: { id: 'st1', name: 'Tienda Centro' },
  openedBy: { id: ME.user.id, name: ME.user.name },
  count: null,
  ...fields,
});

/** The open shift of another person, as the owner sees it. */
export const otherShift = (cashRegister: string, person: string, fields: Partial<Shift> = {}): Shift =>
  openShift(cashRegister, { id: `s-${cashRegister.replaceAll(' ', '-')}`, openedBy: { id: `u-${person}`, name: person }, ...fields });

/** A closed shift of the historial, in the morning of 9 December unless said otherwise. */
export const pastShift = (cashRegister: string, fields: Partial<ShiftHistoryItem> = {}): ShiftHistoryItem => ({
  id: `h-${cashRegister}`,
  status: 'CLOSED',
  openedAt: '2026-12-09T13:00:00.000Z',
  closedAt: '2026-12-09T23:00:00.000Z',
  forced: false,
  cashRegister: { id: `r-${cashRegister}`, name: cashRegister },
  store: { id: 'st1', name: 'Tienda Centro' },
  openedBy: { id: 'u9', name: 'Carlos Ruiz' },
  ...fields,
});

/** The close report of a shift of the historial that balanced and had nothing else. */
export const closeReport = (
  summary: ShiftHistoryItem,
  { shift, ...fields }: Partial<Omit<ShiftReport, 'shift'>> & { shift?: Partial<ShiftReport['shift']> } = {},
): ShiftReport => ({
  shift: {
    ...summary,
    closedBy: summary.openedBy,
    base: 50000,
    lastCountedCash: null,
    baseDifference: null,
    expectedCash: 50000,
    countedCash: 50000,
    difference: 0,
    closingNote: null,
    ...shift,
  },
  salesCount: 0,
  paymentTotals: [],
  cancelledSales: [],
  movements: [],
  ...fields,
});

/** A shift of the person signed in already counted, waiting only for its close. */
export const closingShift = (cashRegister: string, count: NonNullable<Shift['count']>): Shift =>
  openShift(cashRegister, { status: 'CLOSING', count });

const toSummary = ({ id, saleNumber, status, overdue, saleDate, dueDate, total, balance, approvedWithoutStock, store, seller, customer }: Sale): SaleSummary =>
  ({ id, saleNumber, status, overdue, saleDate, dueDate, total, balance, approvedWithoutStock, store, seller, customer });

/** A sale as the API gives it: paid in cash unless it says otherwise. */
export const sale = (saleNumber: string, fields: Partial<Sale> = {}): Sale => ({
  id: `v-${saleNumber}`,
  saleNumber,
  status: 'PAID',
  overdue: false,
  saleDate: '2026-12-09T15:00:00.000Z',
  dueDate: null,
  notes: null,
  total: 5000,
  paid: 5000,
  balance: 0,
  approvedWithoutStock: false,
  shiftId: 't1',
  cashInClosedShifts: 0,
  store: { id: 's1', name: 'Centro' },
  seller: { id: 'v1', name: 'Marta Vendedora' },
  customer: null,
  createdBy: { id: ME.user.id, name: ME.user.name },
  items: [{ id: 'i1', productId: 'p1', productName: 'Arroz', quantity: 2, unitPrice: 2500, subtotal: 5000 }],
  payments: [
    {
      id: 'pg1',
      amount: 5000,
      reference: null,
      paymentDate: '2026-12-09T15:00:00.000Z',
      shiftId: 't1',
      paymentMethod: { id: 'm1', name: 'Efectivo', type: 'CASH' },
    },
  ],
  createdAt: '2026-12-09T15:00:00.000Z',
  ...fields,
});

/** A venta pendiente de aprobación as the API gives it: 3 Panela with 1 in stock, still waiting. */
export const pendingSale = (id: string, fields: Partial<PendingSale> = {}): PendingSale => ({
  id,
  status: 'PENDING',
  saleStatus: 'PAID',
  dueDate: null,
  notes: null,
  total: 9000,
  shiftId: 't1',
  store: { id: 's1', name: 'Centro' },
  seller: { id: 'se-Laura', name: 'Laura' },
  customer: null,
  requestedBy: { id: ME.user.id, name: ME.user.name },
  requestedAt: '2026-12-10T15:00:00.000Z',
  resolvedBy: null,
  resolvedAt: null,
  reason: null,
  saleId: null,
  items: [{ id: 'pi-1', productId: 'p-Panela', productName: 'Panela', quantity: 3, unitPrice: 3000, subtotal: 9000 }],
  payments: [{ id: 'pp-1', amount: 9000, reference: null, paymentMethod: { id: 'pm-Efectivo', name: 'Efectivo', type: 'CASH' } }],
  shortages:
    fields.status && fields.status !== 'PENDING'
      ? []
      : [{ productId: 'p-Panela', productName: 'Panela', requested: 3, available: 1 }],
  ...fields,
});

/** An assistant connection as the API gives it: Claude, allowed to operate, never used. */
export const assistantConnection = (id: string, fields: Partial<AssistantConnection> = {}): AssistantConnection => ({
  id,
  assistant: { name: 'Claude', domain: 'claude.ai' },
  organization: { id: 'o1', name: 'Don Pepe' },
  access: 'OPERATE',
  connectedAt: '2026-12-10T13:30:00.000Z',
  lastUsedAt: null,
  ...fields,
});

const toPurchaseSummary = ({ items, notes: _notes, ...rest }: Purchase): PurchaseSummary => ({
  ...rest,
  itemCount: items.length,
});

/** A compra to a supplier, pending unless said otherwise. */
export const purchase = (
  purchaseNumber: string,
  supplier: string,
  lines: { product: string; quantity: number; unitCost: number }[],
  fields: Partial<Purchase> = {},
): Purchase => ({
  id: `pu-${purchaseNumber}`,
  purchaseNumber,
  status: 'PENDING',
  total: lines.reduce((sum, line) => sum + line.quantity * line.unitCost, 0),
  purchaseDate: '2026-12-10T15:00:00.000Z',
  receivedDate: null,
  notes: null,
  supplier: { id: `su-${supplier}`, name: supplier },
  items: lines.map((line, index) => ({
    id: `${purchaseNumber}-${index}`,
    productId: `p-${line.product}`,
    productName: line.product,
    quantity: line.quantity,
    unitCost: line.unitCost,
    subtotal: line.quantity * line.unitCost,
  })),
  createdAt: '2026-12-10T15:00:00.000Z',
  ...fields,
});
