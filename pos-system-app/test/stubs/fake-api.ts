import { expenseMoney } from '../../src/features/expenses/format';
import { dayKey } from '../../src/features/audit/format';
import {
  interestOnlyPlan,
  loanInstallments,
  loanPlanStanding,
  planFigures,
  planTotal,
  type LoanPlan,
} from '../../src/features/loans/loan-plan';
import { coverInstallments, scheduleInstallments } from '../../src/features/purchases/payment-plan';
import type {
  AccountsPayableSummary,
  AccountsReceivable,
  CollectionMessage,
  CustomerAccount,
  CustomerOpeningBalance,
  WrittenOffReceivables,
  CustomerPaymentAllocation,
  SplitCustomerPayment,
  SplitCustomerPaymentRequest,
  EmailConfirmation,
  AssistantConnection,
  AuditLogDetail,
  CancelSaleRequest,
  CashMovement,
  CreatePendingSaleRequest,
  CreatePurchaseRequest,
  CreditWarning,
  CreateSaleRequest,
  Customer,
  CustomerBalance,
  CustomerDetail,
  CustomerPurchase,
  CustomerStatistics,
  DashboardCashStatus,
  DashboardKpis,
  DashboardSalesByPeriod,
  DashboardStockAlerts,
  DashboardTopProducts,
  Expense,
  Loan,
  LoanDiscount,
  LoanPayment,
  LoanPlanRequest,
  LoansSummary,
  PaymentReceipt,
  RecordLoanDiscountRequest,
  RecordLoanPaymentRequest,
  RecordLoanPrepaymentRequest,
  UpdateLoanPaymentRequest,
  RecordLoanRequest,
  UpdateLoanRequest,
  PaymentAllocation,
  PaymentMethod,
  PendingSale,
  Member,
  CreateInvitationRequest,
  Invitation,
  Product,
  ProductDetail,
  ProductRequest,
  Purchase,
  PurchaseBelowCostProduct,
  ReceivePurchaseRequest,
  SupplierDiscount,
  SupplierPayment,
  PurchaseSummary,
  RecordExpenseRequest,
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
  Store,
  StockEntryRequest,
  StockMovement,
  StockMovementDetail,
  Supplier,
  SupplierAccount,
  SupplierBalance,
  SupplierPurchase,
  SupplierStatistics,
  SplitSupplierPayment,
  RecordSplitSupplierPaymentRequest,
  UpdateExpenseRequest,
  UpdateMemberRequest,
  UpdateProductRequest,
  UpdateSalePaymentRequest,
  CashRegister,
} from '@pos/dto-types';

export interface Taxon {
  id: string;
  name: string;
  isActive: boolean;
  description?: string | null;
}

export interface UnitTaxon extends Taxon {
  abbreviation: string;
  productCount?: number;
}

export const unitTaxon = (name: string, abbreviation: string): UnitTaxon => ({ ...taxon(name), abbreviation });

export const taxon = (name: string): Taxon => ({ id: `t-${name}`, name, isActive: true });

type ListRow = { id: string; name: string; isActive: boolean; abbreviation?: string; type?: string };

const LIST_KEYS = {
  categories: 'categories',
  brands: 'brands',
  'unit-measures': 'unitMeasures',
  'payment-methods': 'paymentMethods',
} as const;

type ListName = keyof typeof LIST_KEYS;

export function fakeApi() {
  const sessions = new Set<string>();
  const requests: string[] = [];
  const replies = new Map<string, { body: string; shift: Shift }>();
  const movementReplies = new Map<string, { body: string; movement: CashMovement }>();
  const saleReplies = new Map<string, { body: string; sale: Sale }>();
  const cancelReplies = new Map<string, { body: string; sale: Sale }>();
  const pendingReplies = new Map<string, { body: string; pending: PendingSale }>();
  const withdrawReplies = new Map<string, PendingSale>();
  const stockReplies = new Map<string, { body: string; movements: StockMovement[] }>();
  const receiveReplies = new Map<string, Purchase & { belowCost: PurchaseBelowCostProduct[] }>();
  const purchaseReplies = new Map<string, { body: string; purchase: Purchase }>();
  const payableReplies = new Map<string, { body: string; answer: unknown }>();
  const openingReplies = new Map<string, CustomerOpeningBalance>();
  const customerPaymentReplies = new Map<string, { body: string; answer: SplitCustomerPayment }>();
  const paymentReplies = new Map<string, { body: string; sale: Sale }>();
  const abonoReplies = new Map<string, { body: string; sale: Sale }>();
  const writeOffReplies = new Map<string, { body: string; saved: Sale | CustomerOpeningBalance }>();
  const expenseReplies = new Map<string, { body: string; expense: Expense }>();
  const loanReplies = new Map<string, { body: string; loan: Loan }>();
  const loanPaymentReplies = new Map<string, { body: string; result: { payment: LoanPayment; loan: Loan } }>();
  const customerReplies = new Map<string, CustomerDetail>();
  let next = 0;
  const api = {
    requests,
    productQueries: [] as URLSearchParams[],
    offline: false,
    offlinePaths: new Set<string>(),
    meStatus: 200,
    role: 'OWNER' as 'OWNER' | 'ADMIN',
    store: null as { id: string; name: string } | null,
    kpis: dashboardKpis(),
    kpisByStore: new Map<string, DashboardKpis>(),
    stockAlerts: [] as StockAlert[],
    stockAlertsByStore: new Map<string, StockAlert[]>(),
    failDashboard: false,
    failedDashboardPaths: new Set<string>(),
    salesByPeriod: new Map<string, SalesPoint[]>(),
    topProducts: new Map<string, TopProduct[]>(),
    cashStatus: [] as CashRow[],
    dashboardQueries: [] as URLSearchParams[],
    unclosedShifts: [] as Shift[],
    products: [] as Product[],
    details: new Map<string, ProductDetail>(),
    customers: [] as Customer[],
    creditWarnings: new Map<string, CreditWarning | number>(),
    creditWarningRequests: [] as string[],
    customerDetails: new Map<string, CustomerDetail>(),
    customerQueries: [] as URLSearchParams[],
    failCustomers: false,
    customerRequests: [] as { method: string; id: string | null; body: unknown; key: string | null }[],
    customerRefusal: null as { status: number; detail: string } | null,
    customersWithSales: new Map<string, number>(),
    customerStatistics: new Map<string, CustomerStatistics>(),
    customerPurchases: new Map<string, CustomerPurchase[]>(),
    purchaseHistoryReads: [] as string[],
    failPurchaseHistory: false,
    dropNextCustomerAnswer: false,
    failProducts: false,
    productChanges: [] as { id: string; body: UpdateProductRequest }[],
    productDeletes: [] as string[],
    productDeleteRefusal: null as string | null,
    dropNextDeleteAnswer: false,
    uploads: [] as string[],
    rejectUploads: null as { status: number; detail: string } | null,
    categories: [] as Taxon[],
    catalogRequests: [] as { method: string; path: string; body: unknown }[],
    unitsInUse: new Map<string, number>(),
    brands: [] as Taxon[],
    unitMeasures: [] as UnitTaxon[],
    productRequests: [] as { key: string | null; body: ProductRequest }[],
    dropNextProductAnswer: false,
    refuseNextProduct: null as number | null,
    classification: {} as Record<string, { categoryId?: string; brandId?: string }>,
    taxonQueries: [] as URLSearchParams[],
    pageSize: 20,
    taxonStatus: 200,
    taxonPageSize: 100,
    shiftOptions: [] as ShiftOption[],
    currentShift: null as Shift | null,
    openRequests: [] as { key: string | null; body: unknown }[],
    sentKeys: [] as string[],
    openedShifts: [] as Shift[],
    dropNextOpenAnswer: false,
    movementRequests: [] as { key: string | null; body: ShiftMovementRequest }[],
    movements: [] as CashMovement[],
    salesCount: 0,
    rejectWithdrawals: null as string | null,
    dropNextMovementAnswer: false,
    failNextWriteAnswer: null as number | null,
    dropNextAnswer: false,
    refuseNextWrite: null as { status: number; detail: string } | null,
    staleShiftReads: false,
    shiftHistory: [] as ShiftHistoryItem[],
    historyQueries: [] as URLSearchParams[],
    reports: new Map<string, ShiftReport>(),
    expectedCash: 50000,
    countRequests: [] as { id: string; key: string | null; body: unknown }[],
    closeRequests: [] as { id: string; key: string | null; body: unknown }[],
    forceCloseRequests: [] as { id: string; key: string | null; body: unknown }[],
    dropNextCloseAnswer: false,
    sellers: [] as Seller[],
    sellerRequests: [] as { method: string; id: string | null; body: unknown }[],
    paymentMethods: [] as PaymentMethod[],
    saleRequests: [] as { key: string | null; body: CreateSaleRequest }[],
    sales: [] as Sale[],
    saleQueries: [] as URLSearchParams[],
    stores: [] as ({ id: string; name: string } & Partial<Store>)[],
    storeRequests: [] as { method: string; id: string | null; body: unknown }[],
    storesWithSales: new Map<string, number>(),
    cashRegisters: [] as CashRegister[],
    cashRegisterRequests: [] as { method: string; id: string | null; body: unknown }[],
    dropNextSaleAnswer: false,
    cancelRequests: [] as { key: string | null; body: CancelSaleRequest }[],
    cancellations: 0,
    cancelDenial: null as { status: number; detail: string } | null,
    dropNextCancelAnswer: false,
    abonoRequests: [] as { saleId: string; key: string | null; body: SalePaymentRequest }[],
    rejectAbonos: null as string | null,
    dropNextAbonoAnswer: false,
    paymentChanges: [] as { method: string; paymentId: string; key: string | null; body: UpdateSalePaymentRequest | null }[],
    balances: new Map<string, CustomerBalance>(),
    pendingSales: [] as PendingSale[],
    pendingRequests: [] as { key: string | null; body: CreatePendingSaleRequest }[],
    withdrawRequests: [] as { id: string; key: string | null }[],
    decisionRequests: [] as { id: string; decision: string; key: string | null }[],
    approvalRefusal: null as string | null,
    purchases: [] as Purchase[],
    expenses: [] as Expense[],
    expenseCategories: [] as ExpenseCategory[],
    expenseQueries: [] as URLSearchParams[],
    expenseRequests: [] as { key: string | null; body: RecordExpenseRequest }[],
    expenseChanges: [] as { id: string; body: UpdateExpenseRequest }[],
    expenseRefusal: null as { status: number; detail: string } | null,
    loans: [] as Loan[],
    loansSummary: {} as Partial<LoansSummary>,
    loanRequests: [] as { key: string | null; body: RecordLoanRequest }[],
    loanPlanRequests: [] as { method: string; id: string; body: LoanPlanRequest | null }[],
    loanChanges: [] as { id: string; body: UpdateLoanRequest }[],
    lenderQueries: [] as string[],
    loanPayments: new Map<string, LoanPayment[]>(),
    loanDiscounts: new Map<string, LoanDiscount[]>(),
    loanReceipts: new Map<string, PaymentReceipt[]>(),
    loanPaymentRequests: [] as { method: string; id: string; paymentId: string | null; key: string | null; body: unknown }[],
    loanReceiptRequests: [] as { method: string; path: string; body: unknown }[],
    failLoanReceiptLinks: 0,
    failNextLoanPaymentAnswer: false,
    loanRefusal: null as { status: number; detail: string } | null,
    categoryRequests: [] as { method: string; id: string | null; body: unknown; key: string | null }[],
    stockRequests: [] as { type: string; key: string | null; body: StockEntryRequest }[],
    dropNextStockAnswer: false,
    movementLog: [] as StockMovementDetail[],
    movementQueries: [] as URLSearchParams[],
    movementDeletes: [] as string[],
    movementRefusal: null as { status: number; detail: string } | null,
    failMovements: false,
    receiveRequests: [] as { id: string; key: string | null; body: ReceivePurchaseRequest | null }[],
    dropNextReceiveAnswer: false,
    payableRequests: [] as { method: string; path: string; key: string | null; body: unknown }[],
    dropNextPayableAnswer: false,
    paymentReceipts: true,
    receiptUploads: [] as string[],
    receiptRequests: [] as { method: string; path: string; body: unknown }[],
    failReceiptUploads: 0,
    failReceiptLinks: 0,
    delayMs: 0,
    receiveBelowCost: [] as PurchaseBelowCostProduct[],
    suppliers: [] as Supplier[],
    supplierQueries: [] as URLSearchParams[],
    supplierRequests: [] as { method: string; id: string | null; body: Partial<Supplier> | null }[],
    supplierStatistics: new Map<string, SupplierStatistics>(),
    supplierPurchases: new Map<string, SupplierPurchase[]>(),
    supplierReads: [] as string[],
    failSupplierHistory: false,
    suppliersWithPurchases: new Map<string, number>(),
    purchaseRequests: [] as { key: string | null; body: CreatePurchaseRequest }[],
    dropNextPurchaseAnswer: false,
    cancelPurchaseRequests: [] as { id: string; body: unknown }[],
    assistantConnections: [] as AssistantConnection[],
    auditLogs: [] as AuditLogDetail[],
    auditQueries: [] as URLSearchParams[],
    auditDetailReads: [] as string[],
    failAudit: false,
    salesReports: new Map<string, unknown>(),
    businessType: null as 'liquor_store' | 'shoe_store' | null,
    reportQueries: [] as { report: string; query: Record<string, string> }[],
    exportQueries: [] as { report: string; query: Record<string, string> }[],
    failReports: false,
    failExports: false,
    holdReports: null as Promise<void> | null,
    holdExports: null as Promise<void> | null,
    payablesSummary: { total: 0, overdue: 0, overdueSuppliers: 0, suppliers: 0, upcoming: { amount: 0, count: 0, from: '2026-12-24', to: '2026-12-31' } } as AccountsPayableSummary,
    payableSuppliers: [] as SupplierBalance[],
    supplierAccounts: new Map<string, SupplierAccount>(),
    allocationOf: ((_supplierId: string, _amount: number) => []) as (supplierId: string, amount: number) => PaymentAllocation['lines'],
    failPayables: false,
    receivable: {
      store: null,
      summary: { total: 0, overdue: 0, customers: 0, overdueCustomers: 0, withoutCustomer: null, openingBalances: null, upcoming: { amount: 0, count: 0, from: '2026-12-28', to: '2027-01-04' } },
      customers: [],
    } as AccountsReceivable,
    receivableQueries: [] as URLSearchParams[],
    writtenOff: { store: null, summary: { count: 0, salesCount: 0, openingBalancesCount: 0, lost: 0, recovered: 0, stillLost: 0 }, rows: [] } as WrittenOffReceivables,
    writtenOffQueries: [] as URLSearchParams[],
    writtenOffExports: [] as URLSearchParams[],
    writeOffRequests: [] as { target: 'SALE' | 'OPENING_BALANCE'; id: string; method: string; key: string | null; body: { reason: string } | null }[],
    dropNextWriteOffAnswer: false,
    receivableExports: [] as URLSearchParams[],
    collectionMessages: new Map<string, CollectionMessage>(),
    collectionReads: [] as string[],
    collectionOpened: [] as string[],
    failCollection: false,
    failCollectionOpened: false,
    customerAccounts: new Map<string, CustomerAccount>(),
    accountReads: [] as string[],
    customerAllocationReads: [] as { customerId: string; amount: number }[],
    customerPaymentRequests: [] as { customerId: string; key: string | null; body: SplitCustomerPaymentRequest }[],
    customerPaymentConflict: null as (() => void) | null,
    dropNextCustomerPaymentAnswer: false,
    openingBalances: new Map<string, CustomerOpeningBalance>(),
    openingBalanceRequests: [] as { method: string; id: string | null; body: unknown; key: string | null }[],
    openingPaymentRequests: [] as { method: string; openingBalanceId: string; paymentId: string | null; key: string | null; body: unknown }[],
    failReceivable: null as number | null,
    holdReceivable: null as Promise<void> | null,
    payablesExports: 0,
    loansExports: 0,
    failLoansSummary: false,
    splitConflict: null as (() => void) | null,
    splitRequests: [] as { supplierId: string; key: string | null; body: RecordSplitSupplierPaymentRequest }[],
    allocationQueries: [] as { supplierId: string; amount: number; paymentDate: string | null }[],
    members: [] as Member[],
    memberQueries: [] as URLSearchParams[],
    memberRequests: [] as { method: string; id: string; body?: unknown }[],
    memberRefusal: null as { method: string; status: number; detail: string } | null,
    passwordRefusal: null as string | null,
    failMemberReads: false,
    dropMemberAnswer: null as string | null,
    invitations: [] as Invitation[],
    invitationRequests: [] as { method: string; id?: string; body?: unknown }[],
    invitationRefusal: null as { method: string; status: number; detail: string } | null,
    failInvitationReads: false,
    disconnectRequests: [] as { id: string; key: string | null }[],
    notices: { dueNoticeEnabled: true, email: ME.user.email, available: false },
    confirmation: { email: ME.user.email, verified: false, sent: false, available: false, needsConfirmation: false, stoppedBy: null } as EmailConfirmation,
    confirmationAfterResend: null as EmailConfirmation | null,
    noticeWrites: [] as { body: unknown; key: string | null }[],
    failNoticeWrite: false,
    resendRequests: [] as { key: string | null }[],
    resendRefusal: null as { status: number; detail: string; retryAfter?: number } | null,
    revokeAll: () => sessions.clear(),
    openSessions: () => sessions.size,
    fetch: async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const request = new Request(input, init);
      if (api.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, api.delayMs));
      const answer = await api.answer(request);
      if (!api.dropNextAnswer || !request.headers.get('idempotency-key')) return answer;
      api.dropNextAnswer = false;
      api.offline = true;
      throw new TypeError('Network request failed');
    },
    answer: async (request: Request): Promise<Response> => {
      const { pathname } = new URL(request.url);
      requests.push(`${request.method} ${pathname}`);
      const sentKey = request.headers.get('idempotency-key');
      if (sentKey) api.sentKeys.push(sentKey);
      if (api.offline || api.offlinePaths.has(pathname)) throw new TypeError('Network request failed');
      if (sentKey && api.refuseNextWrite) {
        const { status, detail } = api.refuseNextWrite;
        api.refuseNextWrite = null;
        return problem(status, detail);
      }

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
        return Response.json({
          ...ME,
          role: api.role,
          store: api.store,
          features: { paymentReceipts: api.role === 'OWNER' && api.paymentReceipts },
        });
      }
      if (pathname.startsWith('/api/v1/dashboard/')) {
        if (!valid) return problem(401, 'No autenticado');
        if (api.failDashboard || api.failedDashboardPaths.has(pathname)) return problem(500, 'Error interno');
        const query = new URL(request.url).searchParams;
        const storeId = query.get('storeId');
        api.dashboardQueries.push(new URLSearchParams([['path', pathname], ...query]));
        if (pathname === '/api/v1/dashboard/sales-by-period') {
          return Response.json({ data: api.salesByPeriod.get(query.get('period') ?? 'week') ?? [] });
        }
        if (pathname === '/api/v1/dashboard/top-products') {
          return Response.json({ data: api.topProducts.get(query.get('period') ?? 'week') ?? [] });
        }
        if (pathname === '/api/v1/dashboard/cash-status') {
          return Response.json({ date: '2026-12-11', data: api.cashStatus });
        }
        if (pathname === '/api/v1/dashboard/kpis') {
          return Response.json((storeId && api.kpisByStore.get(storeId)) || api.kpis);
        }
        return Response.json({ data: (storeId && api.stockAlertsByStore.get(storeId)) || api.stockAlerts });
      }
      if (pathname === '/api/v1/me/notice-preferences') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'Solo el propietario puede cambiar sus avisos');
        if (request.method === 'PATCH') {
          const body = (await request.json()) as { dueNoticeEnabled: boolean };
          api.noticeWrites.push({ body, key: sentKey });
          if (api.failNoticeWrite) return problem(500, 'Error interno');
          api.notices = { ...api.notices, dueNoticeEnabled: body.dueNoticeEnabled };
        }
        return Response.json(api.notices);
      }
      if (pathname === '/api/v1/me/email-confirmation') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'Solo el propietario puede confirmar su correo');
        if (request.method === 'POST') {
          api.resendRequests.push({ key: sentKey });
          const refusal = api.resendRefusal;
          if (refusal) {
            const answer = problem(refusal.status, refusal.detail);
            if (refusal.retryAfter !== undefined) answer.headers.set('retry-after', String(refusal.retryAfter));
            return answer;
          }
          if (api.confirmationAfterResend) api.confirmation = api.confirmationAfterResend;
        }
        return Response.json(api.confirmation);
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
      if (pathname === '/api/v1/invitations') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        if (request.method === 'GET') {
          return api.failInvitationReads
            ? problem(500, 'No pudimos leer las invitaciones')
            : Response.json({ data: api.invitations });
        }
        const body = (await request.json()) as CreateInvitationRequest;
        api.invitationRequests.push({ method: 'POST', body });
        const refusal = api.invitationRefusal;
        if (refusal?.method === 'POST') return problem(refusal.status, refusal.detail);
        const store = api.stores.find((item) => item.id === body.storeId) ?? null;
        const created = invitation(body.email, store && { id: store.id, name: store.name });
        api.invitations = [created, ...api.invitations.filter((item) => item.email !== body.email)];
        return Response.json(created, { status: 201 });
      }
      const invitationId = /^\/api\/v1\/invitations\/([^/]+)$/.exec(pathname)?.[1];
      if (invitationId && request.method === 'DELETE') {
        if (!valid) return problem(401, 'No autenticado');
        api.invitationRequests.push({ method: 'DELETE', id: invitationId });
        const refusal = api.invitationRefusal;
        if (refusal?.method === 'DELETE') return problem(refusal.status, refusal.detail);
        api.invitations = api.invitations.filter((item) => item.id !== invitationId);
        return new Response(null, { status: 204 });
      }
      if (pathname === '/api/v1/users' && request.method === 'GET') {
        if (!valid) return problem(401, 'No autenticado');
        const query = new URL(request.url).searchParams;
        api.memberQueries.push(query);
        const status = query.get('status');
        const wanted = status === 'active' ? 'ACTIVE' : status === 'inactive' ? 'INACTIVE' : status === 'deleted' ? 'DELETED' : null;
        const found = api.members.filter((item) => (wanted ? item.status === wanted : item.status !== 'DELETED'));
        return page<Member>(found, query, 100);
      }
      const memberRoute = /^\/api\/v1\/users\/([^/]+?)(\/password)?$/.exec(pathname);
      if (memberRoute) {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        const [, memberId = '', password] = memberRoute;
        const found = api.members.find((item) => item.id === memberId && item.status !== 'DELETED');
        if (!found) return problem(404, 'Usuario no encontrado');
        if (request.method === 'GET') return api.failMemberReads ? problem(500, 'No pudimos leer el usuario') : Response.json(found);
        const body = request.method === 'DELETE' ? undefined : ((await request.json()) as UpdateMemberRequest);
        api.memberRequests.push({ method: password ? 'PASSWORD' : request.method, id: memberId, ...(body ? { body } : {}) });
        if (api.dropMemberAnswer === request.method) throw new TypeError('Network request failed');
        const refusal = api.memberRefusal;
        if (refusal?.method === request.method) return problem(refusal.status, refusal.detail);
        if (password) {
          if (!api.passwordRefusal) return new Response(null, { status: 204 });
          return problem(422, 'Datos inválidos', { errors: [{ field: 'password', message: api.passwordRefusal }] });
        }
        const { isActive, storeId, name } = body ?? {};
        const store = api.stores.find((item) => item.id === storeId);
        const saved: Member = {
          ...found,
          ...(name !== undefined ? { name } : {}),
          ...(storeId !== undefined ? { store: store ? { id: store.id, name: store.name } : null } : {}),
          ...(isActive !== undefined ? { status: isActive ? 'ACTIVE' : 'INACTIVE' } : {}),
          ...(request.method === 'DELETE' ? { status: 'DELETED' as const } : {}),
        };
        api.members = api.members.map((item) => (item.id === memberId ? saved : item));
        return Response.json(saved);
      }
      if (pathname === '/api/v1/audit-logs' && request.method === 'GET') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'Solo el propietario puede ver la Bitácora');
        const query = new URL(request.url).searchParams;
        api.auditQueries.push(query);
        if (api.failAudit) return problem(500, 'Error interno');
        const [theme, userId, channel, from, to] = ['theme', 'userId', 'channel', 'from', 'to'].map((name) => query.get(name));
        const dayOf = (item: AuditLogDetail) => new Date(Date.parse(item.createdAt) - 5 * 3_600_000).toISOString().slice(0, 10);
        const found = api.auditLogs.filter(
          (item) =>
            (!theme || item.theme === theme) &&
            (!userId || item.user?.id === userId) &&
            (!channel || item.channel === channel) &&
            (!from || dayOf(item) >= from) &&
            (!to || dayOf(item) <= to),
        );
        return page<unknown>(
          found.map((item) => Object.fromEntries(Object.entries(item).filter(([key]) => key !== 'changes' && key !== 'link'))),
          query,
          api.pageSize,
        );
      }
      const auditId = /^\/api\/v1\/audit-logs\/([^/]+)$/.exec(pathname)?.[1];
      if (auditId) {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'Solo el propietario puede ver la Bitácora');
        api.auditDetailReads.push(auditId);
        const found = api.auditLogs.find((item) => item.id === decodeURIComponent(auditId));
        return found ? Response.json(found) : problem(404, 'Registro no encontrado');
      }
      if (pathname.startsWith('/api/v1/accounts-payable') || /^\/api\/v1\/suppliers\/[^/]+\/(accounts-payable|payment-allocation|payments)$/.test(pathname)) {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'Solo el propietario puede ver las cuentas por pagar');
        return answerPayables(request);
      }
      const report = /^\/api\/v1\/reports\/(.+?)(\/export)?$/.exec(pathname);
      if (report?.[1]) {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'Solo el propietario puede ver los reportes');
        const query = Object.fromEntries(new URL(request.url).searchParams);
        if (!report[2]) {
          api.reportQueries.push({ report: report[1], query });
          await api.holdReports;
          return api.failReports ? problem(500, 'Error interno') : Response.json(api.salesReports.get(report[1]));
        }
        api.exportQueries.push({ report: report[1], query });
        await api.holdExports;
        if (api.failExports) return problem(500, 'Error interno');
        return new Response(new Uint8Array([80, 75, 3, 4]), {
          headers: {
            'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'content-disposition': `attachment; filename="${report[1].replace('/', '-')}-${query.from}_${query.to}.xlsx"`,
          },
        });
      }
      if (pathname === '/api/v1/business-config') {
        if (!valid) return problem(401, 'No autenticado');
        return Response.json({ businessType: api.businessType, settings: [] });
      }
      if (pathname === '/api/v1/shifts/current') {
        if (!valid) return problem(401, 'No autenticado');
        return Response.json({ shift: api.staleShiftReads ? null : api.currentShift, lastSellerId: null, movements: [] });
      }
      if (pathname === '/api/v1/shifts/unclosed') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'Solo el propietario puede hacer un cierre forzado');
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
      const sellerWrite = /^\/api\/v1\/sellers(?:\/([^/]+))?$/.exec(pathname);
      if (sellerWrite && request.method !== 'GET') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        return writeSeller(request, sellerWrite[1] ? decodeURIComponent(sellerWrite[1]) : null);
      }
      const listWrite = /^\/api\/v1\/(categories|brands|unit-measures|payment-methods)(?:\/([^/]+))?$/.exec(pathname);
      if (listWrite && request.method !== 'GET') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        return writeList(request, listWrite[1] as ListName, listWrite[2] ? decodeURIComponent(listWrite[2]) : null);
      }
      if (pathname === '/api/v1/sellers' || pathname === '/api/v1/payment-methods') {
        if (!valid) return problem(401, 'No autenticado');
        const query = new URL(request.url).searchParams;
        return page<Seller | PaymentMethod>(pathname === '/api/v1/sellers' ? api.sellers : api.paymentMethods, query, 100);
      }
      const storeWrite = /^\/api\/v1\/stores(?:\/([^/]+))?$/.exec(pathname);
      if (storeWrite && request.method !== 'GET') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        return writeStore(request, storeWrite[1] ? decodeURIComponent(storeWrite[1]) : null);
      }
      const registerWrite = /^\/api\/v1\/cash-registers(?:\/([^/]+))?$/.exec(pathname);
      if (registerWrite && request.method !== 'GET') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        return writeCashRegister(request, registerWrite[1] ? decodeURIComponent(registerWrite[1]) : null);
      }
      if (registerWrite) {
        if (!valid) return problem(401, 'No autenticado');
        const query = new URL(request.url).searchParams;
        const status = query.get('status') ?? 'active';
        const found = api.cashRegisters.filter(
          (item) =>
            (api.role === 'OWNER' || item.storeId === api.store?.id) &&
            (status === 'all' || item.isActive === (status === 'active')),
        );
        return page(found, query, 100);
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
        const dayOf = (item: Sale) => new Date(Date.parse(item.saleDate) - 5 * 3_600_000).toISOString().slice(0, 10);
        const found = api.sales.filter(
          (item) =>
            (!status || (status === 'OVERDUE' ? item.overdue : item.status === status)) &&
            (!from || dayOf(item) >= from) &&
            (!to || dayOf(item) <= to) &&
            (!storeId || item.store.id === storeId),
        );
        const overdue =
          status === 'OVERDUE'
            ? {
                total: found.reduce((sum, item) => sum + item.balance, 0),
                salesCount: found.length,
                customersCount: new Set(found.flatMap((item) => (item.customer ? [item.customer.id] : []))).size,
                withoutCustomerCount: found.filter((item) => !item.customer).length,
              }
            : null;
        const body = (await page<SaleSummary>(found.map(toSummary), query, api.pageSize).json()) as object;
        return Response.json({ ...body, overdue });
      }
      const writtenSale = /^\/api\/v1\/sales\/([^/]+)\/write-off$/.exec(pathname)?.[1];
      if (writtenSale) return answerSaleWriteOff(request, decodeURIComponent(writtenSale));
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
        if (body.amount > (found.writeOff?.stillLost ?? found.balance)) return problem(422, 'El abono supera el saldo por cobrar');
        const method = api.paymentMethods.find((candidate) => candidate.id === body.paymentMethodId);
        if (!method) throw new Error(`medio de pago desconocido ${body.paymentMethodId}`);
        const balance = found.balance - body.amount;
        const saved: Sale = {
          ...found,
          status: balance === 0 ? 'PAID' : found.status,
          overdue: balance === 0 ? false : found.overdue,
          paid: found.paid + body.amount,
          balance,
          writeOff: found.writeOff && {
            ...found.writeOff,
            recovered: found.writeOff.recovered + body.amount,
            stillLost: found.writeOff.stillLost - body.amount,
          },
          payments: [
            ...found.payments,
            {
              id: `ab-${found.payments.length + 1}`,
              amount: body.amount,
              reference: body.reference ?? null,
              notes: body.notes ?? null,
              paymentDate: '2026-12-10T15:00:00.000Z',
              shiftId: shift.id,
              shiftStatus: shift.status,
              lockReason: null,
              paymentMethod: { id: method.id, name: method.name, type: method.type },
              recovered: found.writeOff !== null,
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
      const [, changedSale, changedPayment] = /^\/api\/v1\/sales\/([^/]+)\/payments\/([^/]+)$/.exec(pathname) ?? [];
      if (changedSale && changedPayment && (request.method === 'PATCH' || request.method === 'DELETE')) {
        if (!valid) return problem(401, 'No autenticado');
        const key = request.headers.get('idempotency-key');
        const body = request.method === 'PATCH' ? ((await request.json()) as UpdateSalePaymentRequest) : null;
        api.paymentChanges.push({ method: request.method, paymentId: changedPayment, key, body });
        const sent = JSON.stringify({ changedPayment, body });
        const replay = key ? paymentReplies.get(key) : undefined;
        if (replay) {
          if (replay.body !== sent) return problem(422, 'Esta Idempotency-Key ya se usó con otra petición');
          return Response.json(replay.sale);
        }
        const found = api.sales.find((item) => item.id === changedSale);
        const payment = found?.payments.find((item) => item.id === changedPayment);
        if (!found || !payment) return problem(404, 'Abono no encontrado');
        const payments = body
          ? found.payments.map((item) => (item.id === payment.id ? { ...item, ...body } : item))
          : found.payments.filter((item) => item.id !== payment.id);
        const paid = payments.reduce((sum, item) => sum + item.amount, 0);
        const balance = found.total - paid;
        const saved: Sale = { ...found, payments, paid, balance, status: balance === 0 ? 'PAID' : 'CREDIT' };
        api.sales = api.sales.map((item) => (item.id === saved.id ? saved : item));
        if (key) paymentReplies.set(key, { body: sent, sale: saved });
        if (api.failNextWriteAnswer) return failWrite();
        return Response.json(saved);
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
          writeOff: null,
          shiftId: shift.id,
          cashInClosedShifts: 0,
          store: shift.store,
          seller: { id: body.sellerId, name: seller?.name ?? '' },
          customer: buyer ? saleCustomer({ id: buyer.id, name: `${buyer.firstName} ${buyer.lastName}` }) : null,
          createdBy: { id: ME.user.id, name: ME.user.name },
          itemsCount: lines.length,
          subtotal: total,
          items: lines.map(({ item, product }, index) =>
            saleLine({
              id: `i-${index}`,
              productId: product.id,
              productName: product.name,
              quantity: item.quantity,
              unitPrice: product.salePrice,
              subtotal: item.quantity * product.salePrice,
            }),
          ),
          payments: body.payments.map((payment, index) => ({
            id: `pg-${index}`,
            amount: payment.amount,
            reference: null,
            notes: null,
            paymentDate: '2026-12-09T15:00:00.000Z',
            shiftId: shift.id,
            shiftStatus: shift.status,
            lockReason: null,
            paymentMethod: methodOf(payment.paymentMethodId),
            recovered: false,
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
      const warningOf = /^\/api\/v1\/customers\/([^/]+)\/credit-warning$/.exec(pathname)?.[1];
      if (warningOf) {
        if (!valid) return problem(401, 'No autenticado');
        const id = decodeURIComponent(warningOf);
        api.creditWarningRequests.push(id);
        const warning = api.creditWarnings.get(id);
        if (typeof warning === 'number') return problem(warning, 'Ocurrió un error inesperado');
        return Response.json(warning ?? { overdue: 0, lost: 0, store: null });
      }
      const balanceOf = /^\/api\/v1\/customers\/([^/]+)\/balance$/.exec(pathname)?.[1];
      if (balanceOf) {
        if (!valid) return problem(401, 'No autenticado');
        return Response.json(api.balances.get(decodeURIComponent(balanceOf)) ?? { balance: 0, sales: [], payments: [] });
      }
      if (pathname.startsWith('/api/v1/accounts-receivable')) {
        if (!valid) return problem(401, 'No autenticado');
        await api.holdReceivable;
        if (api.failReceivable) return problem(api.failReceivable, 'Ocurrió un error inesperado');
        const url = new URL(request.url);
        if (pathname === '/api/v1/accounts-receivable') {
          api.receivableQueries.push(url.searchParams);
          return Response.json(api.receivable);
        }
        if (pathname === '/api/v1/accounts-receivable/written-off') {
          api.writtenOffQueries.push(url.searchParams);
          return Response.json(api.writtenOff);
        }
        if (pathname === '/api/v1/accounts-receivable/written-off/export') {
          api.writtenOffExports.push(url.searchParams);
          return new Response(new Uint8Array([80, 75, 3, 4]), {
            headers: {
              'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'content-disposition': 'attachment; filename="saldos-perdidos-28-dic-2026.xlsx"',
            },
          });
        }
        if (pathname === '/api/v1/accounts-receivable/export') {
          api.receivableExports.push(url.searchParams);
          return new Response(new Uint8Array([80, 75, 3, 4]), {
            headers: {
              'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'content-disposition': 'attachment; filename="cuentas-por-cobrar-28-dic-2026.xlsx"',
            },
          });
        }
        const collection = /^\/api\/v1\/accounts-receivable\/customers\/([^/]+)\/collection-message(\/opened)?$/.exec(pathname);
        if (collection?.[1]) {
          const customerId = decodeURIComponent(collection[1]);
          if (collection[2]) {
            if (api.failCollectionOpened) return problem(500, 'Error interno');
            api.collectionOpened.push(customerId);
            return Response.json({ openedAt: '2026-12-28T15:00:00.000Z' }, { status: 201 });
          }
          api.collectionReads.push(customerId);
          if (api.failCollection) return problem(500, 'Error interno');
          const message = api.collectionMessages.get(customerId);
          return message ? Response.json(message) : problem(404, 'Cliente no encontrado');
        }
        const split = /^\/api\/v1\/accounts-receivable\/customers\/([^/]+)\/(payment-allocation|payments)$/.exec(pathname);
        if (split?.[1]) return answerCustomerPayment(request, decodeURIComponent(split[1]), split[2] ?? '');
        if (pathname === '/api/v1/accounts-receivable/opening-balances' && request.method === 'POST') return createOpeningBalance(request);
        const writtenOpening = /^\/api\/v1\/accounts-receivable\/opening-balances\/([^/]+)\/write-off$/.exec(pathname)?.[1];
        if (writtenOpening) return answerOpeningWriteOff(request, decodeURIComponent(writtenOpening));
        const opening = /^\/api\/v1\/accounts-receivable\/opening-balances\/([^/]+)(?:\/payments(?:\/([^/]+))?)?$/.exec(pathname);
        if (opening?.[1]) return answerOpeningBalance(request, decodeURIComponent(opening[1]), opening[2] ? decodeURIComponent(opening[2]) : null);
        const target = decodeURIComponent(pathname.split('/').at(-1) ?? '');
        api.accountReads.push(target);
        const account = api.customerAccounts.get(target);
        if (account) return Response.json(account);
        const known = api.customers.find((item) => item.id === target);
        if (!known) return problem(404, 'Cliente no encontrado');
        const none = { amount: 0, count: 0, from: '2026-12-28', to: '2027-01-04' };
        return Response.json({
          customer: { ...known, createdAt: '2026-12-01T15:00:00.000Z' },
          store: null,
          summary: { balance: 0, overdue: 0, salesCount: 0, openingBalancesCount: 0, storesCount: 0, upcoming: none },
          debts: [],
          writtenOff: { summary: { count: 0, salesCount: 0, openingBalancesCount: 0, lost: 0, recovered: 0, stillLost: 0 }, rows: [] },
          payments: [],
        });
      }
      const [, buyer, reading] = /^\/api\/v1\/customers\/([^/]+)\/(statistics|purchases)$/.exec(pathname) ?? [];
      if (buyer) {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        api.purchaseHistoryReads.push(reading ?? '');
        if (api.failPurchaseHistory) return problem(500, 'Error interno');
        const id = decodeURIComponent(buyer);
        if (reading === 'statistics') {
          return Response.json(
            api.customerStatistics.get(id) ?? {
              totalPurchases: 0,
              totalSpent: 0,
              averagePurchase: 0,
              lastPurchaseDate: null,
              favoriteProducts: [],
            },
          );
        }
        const limit = Number(new URL(request.url).searchParams.get('limit') ?? 20);
        const found = api.customerPurchases.get(id) ?? [];
        return Response.json({ data: found.slice(0, limit), pageInfo: { nextCursor: found.length > limit ? 'mas' : null } });
      }
      const customerWrite = /^\/api\/v1\/customers(?:\/([^/]+))?$/.exec(pathname);
      if (customerWrite && request.method !== 'GET') {
        if (!valid) return problem(401, 'No autenticado');
        const id = customerWrite[1] ? decodeURIComponent(customerWrite[1]) : null;
        if (id && api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        const key = request.headers.get('idempotency-key');
        const body = request.method === 'DELETE' ? null : ((await request.json()) as Partial<CustomerDetail>);
        api.customerRequests.push({ method: request.method, id, body, key });
        if (api.customerRefusal) return problem(api.customerRefusal.status, api.customerRefusal.detail);
        const save = (saved: CustomerDetail) => {
          api.customerDetails.set(saved.id, saved);
          const at = api.customers.findIndex((item) => item.id === saved.id);
          if (at < 0) api.customers = [...api.customers, saved];
          else api.customers = api.customers.map((item) => (item.id === saved.id ? saved : item));
        };
        if (!id) {
          const replay = key ? customerReplies.get(key) : undefined;
          if (replay) return Response.json(replay, { status: 201 });
          const taken = (field: 'document' | 'email') =>
            body?.[field] && api.customers.some((item) => item[field] === body[field]);
          if (taken('email')) return problem(409, 'Ya existe un cliente con ese email');
          if (taken('document')) return problem(409, 'Ya existe un cliente con ese documento');
          const created = customerDetail(body?.firstName ?? '', body?.lastName ?? '', body ?? {});
          save(created);
          if (key) customerReplies.set(key, created);
          if (api.dropNextCustomerAnswer) {
            api.dropNextCustomerAnswer = false;
            api.offline = true;
            throw new TypeError('Network request failed');
          }
          return Response.json(created, { status: 201 });
        }
        const found = api.customerDetails.get(id);
        if (!found) return problem(404, 'Cliente no encontrado');
        if (request.method === 'DELETE') {
          const sales = api.customersWithSales.get(id);
          if (sales) {
            return problem(
              422,
              `No se puede eliminar el cliente porque tiene ${sales} venta(s) asociada(s). Desactívelo en su lugar.`,
            );
          }
          api.customerDetails.delete(id);
          api.customers = api.customers.filter((item) => item.id !== id);
          return Response.json({ id });
        }
        const changed = { ...found, ...body };
        save(changed);
        return Response.json(changed);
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
        const status = api.role === 'OWNER' ? (query.get('status') ?? 'active') : 'active';
        const found = api.customers.filter(
          (item) =>
            (status === 'all' || item.isActive === (status === 'active')) &&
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
        const form = (await request.formData()) as unknown as { get(name: string): Blob | null };
        const file = form.get('file');
        if (!file) return problem(400, 'Falta el archivo');
        if (api.rejectUploads) return problem(api.rejectUploads.status, api.rejectUploads.detail);
        api.uploads.push(await file.text());
        const key = `o1/products/foto-${api.uploads.length}.webp`;
        return Response.json({ key, url: `https://api.pos.test/api/v1/images/${key}` }, { status: 201 });
      }
      if (pathname === '/api/v1/payment-receipts' && request.method === 'POST') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        const form = (await request.formData()) as unknown as { get(name: string): Blob | null };
        const file = form.get('file');
        if (!file) return problem(400, 'Falta el archivo');
        api.receiptRequests.push({ method: 'POST', path: 'payment-receipts', body: null });
        if (api.failReceiptUploads > 0) {
          api.failReceiptUploads -= 1;
          return problem(503, 'Servicio no disponible');
        }
        api.receiptUploads.push(await file.text());
        return Response.json({ key: `o1/payment-receipts/soporte-${api.receiptUploads.length}.webp` }, { status: 201 });
      }
      const receiptPath = /^\/api\/v1\/purchases\/([^/]+)\/payments\/([^/]+)\/receipts(?:\/([^/]+))?$/.exec(pathname);
      if (receiptPath) {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        return writeReceipt(request, receiptPath[1] ?? '', receiptPath[2] ?? '', receiptPath[3]);
      }
      const movementPath = /^\/api\/v1\/stock-movements(?:\/([0-9a-z-]+))?$/.exec(pathname);
      if (movementPath && (request.method === 'GET' || request.method === 'DELETE')) {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        const [, movementId] = movementPath;
        const found = api.movementLog.find((item) => item.id === movementId);
        if (request.method === 'DELETE') {
          api.movementDeletes.push(movementId ?? '');
          if (api.movementRefusal) return problem(api.movementRefusal.status, api.movementRefusal.detail);
          if (!found) return problem(404, 'Movimiento de stock no encontrado');
          api.movementLog = api.movementLog.filter((item) => item.id !== found.id);
          return Response.json({ productId: found.product.id, currentStock: found.previousStock });
        }
        if (movementId) return found ? Response.json(found) : problem(404, 'Movimiento de stock no encontrado');
        const query = new URL(request.url).searchParams;
        api.movementQueries.push(query);
        if (api.failMovements) return problem(500, 'Error interno');
        const [type, productId, userId, from, to] = ['type', 'productId', 'userId', 'from', 'to'].map((name) => query.get(name));
        const search = query.get('search')?.toLowerCase() ?? '';
        const dayOf = (item: StockMovement) => new Date(Date.parse(item.createdAt) - 5 * 3_600_000).toISOString().slice(0, 10);
        const matching = api.movementLog
          .filter(
            (item) =>
              (!type || item.type === type) &&
              (!productId || item.product.id === productId) &&
              (!userId || item.user?.id === userId) &&
              (!from || dayOf(item) >= from) &&
              (!to || dayOf(item) <= to) &&
              [item.reason, item.reference, item.product.name].some((field) => field?.toLowerCase().includes(search)),
          )
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        const start = Number(query.get('cursor') ?? 0);
        const end = start + api.pageSize;
        return Response.json({
          data: matching
            .slice(start, end)
            .map((item) => Object.fromEntries(Object.entries(item).filter(([key]) => key !== 'source' && key !== 'deletion'))),
          pageInfo: { nextCursor: end < matching.length ? String(end) : null },
          summary: { count: matching.length },
        });
      }
      const stockType = /^\/api\/v1\/stock-movements\/(entries|exits|adjustments)$/.exec(pathname)?.[1];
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
        const short = body.items.find(({ productId, quantity }) => quantity > (api.details.get(productId)?.currentStock ?? 0));
        if (stockType === 'exits' && short) {
          const found = api.details.get(short.productId);
          return problem(409, `Stock insuficiente para ${found?.name}. Disponible: ${found?.currentStock}, Requerido: ${short.quantity}`);
        }
        const nextStock = (quantity: number) => (stock: number) =>
          stockType === 'entries' ? stock + quantity : stockType === 'exits' ? stock - quantity : quantity;
        const movements = body.items.map(({ productId, quantity }): StockMovement => ({
          id: `sm-${++next}`,
          type: stockType === 'entries' ? 'IN' : stockType === 'exits' ? 'OUT' : 'ADJUSTMENT',
          quantity,
          ...moveStock(productId, nextStock(quantity)),
          reason: body.reason ?? null,
          reference: body.reference ?? null,
          storeId: null,
          createdAt: new Date().toISOString(),
          product: { id: productId, name: api.details.get(productId)?.name ?? '', sku: null, imageUrl: null },
          user: { id: ME.user.id, name: ME.user.name, email: ME.user.email },
        }));
        api.movementLog.push(...movements.map((movement) => ({ ...movement, source: null, deletion: { allowed: true, reason: null } })));
        stockReplies.set(key, { body: JSON.stringify(body), movements });
        if (api.dropNextStockAnswer) {
          api.dropNextStockAnswer = false;
          api.offline = true;
          throw new TypeError('Network request failed');
        }
        return Response.json({ movements }, { status: 201 });
      }
      if (pathname === '/api/v1/loans/export' && request.method === 'GET') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        api.loansExports += 1;
        await api.holdExports;
        if (api.failExports) return problem(500, 'Error interno');
        return new Response(new Uint8Array([80, 75, 3, 4]), {
          headers: {
            'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'content-disposition': 'attachment; filename="prestamos-26-dic-2026.xlsx"',
          },
        });
      }
      if ((pathname === '/api/v1/loans' || pathname === '/api/v1/loans/summary') && request.method === 'GET') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        if (api.failLoansSummary && pathname.endsWith('/summary')) return problem(500, 'Error interno');
        const open = api.loans.filter((item) => item.status === 'OPEN');
        const paid = api.loans.filter((item) => item.status === 'PAID');
        const planned = open.filter((item) => item.plan);
        const owed = (item: Loan) => item.plan?.overdue ?? 0;
        const today = dayKey(new Date());
        const summary: LoansSummary = {
          outstanding: open.reduce((sum, item) => sum + item.outstanding, 0),
          open: open.length,
          paid: paid.length,
          withPlan: planned.length,
          overdue: { amount: planned.reduce((sum, item) => sum + owed(item), 0), count: 0, lines: [] },
          today: { amount: 0, count: 0 },
          upcoming: { from: today, to: today, amount: 0, count: 0, lines: [] },
          ...api.loansSummary,
        };
        if (pathname.endsWith('/summary')) return Response.json(summary);
        const byOverdue = [...open].sort((a, b) => owed(b) - owed(a));
        return Response.json({ summary, data: [...byOverdue, ...paid] });
      }
      if (pathname === '/api/v1/loans/lenders' && request.method === 'GET') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        const q = (new URL(request.url).searchParams.get('q') ?? '').toLowerCase();
        api.lenderQueries.push(q);
        const counts = new Map<string, number>();
        for (const item of api.loans) counts.set(item.lender, (counts.get(item.lender) ?? 0) + 1);
        const data = [...counts]
          .filter(([name]) => name.toLowerCase().includes(q))
          .map(([name, loans]) => ({ name, loans }));
        return Response.json({ data });
      }
      if (pathname === '/api/v1/loans' && request.method === 'POST') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        const key = request.headers.get('idempotency-key');
        const body = (await request.json()) as RecordLoanRequest;
        api.loanRequests.push({ key, body });
        if (!key) return problem(400, 'Falta el encabezado Idempotency-Key');
        const replay = loanReplies.get(key);
        if (replay) {
          if (replay.body !== JSON.stringify(body)) return problem(422, 'Esta Idempotency-Key ya se usó con otra petición');
          return Response.json(replay.loan, { status: 201 });
        }
        if (api.loanRefusal) return problem(api.loanRefusal.status, api.loanRefusal.detail);
        const saved = loan(`ln-${api.loans.length + 1}`, {
          ...loanFields(body),
          ...(body.plan ? { plan: planFor(body.plan, body.principal) } : {}),
        });
        api.loans.push(saved);
        loanReplies.set(key, { body: JSON.stringify(body), loan: saved });
        if (api.failNextWriteAnswer) return failWrite();
        return Response.json(saved, { status: 201 });
      }
      const loanPaymentPath = /^\/api\/v1\/loans\/([^/]+)\/payments(?:\/([^/]+))?$/.exec(pathname);
      if (loanPaymentPath) {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        return writeLoanPayment(request, loanPaymentPath[1] ?? '', loanPaymentPath[2] ?? null);
      }
      const loanAdjustmentPath = /^\/api\/v1\/loans\/([^/]+)\/(prepayments|discounts)(?:\/([^/]+))?$/.exec(pathname);
      if (loanAdjustmentPath) {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        const kind = loanAdjustmentPath[2] === 'discounts' ? 'discounts' : 'prepayments';
        return writeLoanAdjustment(request, loanAdjustmentPath[1] ?? '', kind, loanAdjustmentPath[3] ?? null);
      }
      const loanReceiptPath = /^\/api\/v1\/loans\/([^/]+)(?:\/payments\/([^/]+))?\/receipts(?:\/([^/]+))?$/.exec(pathname);
      if (loanReceiptPath) {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        return writeLoanReceipt(request, loanReceiptPath[1] ?? '', loanReceiptPath[2] ?? null, loanReceiptPath[3] ?? null);
      }
      const loanPlanId = /^\/api\/v1\/loans\/([^/]+)\/plan$/.exec(pathname)?.[1];
      if (loanPlanId) {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        const found = api.loans.find((item) => item.id === loanPlanId);
        if (!found) return problem(404, 'Préstamo no encontrado');
        const body = request.method === 'POST' ? ((await request.json()) as LoanPlanRequest) : null;
        api.loanPlanRequests.push({ method: request.method, id: loanPlanId, body });
        if (api.loanRefusal) return problem(api.loanRefusal.status, api.loanRefusal.detail);
        const saved: Loan = { ...found, plan: body ? planFor(body, found.planCapital) : null };
        api.loans = api.loans.map((item) => (item.id === loanPlanId ? saved : item));
        return Response.json(refigureLoan(loanPlanId));
      }
      const loanId = /^\/api\/v1\/loans\/([^/]+)$/.exec(pathname)?.[1];
      if (loanId) {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        const found = api.loans.find((item) => item.id === loanId);
        if (!found) return problem(404, 'Préstamo no encontrado');
        if (request.method === 'GET') return Response.json(loanDetail(found));
        if (api.loanRefusal) return problem(api.loanRefusal.status, api.loanRefusal.detail);
        if (request.method === 'DELETE') {
          if (!found.canDelete) return problem(409, 'Un préstamo con pagos o rebajas no se puede borrar');
          api.loans = api.loans.filter((item) => item.id !== loanId);
          return Response.json({ id: loanId });
        }
        const body = (await request.json()) as UpdateLoanRequest;
        api.loanChanges.push({ id: loanId, body });
        const saved: Loan = { ...found, ...loanFields(body) };
        api.loans = api.loans.map((item) => (item.id === loanId ? saved : item));
        return Response.json(saved);
      }
      if (pathname === '/api/v1/expense-categories' && request.method === 'GET') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        const query = new URL(request.url).searchParams;
        const status = query.get('status') ?? 'active';
        return page(api.expenseCategories.filter((item) => status === 'all' || item.isActive), query, 100);
      }
      const categoryId = /^\/api\/v1\/expense-categories(?:\/([^/]+))?$/.exec(pathname);
      if (categoryId) {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        return writeExpenseCategory(request, categoryId[1] ?? null);
      }
      if (pathname === '/api/v1/expenses' && request.method === 'GET') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        const query = new URL(request.url).searchParams;
        api.expenseQueries.push(query);
        const [from, to, categoryId, storeId] = ['from', 'to', 'categoryId', 'storeId'].map((name) => query.get(name));
        const found = api.expenses
          .filter(
            (item) =>
              (!from || item.expenseDate >= from) &&
              (!to || item.expenseDate <= to) &&
              (!categoryId || item.category.id === categoryId) &&
              (!storeId || (storeId === 'none' ? item.store === null : item.store?.id === storeId)),
          )
          .sort((a, b) => b.expenseDate.localeCompare(a.expenseDate));
        const start = Number(query.get('cursor') ?? 0);
        const end = start + Math.min(Number(query.get('limit') ?? 20), api.pageSize);
        return Response.json({
          data: found.slice(start, end),
          pageInfo: { nextCursor: end < found.length ? String(end) : null },
          summary: { count: found.length, total: found.reduce((sum, item) => sum + item.amount, 0) },
        });
      }
      if (pathname === '/api/v1/expenses' && request.method === 'POST') {
        if (!valid) return problem(401, 'No autenticado');
        const key = request.headers.get('idempotency-key');
        const body = (await request.json()) as RecordExpenseRequest;
        api.expenseRequests.push({ key, body });
        if (!key) return problem(400, 'Falta el encabezado Idempotency-Key');
        const replay = expenseReplies.get(key);
        if (replay) {
          if (replay.body !== JSON.stringify(body)) return problem(422, 'Esta Idempotency-Key ya se usó con otra petición');
          return Response.json(replay.expense, { status: 201 });
        }
        if (api.expenseRefusal) return problem(api.expenseRefusal.status, api.expenseRefusal.detail);
        const saved = expense(`ex-${api.expenses.length + 1}`, expenseFields(body));
        api.expenses.push(saved);
        expenseReplies.set(key, { body: JSON.stringify(body), expense: saved });
        if (api.failNextWriteAnswer) return failWrite();
        return Response.json(saved, { status: 201 });
      }
      const expenseId = /^\/api\/v1\/expenses\/([^/]+)$/.exec(pathname)?.[1];
      if (expenseId) {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        const found = api.expenses.find((item) => item.id === expenseId);
        if (!found) return problem(404, 'Gasto no encontrado');
        if (api.expenseRefusal) return problem(api.expenseRefusal.status, api.expenseRefusal.detail);
        if (request.method === 'DELETE') {
          api.expenses = api.expenses.filter((item) => item.id !== expenseId);
          return Response.json({ id: expenseId });
        }
        const body = (await request.json()) as UpdateExpenseRequest;
        api.expenseChanges.push({ id: expenseId, body });
        const saved: Expense = { ...found, ...expenseFields(body) };
        api.expenses = api.expenses.map((item) => (item.id === expenseId ? saved : item));
        return Response.json(saved);
      }
      const [, supplierOf, supplierReading] = /^\/api\/v1\/suppliers\/([^/]+)\/(statistics|purchases)$/.exec(pathname) ?? [];
      if (supplierOf) {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        api.supplierReads.push(supplierReading ?? '');
        if (api.failSupplierHistory) return problem(500, 'Error interno');
        const id = decodeURIComponent(supplierOf);
        if (supplierReading === 'statistics') {
          return Response.json(
            api.supplierStatistics.get(id) ?? {
              totalPurchases: 0,
              totalSpent: 0,
              averagePurchase: 0,
              lastPurchaseDate: null,
            },
          );
        }
        const limit = Number(new URL(request.url).searchParams.get('limit') ?? 20);
        const found = api.supplierPurchases.get(id) ?? [];
        return Response.json({ data: found.slice(0, limit), pageInfo: { nextCursor: found.length > limit ? 'mas' : null } });
      }
      const supplierWrite = /^\/api\/v1\/suppliers(?:\/([^/]+))?$/.exec(pathname);
      if (supplierWrite && request.method !== 'GET') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        return writeSupplier(request, supplierWrite[1] ? decodeURIComponent(supplierWrite[1]) : null);
      }
      if (pathname === '/api/v1/suppliers') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        const query = new URL(request.url).searchParams;
        api.supplierQueries.push(query);
        const search = query.get('search')?.toLowerCase() ?? '';
        const status = query.get('status') ?? 'active';
        const found = api.suppliers.filter(
          (item) =>
            (status === 'all' || item.isActive === (status === 'active')) &&
            [item.name, item.email, item.taxId].some((text) => text?.toLowerCase().includes(search)),
        );
        return page(found, query, api.pageSize);
      }
      if (pathname === '/api/v1/purchases' && request.method === 'POST') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        return createPurchase(request);
      }
      const cancelledPurchase = /^\/api\/v1\/purchases\/([^/]+)\/cancel$/.exec(pathname)?.[1];
      if (cancelledPurchase && request.method === 'POST') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        api.cancelPurchaseRequests.push({ id: cancelledPurchase, body: await request.json() });
        const found = api.purchases.find((item) => item.id === cancelledPurchase);
        if (!found) return problem(404, 'Compra no encontrada');
        if (found.status === 'CANCELLED') return problem(409, 'La compra ya está cancelada');
        if (found.status === 'RECEIVED') return problem(409, 'No se puede cancelar una compra recibida');
        if (derivePayables(found).paid > 0) {
          return problem(409, 'La compra tiene pagos registrados. Para cancelarla, primero borra sus pagos');
        }
        const cancelled: Purchase = { ...found, status: 'CANCELLED' };
        api.purchases = api.purchases.map((item) => (item.id === cancelled.id ? cancelled : item));
        return Response.json(cancelled);
      }
      if (pathname === '/api/v1/purchases') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        const query = new URL(request.url).searchParams;
        const status = query.get('status');
        const paymentStatus = query.get('paymentStatus');
        const overdue = query.get('overdue') === 'true';
        const kind = query.get('kind') ?? 'PURCHASE';
        const supplierId = query.get('supplierId');
        const found = api.purchases
          .map(derivePayables)
          .filter((item) => item.kind === kind)
          .filter((item) => !supplierId || item.supplier.id === supplierId)
          .filter((item) => !status || item.status === status)
          .filter((item) => !paymentStatus || item.paymentStatus === paymentStatus)
          .filter((item) => !overdue || item.overdue > 0);
        return page(found.map(toPurchaseSummary), query, api.pageSize);
      }
      const receiveId = /^\/api\/v1\/purchases\/([^/]+)\/receive$/.exec(pathname)?.[1];
      if (receiveId && request.method === 'POST') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        const key = request.headers.get('idempotency-key');
        const terms = (await request.json().catch(() => null)) as ReceivePurchaseRequest | null;
        api.receiveRequests.push({ id: receiveId, key, body: terms });
        if (!key) return problem(400, 'Falta el encabezado Idempotency-Key');
        const replay = receiveReplies.get(key);
        if (replay) return Response.json(replay);
        const found = api.purchases.find((item) => item.id === receiveId);
        if (!found) return problem(404, 'Compra no encontrada');
        if (found.status !== 'PENDING') return problem(409, 'Solo se pueden recibir compras pendientes');
        const remaining = Math.max(Math.round(found.total * 100) - sumCents(found.payments), 0) / 100;
        const day = new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10);
        const payments = [...found.payments];
        if (terms?.payment) {
          const method = api.paymentMethods.find((item) => item.id === terms.payment?.paymentMethodId);
          if (!method || method.type === 'CREDIT') return problem(422, 'El medio de pago no existe o está inactivo');
          const amount = terms.payment.amount ?? remaining;
          if (!(amount > 0)) return problem(422, 'El monto debe ser mayor a 0');
          if (Math.round(amount * 100) > Math.round(remaining * 100)) {
            return problem(422, `El pago supera lo que falta por pagar: ${expenseMoney.format(remaining)}`);
          }
          payments.push({
            id: `sp-r${api.receiveRequests.length}`,
            paymentDate: day,
            amount,
            paymentMethod: { id: method.id, name: method.name, type: method.type },
            notes: null,
            createdBy: { id: 'u-owner', name: 'Eliab' },
            createdAt: '2026-12-24T15:00:00.000Z',
            receipts: [],
          });
        }
        const owed = Math.max(Math.round(found.total * 100) - sumCents(payments), 0) / 100;
        const rule = terms?.plan && owed > 0 ? terms.plan : null;
        const stored: Purchase = derivePayables({
          ...found,
          status: 'RECEIVED',
          receivedDate: '2026-12-11T15:00:00.000Z',
          payments,
          paymentStatus: owed > 0 ? 'OWING' : 'PAID',
          plan: rule
            ? { frequency: rule.frequency, installmentAmount: rule.frequency === 'ONCE' ? null : (rule.installmentAmount ?? null), firstDate: rule.firstDate }
            : null,
        });
        const received = { ...stored, belowCost: api.receiveBelowCost };
        api.purchases = api.purchases.map((item) => (item.id === stored.id ? stored : item));
        for (const item of received.items) moveStock(item.productId, (stock) => stock + item.quantity);
        receiveReplies.set(key, received);
        if (api.dropNextReceiveAnswer) {
          api.dropNextReceiveAnswer = false;
          api.offline = true;
          throw new TypeError('Network request failed');
        }
        return Response.json(received);
      }
      const opening = /^\/api\/v1\/opening-balances(?:\/([^/]+))?$/.exec(pathname);
      if (opening) {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        return writeOpening(request, opening[1] ?? null);
      }
      const stillOwed = /^\/api\/v1\/purchases\/([^/]+)\/still-owed$/.exec(pathname)?.[1];
      if (stillOwed) {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        return writeStillOwed(request, stillOwed);
      }
      const payable = /^\/api\/v1\/purchases\/([^/]+)\/(payments|discounts|payment-plan)(?:\/([^/]+))?$/.exec(pathname);
      if (payable) {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        return writePayable(request, payable[1] ?? '', payable[2] ?? '', payable[3]);
      }
      const purchaseId = /^\/api\/v1\/purchases\/([^/]+)$/.exec(pathname)?.[1];
      if (purchaseId) {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        const found = api.purchases.find((item) => item.id === purchaseId);
        return found ? Response.json(derivePayables(found)) : problem(404, 'Compra no encontrada');
      }
      const detailId = /^\/api\/v1\/products\/([^/]+)$/.exec(pathname)?.[1];
      if (detailId) {
        if (!valid) return problem(401, 'No autenticado');
        if (api.failProducts) return problem(500, 'Error interno');
        const found = api.details.get(decodeURIComponent(detailId));
        if (request.method === 'DELETE') return deleteProduct(found);
        if (!found || (api.role !== 'OWNER' && !found.isActive)) return problem(404, 'No existe ese producto');
        if (request.method !== 'PATCH') return Response.json(api.role === 'OWNER' ? found : withoutCost(found));
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        const body = (await request.json()) as UpdateProductRequest;
        api.productChanges.push({ id: found.id, body });
        const saved: ProductDetail = {
          ...found,
          ...(body.salePrice !== undefined
            ? {
                salePrice: body.salePrice,
                ...(found.costPrice !== undefined ? { lossPerUnit: lossOf(found.costPrice, body.salePrice) } : {}),
              }
            : {}),
          ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
          ...(body.imageKey ? { imageUrl: `https://api.pos.test/api/v1/images/${body.imageKey}` } : {}),
        };
        api.details.set(saved.id, saved);
        api.products = api.products.map((item) =>
          item.id === saved.id
            ? {
                ...item,
                salePrice: saved.salePrice,
                lossPerUnit: saved.lossPerUnit,
                imageUrl: saved.imageUrl,
                isActive: saved.isActive,
              }
            : item,
        );
        return Response.json(saved);
      }
      if (pathname === '/api/v1/products' && request.method === 'POST') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        return createProduct(request);
      }
      if (pathname === '/api/v1/unit-measures') {
        if (!valid) return problem(401, 'No autenticado');
        return page(api.unitMeasures, new URL(request.url).searchParams, api.taxonPageSize);
      }
      if (pathname === '/api/v1/products') {
        if (!valid) return problem(401, 'No autenticado');
        if (api.failProducts) return problem(500, 'Error interno');
        const query = new URL(request.url).searchParams;
        api.productQueries.push(query);
        const search = query.get('search')?.toLowerCase() ?? '';
        const categoryId = query.get('categoryId');
        const brandId = query.get('brandId');
        const status = api.role === 'OWNER' ? (query.get('status') ?? 'active') : 'active';
        const belowCost = query.get('belowCost') === 'true';
        if (belowCost && api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
        const found = api.products.filter(
          (item) =>
            (!belowCost || typeof item.lossPerUnit === 'number') &&
            (status === 'all' || item.isActive === (status === 'active')) &&
            [item.name, item.sku, item.barcode].some((field) => field?.toLowerCase().includes(search)) &&
            (!categoryId || api.classification[item.id]?.categoryId === categoryId) &&
            (!brandId || api.classification[item.id]?.brandId === brandId),
        );
        const ordered = belowCost ? found.sort((a, b) => (b.lossPerUnit ?? 0) - (a.lossPerUnit ?? 0)) : found;
        return page(api.role === 'OWNER' ? ordered : ordered.map(withoutCost), query, api.pageSize);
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
  function deleteProduct(found: ProductDetail | undefined) {
    if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
    if (!found) return problem(404, 'Producto no encontrado');
    if (api.productDeleteRefusal) return problem(409, api.productDeleteRefusal);
    api.productDeletes.push(found.id);
    api.details.delete(found.id);
    api.products = api.products.filter((item) => item.id !== found.id);
    if (!api.dropNextDeleteAnswer) return new Response(null, { status: 204 });
    api.dropNextDeleteAnswer = false;
    throw new TypeError('Network request failed');
  }
  async function createProduct(request: Request) {
    const body = (await request.json()) as ProductRequest;
    api.productRequests.push({ key: request.headers.get('idempotency-key'), body });
    if (api.refuseNextProduct) {
      const status = api.refuseNextProduct;
      api.refuseNextProduct = null;
      return problem(status, 'No se puede ahora');
    }
    const taken = (code: 'sku' | 'barcode') => body[code] && [...api.details.values()].some((item) => item[code] === body[code]);
    if (taken('barcode')) return problem(409, 'Ya existe un producto con ese código de barras en la organización');
    if (taken('sku')) return problem(409, 'Ya existe un producto con ese SKU en la organización');
    const pick = <Item extends { id: string }>(items: Item[], id: string | null | undefined) =>
      items.find((item) => item.id === id) ?? null;
    const saved: ProductDetail = {
      id: `p-nuevo-${++next}`,
      name: body.name,
      description: body.description ?? null,
      sku: body.sku ?? null,
      barcode: body.barcode ?? null,
      salePrice: body.salePrice,
      costPrice: body.costPrice,
      currentStock: body.currentStock ?? 0,
      minStock: body.minStock ?? 0,
      isActive: true,
      imageUrl: body.imageKey ? `https://api.pos.test/api/v1/images/${body.imageKey}` : null,
      categoryId: body.categoryId ?? null,
      brandId: body.brandId ?? null,
      unitMeasureId: body.unitMeasureId ?? null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      category: pick(api.categories, body.categoryId),
      brand: pick(api.brands, body.brandId),
      unitMeasure: pick(api.unitMeasures, body.unitMeasureId),
      alcoholGrade: body.alcoholGrade ?? null,
      volume: body.volume ?? null,
      size: body.size ?? null,
      color: body.color ?? null,
      model: body.model ?? null,
    };
    api.details.set(saved.id, saved);
    api.products = [...api.products, saved];
    if (api.dropNextProductAnswer) {
      api.dropNextProductAnswer = false;
      api.offline = true;
      throw new TypeError('Network request failed');
    }
    return Response.json(saved, { status: 201 });
  }
  async function writeReceipt(request: Request, id: string, paymentId: string, receiptId: string | undefined) {
    const body = request.method === 'DELETE' ? null : ((await request.json()) as { key: string });
    api.receiptRequests.push({ method: request.method, path: receiptId ? `receipts/${receiptId}` : 'receipts', body });
    const found = api.purchases.find((item) => item.id === id);
    const payment = found?.payments.find((item) => item.id === paymentId);
    if (!found || !payment) return problem(404, 'Pago no encontrado');
    const save = (receipts: SupplierPayment['receipts']) => {
      api.purchases = api.purchases.map((item) =>
        item.id === id
          ? { ...item, payments: item.payments.map((one) => (one.id === paymentId ? { ...one, receipts } : one)) }
          : item,
      );
      return Response.json({ receipts }, { status: request.method === 'DELETE' ? 200 : 201 });
    };
    if (request.method === 'DELETE') {
      if (!payment.receipts.some((item) => item.id === receiptId)) return problem(404, 'Soporte no encontrado');
      return save(payment.receipts.filter((item) => item.id !== receiptId));
    }
    if (api.failReceiptLinks > 0) {
      api.failReceiptLinks -= 1;
      return problem(503, 'Servicio no disponible');
    }
    const key = body?.key ?? '';
    const known = payment.receipts.find((item) => item.url.endsWith(key.split('/').pop() ?? ''));
    if (known) return Response.json({ receipts: payment.receipts }, { status: 200 });
    if (payment.receipts.length >= 3) return problem(409, 'Un pago admite 3 soportes como máximo');
    const number = payment.receipts.length + 1;
    return save([
      ...payment.receipts,
      {
        id: `r-${paymentId}-${number}`,
        url: `https://api.pos.test/api/v1/payment-receipts/${key.split('/').pop() ?? ''}`,
        createdAt: '2026-12-24T15:00:00.000Z',
      },
    ]);
  }
  async function writePayable(request: Request, id: string, kind: string, childId: string | undefined) {
    const key = request.headers.get('idempotency-key');
    const body = request.method === 'DELETE' ? null : ((await request.json()) as Record<string, unknown>);
    api.payableRequests.push({ method: request.method, path: childId ? `${kind}/${childId}` : kind, key, body });
    const found = api.purchases.find((item) => item.id === id);
    if (!found) return problem(404, 'Compra no encontrada');
    const creating = request.method === 'POST' && kind !== 'payment-plan';
    const sent = JSON.stringify(body);
    if (creating) {
      if (!key) return problem(400, 'Falta el encabezado Idempotency-Key');
      const replay = payableReplies.get(key);
      if (replay) {
        if (replay.body !== sent) return problem(422, 'Esta Idempotency-Key ya se usó con otra petición');
        return Response.json(replay.answer, { status: 201 });
      }
    }
    const current = derivePayables(found);
    const received = current.status === 'RECEIVED' && current.paymentStatus !== 'NO_PAYMENT_DATA';
    const open = current.status === 'PENDING' || received;
    const store = (next: Purchase) => {
      api.purchases = api.purchases.map((item) => (item.id === next.id ? next : item));
      return derivePayables(next);
    };
    const settle = (answer: unknown, status: number) => {
      if (creating && key) payableReplies.set(key, { body: sent, answer });
      if (api.dropNextPayableAnswer) {
        api.dropNextPayableAnswer = false;
        api.offline = true;
        throw new TypeError('Network request failed');
      }
      return Response.json(answer, { status });
    };
    const money = (value: number) => expenseMoney.format(value);
    const today = new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10);

    if (kind === 'payment-plan') {
      if (!received || current.balance <= 0) return problem(409, 'La compra no admite un plan de pagos');
      if (request.method === 'DELETE') return Response.json(store({ ...found, plan: null }));
      const plan = body as unknown as NonNullable<Purchase['plan']>;
      return Response.json(
        store({
          ...found,
          plan: { frequency: plan.frequency, installmentAmount: plan.frequency === 'ONCE' ? null : (plan.installmentAmount ?? null), firstDate: plan.firstDate },
        }),
      );
    }

    if (kind === 'payments') {
      const limit = (current.status === 'PENDING' ? current.total - current.paid : current.balance) +
        (childId ? (current.payments.find((item) => item.id === childId)?.amount ?? 0) : 0);
      if (!open) return problem(409, 'La compra no admite pagos');
      if (request.method === 'DELETE') {
        if (!current.payments.some((item) => item.id === childId)) return problem(404, 'Pago no encontrado');
        return Response.json(store({ ...found, payments: found.payments.filter((item) => item.id !== childId) }));
      }
      const fields = body as { amount?: number; paymentDate?: string; paymentMethodId?: string; notes?: string | null };
      if (fields.amount !== undefined && !(fields.amount > 0)) return problem(422, 'El monto debe ser mayor a 0');
      if (fields.amount !== undefined && Math.round(fields.amount * 100) > Math.round(limit * 100)) {
        return problem(422, `El pago supera el saldo por pagar de la compra: ${money(limit)}`);
      }
      if (fields.paymentDate && fields.paymentDate > today) return problem(422, 'La fecha del pago no puede ser futura');
      const method = api.paymentMethods.find((item) => item.id === fields.paymentMethodId);
      if (fields.paymentMethodId && !method) return problem(422, 'El medio de pago no existe o está inactivo');
      const toView = (item: PaymentMethod) => ({ id: item.id, name: item.name, type: item.type });
      if (request.method === 'PATCH') {
        const before = found.payments.find((item) => item.id === childId);
        if (!before) return problem(404, 'Pago no encontrado');
        const payment: SupplierPayment = {
          ...before,
          ...(fields.amount !== undefined ? { amount: fields.amount } : {}),
          ...(fields.paymentDate ? { paymentDate: fields.paymentDate } : {}),
          ...(method ? { paymentMethod: toView(method) } : {}),
          ...(fields.notes !== undefined ? { notes: fields.notes } : {}),
        };
        const purchase = store({ ...found, payments: found.payments.map((item) => (item.id === payment.id ? payment : item)) });
        return Response.json({ payment, purchase });
      }
      if (!method || fields.amount === undefined) return problem(422, 'Faltan datos del pago');
      const payment: SupplierPayment = {
        id: `sp-${api.payableRequests.length}`,
        paymentDate: fields.paymentDate ?? today,
        amount: fields.amount,
        paymentMethod: toView(method),
        notes: fields.notes ?? null,
        createdBy: { id: 'u-owner', name: 'Eliab' },
        createdAt: '2026-12-24T15:00:00.000Z',
        receipts: [],
      };
      const purchase = store({ ...found, payments: [...found.payments, payment] });
      return settle({ payment, purchase }, 201);
    }

    if (!received) return problem(409, 'La compra no admite rebajas');
    if (request.method === 'DELETE') {
      if (!current.discounts.some((item) => item.id === childId)) return problem(404, 'Rebaja no encontrada');
      return Response.json(store({ ...found, discounts: found.discounts.filter((item) => item.id !== childId) }));
    }
    const fields = body as { amount?: number; reason?: string };
    const limit = current.balance + (childId ? (current.discounts.find((item) => item.id === childId)?.amount ?? 0) : 0);
    if (fields.amount !== undefined && !(fields.amount > 0)) return problem(422, 'El monto debe ser mayor a 0');
    if (fields.amount !== undefined && Math.round(fields.amount * 100) > Math.round(limit * 100)) {
      return problem(422, `La rebaja supera el saldo por pagar de la compra: ${money(limit)}`);
    }
    if (fields.reason !== undefined && !fields.reason.trim()) return problem(422, 'Escribe el motivo de la rebaja');
    if (request.method === 'PATCH') {
      const before = found.discounts.find((item) => item.id === childId);
      if (!before) return problem(404, 'Rebaja no encontrada');
      const discount: SupplierDiscount = { ...before, ...fields };
      const purchase = store({ ...found, discounts: found.discounts.map((item) => (item.id === discount.id ? discount : item)) });
      return Response.json({ discount, purchase });
    }
    const discount: SupplierDiscount = {
      id: `sd-${api.payableRequests.length}`,
      discountDate: today,
      amount: fields.amount ?? 0,
      reason: fields.reason ?? '',
      createdBy: { id: 'u-owner', name: 'Eliab' },
      createdAt: '2026-12-24T15:00:00.000Z',
    };
    const purchase = store({ ...found, discounts: [...found.discounts, discount] });
    return settle({ discount, purchase }, 201);
  }
  async function writeOpening(request: Request, id: string | null) {
    const key = request.headers.get('idempotency-key');
    const body = request.method === 'DELETE' ? null : ((await request.json()) as Record<string, unknown>);
    api.payableRequests.push({ method: request.method, path: id ? `opening-balances/${id}` : 'opening-balances', key, body });
    const today = new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10);
    const pesos = (value: number) => `$ ${value.toLocaleString('es-CO')}`;
    if (!id) {
      if (!key) return problem(400, 'Falta el encabezado Idempotency-Key');
      const sent = JSON.stringify(body);
      const replay = payableReplies.get(key);
      if (replay) {
        if (replay.body !== sent) return problem(422, 'Esta Idempotency-Key ya se usó con otra petición');
        return Response.json(replay.answer, { status: 201 });
      }
      const fields = body as { supplierId: string; amount: number; date: string; notes?: string | null; plan?: NonNullable<Purchase['plan']> };
      const owner = api.suppliers.find((item) => item.id === fields.supplierId);
      if (!owner) return problem(422, 'El proveedor especificado no existe');
      if (!(fields.amount > 0)) return problem(422, 'El monto debe ser mayor a 0');
      if (fields.date > today) return problem(422, 'La fecha del saldo inicial no puede ser futura');
      const compact = fields.date.replaceAll('-', '');
      const created: Purchase = derivePayables({
        ...purchase(`SALDO-${compact}-000${api.purchases.length + 1}`, owner.name, [], {
          id: `pu-saldo-${api.purchases.length + 1}`,
          status: 'RECEIVED',
          kind: 'OPENING_BALANCE',
          balanceDate: fields.date,
          total: fields.amount,
          purchaseDate: `${fields.date}T17:00:00.000Z`,
          receivedDate: `${fields.date}T17:00:00.000Z`,
          notes: fields.notes ?? null,
          paymentStatus: 'OWING',
          plan: fields.plan
            ? { frequency: fields.plan.frequency, installmentAmount: fields.plan.frequency === 'ONCE' ? null : (fields.plan.installmentAmount ?? null), firstDate: fields.plan.firstDate }
            : null,
        }),
        supplier: { id: owner.id, name: owner.name, contactName: null, taxId: null, email: null },
      });
      api.purchases = [created, ...api.purchases];
      payableReplies.set(key, { body: sent, answer: created });
      if (api.dropNextPayableAnswer) {
        api.dropNextPayableAnswer = false;
        api.offline = true;
        throw new TypeError('Network request failed');
      }
      return Response.json(created, { status: 201 });
    }
    const found = api.purchases.find((item) => item.id === id && item.kind === 'OPENING_BALANCE');
    if (!found) return problem(404, 'Saldo inicial no encontrado');
    const current = derivePayables(found);
    if (request.method === 'DELETE') {
      if (current.paid > 0) return problem(409, 'El saldo inicial tiene pagos registrados. Para borrarlo, primero borra sus pagos');
      if (current.discounted > 0) return problem(409, 'El saldo inicial tiene rebajas registradas. Para borrarlo, primero borra sus rebajas');
      api.purchases = api.purchases.filter((item) => item.id !== id);
      return Response.json({ id });
    }
    const changes = body as { amount?: number; date?: string; notes?: string | null };
    const settled = Math.round(current.paid * 100) + Math.round(current.discounted * 100);
    if (changes.amount !== undefined && !(changes.amount > 0)) return problem(422, 'El monto debe ser mayor a 0');
    if (changes.amount !== undefined && Math.round(changes.amount * 100) < settled) {
      return problem(422, `El saldo inicial no puede quedar por debajo de lo ya pagado${current.discounted > 0 ? ' y rebajado' : ''}: ${pesos(settled / 100)}`);
    }
    if (changes.date && changes.date > today) return problem(422, 'La fecha del saldo inicial no puede ser futura');
    const updated: Purchase = derivePayables({
      ...found,
      ...(changes.amount !== undefined ? { total: changes.amount } : {}),
      ...(changes.date ? { balanceDate: changes.date, purchaseDate: `${changes.date}T17:00:00.000Z`, receivedDate: `${changes.date}T17:00:00.000Z` } : {}),
      ...(changes.notes !== undefined ? { notes: changes.notes } : {}),
    });
    api.purchases = api.purchases.map((item) => (item.id === id ? updated : item));
    return Response.json(updated);
  }
  async function writeStillOwed(request: Request, id: string) {
    api.payableRequests.push({ method: request.method, path: 'still-owed', key: request.headers.get('idempotency-key'), body: null });
    const found = api.purchases.find((item) => item.id === id);
    if (!found) return problem(404, 'Compra no encontrada');
    const current = derivePayables(found);
    if (request.method === 'POST') {
      if (found.status !== 'RECEIVED') return problem(409, 'Solo una compra recibida se puede marcar con Todavía la debo');
      if (found.paymentStatus !== 'NO_PAYMENT_DATA') return problem(409, 'Esta compra ya lleva sus pagos en POS');
      const marked = derivePayables({ ...found, stillOwed: true, paymentStatus: 'OWING' });
      api.purchases = api.purchases.map((item) => (item.id === id ? marked : item));
      return Response.json(marked);
    }
    if (!found.stillOwed) return problem(409, 'Esta compra no está marcada con Todavía la debo');
    if (current.paid > 0) return problem(409, 'La compra tiene pagos registrados. Para deshacer la marca, primero borra sus pagos');
    if (current.discounted > 0) return problem(409, 'La compra tiene rebajas registradas. Para deshacer la marca, primero borra sus rebajas');
    const undone: Purchase = { ...found, stillOwed: false, paymentStatus: 'NO_PAYMENT_DATA', plan: null, balance: 0, overdue: 0, installments: [], nextInstallment: null };
    api.purchases = api.purchases.map((item) => (item.id === id ? undone : item));
    return Response.json(derivePayables(undone));
  }
  async function createPurchase(request: Request) {
    const key = request.headers.get('idempotency-key');
    const body = (await request.json()) as CreatePurchaseRequest;
    api.purchaseRequests.push({ key, body });
    if (!key) return problem(400, 'Falta el encabezado Idempotency-Key');
    const sent = JSON.stringify(body);
    const replay = purchaseReplies.get(key);
    if (replay) {
      if (replay.body !== sent) return problem(422, 'Esta Idempotency-Key ya se usó con otra petición');
      return Response.json(replay.purchase, { status: 201 });
    }
    const supplier = api.suppliers.find((item) => item.id === body.supplierId);
    if (!supplier) return problem(422, 'El proveedor especificado no existe');
    const number = `COMP-20261221-000${api.purchases.length + 1}`;
    const items = body.items.map((item, index) => ({
      id: `${number}-${index}`,
      productId: item.productId,
      productName: api.products.find((product) => product.id === item.productId)?.name ?? item.productId,
      quantity: item.quantity,
      unitCost: item.unitCost,
      subtotal: item.quantity * item.unitCost,
    }));
    const saved: Purchase = {
      id: `pu-${number}`,
      purchaseNumber: number,
      status: 'PENDING',
      kind: 'PURCHASE',
      stillOwed: false,
      balanceDate: null,
      total: items.reduce((sum, item) => sum + item.subtotal, 0),
      purchaseDate: body.purchaseDate ?? '2026-12-21T15:00:00.000Z',
      receivedDate: null,
      notes: body.notes ?? null,
      supplier: { id: supplier.id, name: supplier.name, contactName: null, taxId: null, email: null },
      items,
      paid: 0,
      discounted: 0,
      balance: 0,
      paymentStatus: null,
      overdue: 0,
      plan: null,
      installments: [],
      nextInstallment: null,
      payments: [],
      discounts: [],
      createdAt: '2026-12-21T15:00:00.000Z',
      updatedAt: '2026-12-21T15:00:00.000Z',
    };
    api.purchases = [saved, ...api.purchases];
    purchaseReplies.set(key, { body: sent, purchase: saved });
    if (api.dropNextPurchaseAnswer) {
      api.dropNextPurchaseAnswer = false;
      api.offline = true;
      throw new TypeError('Network request failed');
    }
    return Response.json(saved, { status: 201 });
  }

  function moveStock(productId: string, next: (stock: number) => number) {
    const found = api.details.get(productId);
    const previousStock = found?.currentStock ?? 0;
    const newStock = next(previousStock);
    if (found) api.details.set(productId, { ...found, currentStock: newStock });
    api.products = api.products.map((item) => (item.id === productId ? { ...item, currentStock: newStock } : item));
    return { previousStock, newStock };
  }
  async function writeSeller(request: Request, id: string | null) {
    const body = request.method === 'DELETE' ? null : ((await request.json()) as Partial<Seller>);
    api.sellerRequests.push({ method: request.method, id, body });
    const found = api.sellers.find((item) => item.id === id);
    if (id && !found) return problem(404, 'Vendedor no encontrado');
    if (found?.hasAccount) return problem(403, 'Los vendedores vinculados a una cuenta se administran desde Usuarios');
    const name = body?.name?.trim();
    if (name && api.sellers.some((item) => item.id !== id && item.name === name)) {
      return problem(409, 'Ya existe un vendedor con ese nombre');
    }
    if (!found) {
      const created: Seller = { id: `se-${name}`, name: name ?? '', isActive: true, hasAccount: false };
      api.sellers.push(created);
      return Response.json(created, { status: 201 });
    }
    if (request.method === 'DELETE') {
      api.sellers = api.sellers.filter((item) => item.id !== id);
      return Response.json({ id });
    }
    Object.assign(found, body, name === undefined ? {} : { name });
    return Response.json(found);
  }

  async function writeSupplier(request: Request, id: string | null) {
    const body = request.method === 'DELETE' ? null : ((await request.json()) as Partial<Supplier>);
    api.supplierRequests.push({ method: request.method, id, body });
    const found = api.suppliers.find((item) => item.id === id);
    if (id && !found) return problem(404, 'Proveedor no encontrado');
    const taken = (field: 'email' | 'taxId') =>
      body?.[field] && api.suppliers.some((item) => item.id !== id && item[field] === body[field]);
    const who = id ? 'otro proveedor' : 'un proveedor';
    if (taken('email')) return problem(409, `Ya existe ${who} con ese email`);
    if (taken('taxId')) return problem(409, `Ya existe ${who} con ese NIT/RUC`);
    if (!found) {
      const created = supplier(body?.name ?? '', body ?? {});
      api.suppliers = [...api.suppliers, created];
      return Response.json(created, { status: 201 });
    }
    if (request.method === 'DELETE') {
      if (api.suppliersWithPurchases.get(found.id)) {
        return problem(
          422,
          'No se puede eliminar el proveedor porque tiene compras o saldos iniciales registrados. Desactívalo en su lugar.',
        );
      }
      api.suppliers = api.suppliers.filter((item) => item.id !== id);
      return Response.json({ id });
    }
    api.suppliers = api.suppliers.map((item) => (item.id === id ? { ...item, ...body } : item));
    return Response.json(api.suppliers.find((item) => item.id === id));
  }

  async function writeStore(request: Request, id: string | null) {
    const body = request.method === 'DELETE' ? null : ((await request.json()) as Partial<Store>);
    api.storeRequests.push({ method: request.method, id, body });
    const found = api.stores.find((item) => item.id === id);
    if (id && !found) return problem(404, 'Tienda no encontrada');
    const name = body?.name?.trim();
    if (name && api.stores.some((item) => item.id !== id && item.name === name)) {
      return problem(409, 'Ya existe una tienda con ese nombre en la organización');
    }
    if (!found) {
      const created = shop(name ?? '', { ...body, name: name ?? '' });
      api.stores.unshift(created);
      return Response.json(created, { status: 201 });
    }
    if (request.method === 'DELETE') {
      const sales = api.storesWithSales.get(found.id);
      if (sales) return problem(409, `No se puede eliminar la tienda. Tiene ${sales} venta(s) asociada(s)`);
      api.stores = api.stores.filter((item) => item.id !== id);
      return Response.json({ id });
    }
    api.stores = api.stores.map((item) => (item.id === id ? { ...item, ...body } : item));
    return Response.json(api.stores.find((item) => item.id === id));
  }

  async function writeList(request: Request, list: ListName, id: string | null) {
    const body = request.method === 'DELETE' ? null : ((await request.json()) as ListRow);
    api.catalogRequests.push({ method: request.method, path: new URL(request.url).pathname, body });
    const key = LIST_KEYS[list];
    const rows: ListRow[] = api[key];
    const found = rows.find((row) => row.id === id);
    if (id && !found) return problem(404, 'No encontrado');
    if (body?.name && rows.some((row) => row.id !== id && row.name === body.name)) {
      return problem(409, 'Ya existe un registro con ese nombre');
    }
    if (body?.abbreviation && rows.some((row) => row.id !== id && row.abbreviation === body.abbreviation)) {
      return problem(409, 'Ya existe una unidad de medida con esta abreviación');
    }
    const save = (next: ListRow[]) => Object.assign(api, { [key]: next });
    if (!found) {
      const created = { isActive: true, ...body, id: `n-${body?.name}` } as ListRow;
      save([created, ...rows]);
      return Response.json(created, { status: 201 });
    }
    if (request.method === 'DELETE') {
      const uses = api.unitsInUse.get(found.id);
      if (uses) {
        return problem(409, `No se puede eliminar la unidad de medida porque está siendo usada por ${uses} producto(s)`);
      }
      save(rows.filter((row) => row.id !== id));
      return Response.json({ id });
    }
    const updated = { ...found, ...body };
    save(rows.map((row) => (row.id === id ? updated : row)));
    return Response.json(updated);
  }

  async function writeCashRegister(request: Request, id: string | null) {
    const body = (await request.json()) as Partial<CashRegister>;
    api.cashRegisterRequests.push({ method: request.method, id, body });
    const found = api.cashRegisters.find((item) => item.id === id);
    if (id && !found) return problem(404, 'Caja no encontrada');
    const storeId = found?.storeId ?? body.storeId ?? '';
    const name = body.name?.trim();
    if (name && api.cashRegisters.some((item) => item.id !== id && item.storeId === storeId && item.name === name)) {
      return problem(409, 'Ya existe una caja con ese nombre en esta tienda');
    }
    const saved: CashRegister = found
      ? { ...found, ...body, ...(name ? { name } : {}) }
      : cashRegister(name ?? '', { id: storeId, name: api.stores.find((item) => item.id === storeId)?.name ?? '' });
    api.cashRegisters = found
      ? api.cashRegisters.map((item) => (item.id === id ? saved : item))
      : [...api.cashRegisters, saved];
    return Response.json(saved, { status: found ? 200 : 201 });
  }

  async function writeExpenseCategory(request: Request, id: string | null) {
    const body = request.method === 'DELETE' ? null : ((await request.json()) as Partial<ExpenseCategory>);
    api.categoryRequests.push({ method: request.method, id, body, key: request.headers.get('idempotency-key') });
    const found = api.expenseCategories.find((item) => item.id === id);
    if (id && !found) return problem(404, 'La categoría de gasto no existe');
    const name = body?.name?.trim();
    if (name && api.expenseCategories.some((item) => item.id !== id && item.name.toLowerCase() === name.toLowerCase())) {
      return problem(409, 'Ya existe una categoría de gasto con ese nombre');
    }
    if (!found) {
      const created = expenseCategory(name ?? '');
      api.expenseCategories.push(created);
      return Response.json(created, { status: 201 });
    }
    if (request.method === 'DELETE') {
      const count = api.expenses.filter((item) => item.category.id === id).length;
      if (count > 0) {
        return problem(
          409,
          `La categoría ${found.name} tiene ${count} ${count === 1 ? 'gasto' : 'gastos'} y no se puede borrar. Desactívala para que deje de salir al registrar y conserva su historial`,
        );
      }
      api.expenseCategories = api.expenseCategories.filter((item) => item.id !== id);
      return Response.json({ id });
    }
    const saved = { ...found, ...body, ...(name ? { name } : {}) };
    api.expenseCategories = api.expenseCategories.map((item) => (item.id === id ? saved : item));
    return Response.json(saved);
  }
  function loanDetail(found: Loan) {
    const payments = api.loanPayments.get(found.id) ?? [];
    const planPayments = payments.filter((item) => item.kind === 'PAYMENT');
    const paid = planPayments.reduce((sum, item) => sum + item.amount, 0);
    const interestPaid = planPayments.reduce((sum, item) => sum + item.interest, 0);
    const installments = found.plan
      ? loanInstallments(corePlanOf(found.plan), found.plan.capital, { paid, interestPaid, status: found.status }, dayKey(new Date()))
      : [];
    return { ...found, receipts: api.loanReceipts.get(found.id) ?? [], payments, discounts: api.loanDiscounts.get(found.id) ?? [], installments };
  }
  function refigureLoan(id: string): Loan {
    const found = api.loans.find((item) => item.id === id);
    if (!found) throw new Error(`Préstamo ${id} desconocido`);
    const payments = api.loanPayments.get(id) ?? [];
    const capitalPaid = payments.reduce((sum, item) => sum + item.capital, 0);
    const discounted = api.loanDiscounts.has(id)
      ? (api.loanDiscounts.get(id) ?? []).reduce((sum, item) => sum + item.amount, 0)
      : found.discounted;
    const outstanding = found.principal - capitalPaid - discounted;
    const planPayments = payments.filter((item) => item.kind === 'PAYMENT');
    const paid = planPayments.reduce((sum, item) => sum + item.amount, 0);
    const interestPaid = planPayments.reduce((sum, item) => sum + item.interest, 0);
    const saved: Loan = {
      ...found,
      plan: found.plan ? planFor(planRequestOf(found.plan), found.plan.capital, { paid, interestPaid, outstanding }) : null,
      capitalPaid,
      interestPaid: payments.reduce((sum, item) => sum + item.interest, 0),
      discounted,
      outstanding,
      status: outstanding <= 0 ? 'PAID' : 'OPEN',
      canDelete: payments.length === 0 && discounted === 0,
    };
    api.loans = api.loans.map((item) => (item.id === id ? saved : item));
    return saved;
  }
  async function writeLoanPayment(request: Request, id: string, paymentId: string | null) {
    const key = request.headers.get('idempotency-key');
    const body =
      request.method === 'DELETE'
        ? await optionalJson(request)
        : ((await request.json()) as RecordLoanPaymentRequest & UpdateLoanPaymentRequest);
    api.loanPaymentRequests.push({ method: request.method, id, paymentId, key, body });
    const found = api.loans.find((item) => item.id === id);
    if (!found) return problem(404, 'Préstamo no encontrado');
    if (api.loanRefusal) return problem(api.loanRefusal.status, api.loanRefusal.detail);
    const payments = api.loanPayments.get(id) ?? [];
    if (request.method === 'POST') {
      if (!key) return problem(400, 'Falta el encabezado Idempotency-Key');
      const replay = loanPaymentReplies.get(key);
      if (replay) {
        if (replay.body !== JSON.stringify(body)) return problem(422, 'Esta Idempotency-Key ya se usó con otra petición');
        return Response.json(replay.result, { status: 201 });
      }
      const request201 = body as RecordLoanPaymentRequest;
      const interest = request201.interest ?? 0;
      const capital = Math.round((request201.amount - interest) * 100) / 100;
      if (request201.payOff && capital !== found.outstanding) {
        return problem(409, `El capital que debes cambió: ahora es $ ${found.outstanding}`);
      }
      if (capital > found.outstanding) {
        return problem(422, `La parte de capital supera el capital que debes: $ ${found.outstanding}`);
      }
      const method = api.paymentMethods.find((item) => item.id === request201.paymentMethodId);
      const payment: LoanPayment = {
        id: `lp-${payments.length + 1}`,
        kind: 'PAYMENT',
        deleteNeedsPlan: false,
        deleteRemovesPlan: false,
        paymentDate: request201.paymentDate ?? '2026-12-24',
        amount: request201.amount,
        interest,
        capital,
        paymentMethod: { id: method?.id ?? request201.paymentMethodId, name: method?.name ?? '', type: method?.type ?? 'CASH' },
        notes: request201.notes ?? null,
        receipts: [],
        createdBy: { id: 'u1', name: 'Ana Propietaria' },
        createdAt: '2026-12-24T15:00:00.000Z',
      };
      api.loanPayments.set(id, [payment, ...payments]);
      const result = { payment, loan: refigureLoan(id) };
      loanPaymentReplies.set(key, { body: JSON.stringify(body), result });
      if (api.failNextLoanPaymentAnswer) {
        api.failNextLoanPaymentAnswer = false;
        throw new TypeError('Network request failed');
      }
      return Response.json(result, { status: 201 });
    }
    const current = payments.find((item) => item.id === paymentId);
    if (!current) return problem(404, 'Pago no encontrado');
    if (request.method === 'DELETE') {
      const replacement = (body as { plan?: LoanPlanRequest } | null)?.plan ?? null;
      if (current.deleteNeedsPlan && !replacement) return problem(422, 'Escribe el plan que queda después de borrar el abono');
      api.loanPayments.set(id, payments.filter((item) => item.id !== paymentId));
      return Response.json({ loan: restorePlan(id, replacement, current.capital) });
    }
    const changes = body as UpdateLoanPaymentRequest;
    const amount = changes.amount ?? current.amount;
    const interest = changes.interest ?? current.interest;
    const capital = Math.round((amount - interest) * 100) / 100;
    if (capital > found.outstanding + current.capital) {
      return problem(422, `La parte de capital supera el capital que debes: $ ${found.outstanding + current.capital}`);
    }
    const method = api.paymentMethods.find((item) => item.id === changes.paymentMethodId);
    const payment: LoanPayment = {
      ...current,
      amount,
      interest,
      capital,
      ...(changes.paymentDate ? { paymentDate: changes.paymentDate } : {}),
      ...(changes.notes !== undefined ? { notes: changes.notes } : {}),
      ...(method ? { paymentMethod: { id: method.id, name: method.name, type: method.type } } : {}),
    };
    api.loanPayments.set(id, payments.map((item) => (item.id === paymentId ? payment : item)));
    return Response.json({ payment, loan: refigureLoan(id) });
  }
  async function optionalJson(request: Request): Promise<unknown> {
    const text = await request.text();
    return text ? JSON.parse(text) : null;
  }
  function restorePlan(id: string, replacement: LoanPlanRequest | null, returned: number): Loan {
    const found = api.loans.find((item) => item.id === id);
    if (!found) throw new Error(`Préstamo ${id} desconocido`);
    if (replacement) {
      const capital = found.outstanding + returned;
      api.loans = api.loans.map((item) => (item.id === id ? { ...item, planCapital: capital, plan: planFor(replacement, capital) } : item));
    }
    return refigureLoan(id);
  }
  function adjustmentPlan(found: Loan, plan: LoanPlanRequest | null | undefined, left: number): Loan['plan'] | 'missing' {
    if (left <= 0) return null;
    if (!found.plan) return null;
    return plan ? planFor(plan, left) : 'missing';
  }
  async function writeLoanAdjustment(request: Request, id: string, kind: 'prepayments' | 'discounts', discountId: string | null) {
    const key = request.headers.get('idempotency-key');
    const body = request.method === 'DELETE' ? await optionalJson(request) : await request.json();
    api.loanPaymentRequests.push({ method: request.method, id, paymentId: discountId, key, body });
    const found = api.loans.find((item) => item.id === id);
    if (!found) return problem(404, 'Préstamo no encontrado');
    if (api.loanRefusal) return problem(api.loanRefusal.status, api.loanRefusal.detail);
    const discounts = api.loanDiscounts.get(id) ?? [];
    if (request.method === 'DELETE') {
      const current = discounts.find((item) => item.id === discountId);
      if (!current) return problem(404, 'Rebaja no encontrada');
      const replacement = (body as { plan?: LoanPlanRequest } | null)?.plan ?? null;
      if (current.deleteNeedsPlan && !replacement) return problem(422, 'Escribe el plan que queda después de borrar la rebaja');
      api.loanDiscounts.set(id, discounts.filter((item) => item.id !== discountId));
      return Response.json({ loan: restorePlan(id, replacement, current.amount) });
    }
    if (!key) return problem(400, 'Falta el encabezado Idempotency-Key');
    const replay = loanPaymentReplies.get(key);
    if (replay) return Response.json(replay.result, { status: 201 });
    const input = body as RecordLoanPrepaymentRequest & RecordLoanDiscountRequest;
    if (input.amount > found.outstanding) return problem(422, `El monto supera el capital que debes: $ ${found.outstanding}`);
    const left = Math.round((found.outstanding - input.amount) * 100) / 100;
    const plan = adjustmentPlan(found, input.plan, left);
    if (plan === 'missing') return problem(422, 'Escribe el plan que queda después de este cambio');
    api.loans = api.loans.map((item) =>
      item.id === id ? { ...item, ...(found.plan ? { plan, planCapital: left } : {}) } : item,
    );
    if (kind === 'prepayments') {
      const method = api.paymentMethods.find((item) => item.id === input.paymentMethodId);
      const payments = api.loanPayments.get(id) ?? [];
      const payment: LoanPayment = {
        id: `lp-${payments.length + 1}`,
        kind: 'PREPAYMENT',
        deleteNeedsPlan: false,
        deleteRemovesPlan: !found.plan,
        paymentDate: input.paymentDate ?? '2026-12-24',
        amount: input.amount,
        interest: 0,
        capital: input.amount,
        paymentMethod: { id: method?.id ?? input.paymentMethodId, name: method?.name ?? '', type: method?.type ?? 'CASH' },
        notes: input.notes ?? null,
        receipts: [],
        createdBy: { id: 'u1', name: 'Ana Propietaria' },
        createdAt: '2026-12-24T15:00:00.000Z',
      };
      api.loanPayments.set(id, [payment, ...payments]);
      const result = { payment, loan: refigureLoan(id) };
      loanPaymentReplies.set(key, { body: JSON.stringify(body), result });
      return Response.json(result, { status: 201 });
    }
    const discount: LoanDiscount = {
      id: `ld-${discounts.length + 1}`,
      discountDate: input.discountDate ?? '2026-12-24',
      amount: input.amount,
      reason: input.reason,
      deleteNeedsPlan: false,
      deleteRemovesPlan: !found.plan,
      createdBy: { id: 'u1', name: 'Ana Propietaria' },
      createdAt: '2026-12-24T15:00:00.000Z',
    };
    api.loanDiscounts.set(id, [discount, ...discounts]);
    const result = { discount, loan: refigureLoan(id) };
    loanPaymentReplies.set(key, { body: JSON.stringify(body), result: result as never });
    return Response.json(result, { status: 201 });
  }
  async function writeLoanReceipt(request: Request, id: string, paymentId: string | null, receiptId: string | null) {
    const body = request.method === 'DELETE' ? null : ((await request.json()) as { key: string });
    api.loanReceiptRequests.push({
      method: request.method,
      path: `${paymentId ? `payments/${paymentId}/` : ''}${receiptId ? `receipts/${receiptId}` : 'receipts'}`,
      body,
    });
    const found = api.loans.find((item) => item.id === id);
    const payment = paymentId ? (api.loanPayments.get(id) ?? []).find((item) => item.id === paymentId) : null;
    if (!found || (paymentId && !payment)) return problem(404, 'No encontrado');
    const current = payment ? payment.receipts : (api.loanReceipts.get(id) ?? []);
    const save = (receipts: PaymentReceipt[]) => {
      if (paymentId) {
        api.loanPayments.set(id, (api.loanPayments.get(id) ?? []).map((item) => (item.id === paymentId ? { ...item, receipts } : item)));
      } else {
        api.loanReceipts.set(id, receipts);
      }
      return Response.json({ receipts }, { status: request.method === 'DELETE' ? 200 : 201 });
    };
    if (request.method === 'DELETE') {
      if (!current.some((item) => item.id === receiptId)) return problem(404, 'Soporte no encontrado');
      return save(current.filter((item) => item.id !== receiptId));
    }
    if (api.failLoanReceiptLinks > 0) {
      api.failLoanReceiptLinks -= 1;
      return problem(503, 'Servicio no disponible');
    }
    const key = body?.key ?? '';
    const name = key.split('/').pop() ?? '';
    if (current.some((item) => item.url.endsWith(name))) return Response.json({ receipts: current }, { status: 200 });
    if (current.length >= 3) {
      return problem(409, paymentId ? 'Un pago lleva como máximo 3 soportes' : 'Un préstamo lleva como máximo 3 soportes');
    }
    return save([
      ...current,
      {
        id: `lr-${paymentId ?? id}-${current.length + 1}`,
        url: `https://api.pos.test/api/v1/payment-receipts/${name}`,
        createdAt: '2026-12-24T15:00:00.000Z',
      },
    ]);
  }
  function loanFields(body: UpdateLoanRequest): Partial<Loan> {
    const { lender, principal, loanDate, notes, disbursement } = body;
    const method = api.paymentMethods.find((item) => item.id === disbursement?.paymentMethodId);
    const amount = disbursement ? (disbursement.amount ?? principal ?? 0) : 0;
    return {
      ...(lender !== undefined ? { lender } : {}),
      ...(principal !== undefined ? { principal, outstanding: principal } : {}),
      ...(loanDate !== undefined ? { loanDate } : {}),
      ...(notes !== undefined ? { notes } : {}),
      ...(disbursement !== undefined
        ? {
            disbursement:
              disbursement && method
                ? {
                    date: disbursement.date,
                    paymentMethod: { id: method.id, name: method.name, type: method.type },
                    amount,
                    deducted: (principal ?? 0) - amount,
                  }
                : null,
          }
        : {}),
    };
  }
  function expenseFields(body: UpdateExpenseRequest): Partial<Expense> {
    const { expenseDate, amount, categoryId, paymentMethodId, storeId, notes } = body;
    const category = api.expenseCategories.find((item) => item.id === categoryId);
    const method = api.paymentMethods.find((item) => item.id === paymentMethodId);
    const store = api.stores.find((item) => item.id === storeId);
    return {
      ...(expenseDate !== undefined ? { expenseDate } : {}),
      ...(amount !== undefined ? { amount } : {}),
      ...(category ? { category: { id: category.id, name: category.name } } : {}),
      ...(method ? { paymentMethod: { id: method.id, name: method.name, type: method.type } } : {}),
      ...(storeId !== undefined ? { store: store ? { id: store.id, name: store.name } : null } : {}),
      ...(notes !== undefined ? { notes } : {}),
    };
  }
  function failWrite() {
    const status = api.failNextWriteAnswer ?? 500;
    api.failNextWriteAnswer = null;
    return problem(status, 'Ocurrió un error inesperado');
  }

  const shiftRefusal = (): Response | null => {
    if (!api.currentShift) return problem(409, 'No tienes un turno abierto. Abre un turno para registrar abonos');
    if (api.currentShift.status === 'CLOSING') return problem(409, 'Este turno está en cierre');
    return null;
  };

  const receivableLeft = (account: CustomerAccount): Pick<CustomerAccount['summary'], 'balance' | 'overdue'> => ({
    balance: account.debts.reduce((sum, debt) => sum + debt.balance, 0),
    overdue: account.debts.filter((debt) => debt.state === 'OVERDUE').reduce((sum, debt) => sum + debt.balance, 0),
  });

  const allocationFor = (customerId: string, account: CustomerAccount, amount: number): CustomerPaymentAllocation => {
    let left = amount;
    const lines = account.debts.map((debt) => {
      const taken = Math.min(left, debt.balance);
      left -= taken;
      return {
        kind: debt.kind,
        saleId: debt.saleId,
        saleNumber: debt.saleNumber,
        openingBalanceId: debt.openingBalanceId,
        saleDate: debt.saleDate,
        dueDate: debt.dueDate,
        state: debt.state,
        store: debt.store,
        balance: debt.balance,
        amount: taken,
        remaining: debt.balance - taken,
      };
    });
    return { customerId, amount, balance: account.summary.balance, store: account.store, lines };
  };

  const answerCustomerPayment = async (request: Request, customerId: string, kind: string): Promise<Response> => {
    const account = api.customerAccounts.get(customerId);
    if (!account) return problem(404, 'Cliente no encontrado');
    if (kind === 'payment-allocation') {
      const amount = Number(new URL(request.url).searchParams.get('amount'));
      api.customerAllocationReads.push({ customerId, amount });
      if (account.summary.balance === 0) return problem(422, 'Este cliente no debe nada');
      return Response.json(allocationFor(customerId, account, amount));
    }
    const body = (await request.json()) as SplitCustomerPaymentRequest;
    const key = request.headers.get('idempotency-key');
    api.customerPaymentRequests.push({ customerId, key, body });
    if (!key) return problem(400, 'Falta el encabezado Idempotency-Key');
    const replay = customerPaymentReplies.get(key);
    if (replay) return Response.json(replay.answer, { status: 201 });
    const refused = shiftRefusal();
    if (refused) return refused;
    if (api.customerPaymentConflict) {
      const change = api.customerPaymentConflict;
      api.customerPaymentConflict = null;
      change();
      return problem(409, 'El reparto cambió: alguien registró otro abono mientras tanto. No se guardó nada: revisa cómo queda y confirma');
    }
    const fresh = api.customerAccounts.get(customerId) ?? account;
    if (body.amount > fresh.summary.balance) {
      return problem(422, `El abono supera lo que debe el cliente: ${expenseMoney.format(fresh.summary.balance)}`);
    }
    const expected = allocationFor(customerId, fresh, body.amount).lines.filter((line) => line.amount > 0);
    const sent = body.allocation.map((part) => [part.saleId ?? part.openingBalanceId, part.amount]);
    if (JSON.stringify(expected.map((line) => [line.saleId ?? line.openingBalanceId, line.amount])) !== JSON.stringify(sent)) {
      return problem(409, 'El reparto cambió: alguien registró otro abono mientras tanto. No se guardó nada: revisa cómo queda y confirma');
    }
    const method = api.paymentMethods.find((item) => item.id === body.paymentMethodId);
    if (!method) return problem(422, 'El medio de pago no existe o está inactivo');
    const debts = fresh.debts.flatMap((debt) => {
      const part = expected.find((line) => (line.saleId ?? line.openingBalanceId) === (debt.saleId ?? debt.openingBalanceId));
      if (!part) return [debt];
      const left = debt.balance - part.amount;
      return left > 0 ? [{ ...debt, paid: debt.paid + part.amount, balance: left }] : [];
    });
    const payments = expected.map((line, index) => ({
      id: `ab-split-${api.customerPaymentRequests.length}-${index}`,
      kind: line.kind,
      saleId: line.saleId,
      saleNumber: line.saleNumber,
      openingBalanceId: line.openingBalanceId,
      amount: line.amount,
      remaining: line.remaining,
    }));
    const figures = receivableLeft({ ...fresh, debts });
    const allocationId = payments.length > 1 ? `al-${api.customerPaymentRequests.length}` : null;
    api.customerAccounts.set(customerId, {
      ...fresh,
      debts,
      summary: { ...fresh.summary, ...figures },
      payments: [
        ...expected
          .map((line, index) => ({
            id: payments[index]?.id ?? '',
            paymentDate: '2026-12-28T15:00:00.000Z',
            amount: line.amount,
            allocationId,
            paymentMethod: { id: method.id, name: method.name, type: method.type },
            sale: line.saleId ? { id: line.saleId, saleNumber: line.saleNumber ?? '' } : null,
            openingBalance: line.openingBalanceId ? { id: line.openingBalanceId } : null,
            store: line.store,
          }))
          .reverse(),
        ...fresh.payments,
      ],
    });
    const answer: SplitCustomerPayment = {
      allocationId,
      customerId,
      amount: body.amount,
      balance: figures.balance,
      payments,
    };
    customerPaymentReplies.set(key, { body: JSON.stringify(body), answer });
    if (api.dropNextCustomerPaymentAnswer) {
      api.dropNextCustomerPaymentAnswer = false;
      api.offline = true;
      throw new TypeError('Network request failed');
    }
    return Response.json(answer, { status: 201 });
  };

  const createOpeningBalance = async (request: Request): Promise<Response> => {
    const body = (await request.json()) as Record<string, unknown>;
    const key = request.headers.get('idempotency-key');
    api.openingBalanceRequests.push({ method: 'POST', id: null, body, key });
    if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
    const replay = key ? openingReplies.get(key) : undefined;
    if (replay) return Response.json(replay, { status: 201 });
    const store = api.stores.find((item) => item.id === body.storeId);
    if (!store) return problem(422, 'La tienda no existe');
    const sent = body.customer as { firstName: string; lastName: string; document?: string | null; documentType?: string | null; phone?: string | null } | undefined;
    if (sent) api.customers.push(customer(sent.firstName, sent.lastName, { id: `c-${sent.firstName}`, ...sent }));
    const person = api.customers.find((item) => item.id === (sent ? `c-${sent.firstName}` : body.customerId));
    if (!person) return problem(422, 'El cliente no existe');
    const amount = Number(body.amount);
    const created: CustomerOpeningBalance = {
      id: `ob-${api.openingBalances.size + 1}`,
      customer: { id: person.id, firstName: person.firstName, lastName: person.lastName, document: person.document, documentType: person.documentType, phone: person.phone, isActive: person.isActive },
      store: { id: store.id, name: store.name },
      amount,
      paid: 0,
      balance: amount,
      dueDate: String(body.dueDate),
      state: String(body.dueDate) < '2026-12-28' ? 'OVERDUE' : 'LATER',
      notes: (body.notes as string | null | undefined) ?? null,
      createdAt: '2026-12-28T15:00:00.000Z',
      createdBy: { id: ME.user.id, name: ME.user.name },
      payments: [],
      canChange: true,
      writeOff: null,
    };
    api.openingBalances.set(created.id, created);
    if (key) openingReplies.set(key, created);
    return Response.json(created, { status: 201 });
  };

  const changeOpeningBalance = async (request: Request, current: CustomerOpeningBalance): Promise<Response> => {
    const changes = request.method === 'DELETE' ? {} : ((await request.json()) as Record<string, unknown>);
    api.openingBalanceRequests.push({ method: request.method, id: current.id, body: request.method === 'DELETE' ? undefined : changes, key: request.headers.get('idempotency-key') });
    if (api.role !== 'OWNER') return problem(403, 'No tienes permiso para hacer esto');
    if (!current.canChange) return problem(409, 'Ya tiene abonos: no se puede cambiar ni borrar.');
    if (request.method === 'DELETE') {
      api.openingBalances.delete(current.id);
      return Response.json({ id: current.id });
    }
    const store = api.stores.find((item) => item.id === changes.storeId);
    const person = api.customers.find((item) => item.id === changes.customerId);
    const amount = typeof changes.amount === 'number' ? changes.amount : current.amount;
    const changed: CustomerOpeningBalance = {
      ...current,
      ...(store ? { store: { id: store.id, name: store.name } } : {}),
      ...(person ? { customer: { ...current.customer, id: person.id, firstName: person.firstName, lastName: person.lastName } } : {}),
      amount,
      balance: amount,
      ...(typeof changes.dueDate === 'string' ? { dueDate: changes.dueDate } : {}),
      ...('notes' in changes ? { notes: changes.notes as string | null } : {}),
    };
    api.openingBalances.set(current.id, changed);
    return Response.json(changed);
  };


  const markWriteOff = (balance: number, lostFrom?: number) => ({
    reason: '',
    markedAt: '2026-12-28T15:00:00.000Z',
    markedBy: { id: ME.user.id, name: ME.user.name },
    lost: lostFrom ?? balance,
    recovered: 0,
    stillLost: lostFrom ?? balance,
  });

  const answerSaleWriteOff = async (request: Request, id: string): Promise<Response> => {
    const key = request.headers.get('idempotency-key');
    const body = request.method === 'POST' ? ((await request.json()) as { reason: string }) : null;
    api.writeOffRequests.push({ target: 'SALE', id, method: request.method, key, body });
    if (api.role !== 'OWNER') return problem(403, 'Solo el propietario puede dar por perdido un saldo');
    const found = api.sales.find((item) => item.id === id);
    if (!found) return problem(404, 'Venta no encontrada');
    if (request.method === 'DELETE') {
      if (!found.writeOff) return problem(409, 'Este saldo no está perdido');
      const undone: Sale = { ...found, writeOff: null, overdue: found.status === 'CREDIT' && found.dueDate !== null && found.dueDate < '2026-12-28' };
      api.sales = api.sales.map((item) => (item.id === id ? undone : item));
      return Response.json(undone);
    }
    const sent = JSON.stringify(body);
    const replay = key ? writeOffReplies.get(key) : undefined;
    if (replay) {
      if (replay.body !== sent) return problem(422, 'Esta Idempotency-Key ya se usó con otra petición');
      return Response.json(replay.saved, { status: 201 });
    }
    if (found.status !== 'CREDIT' || found.balance <= 0) return problem(409, 'Solo se da por perdido el saldo de una venta a crédito con saldo');
    if (found.writeOff) return problem(409, 'Este saldo ya está perdido');
    const lost: Sale = { ...found, overdue: false, writeOff: { ...markWriteOff(found.balance), reason: body?.reason ?? '' } };
    api.sales = api.sales.map((item) => (item.id === id ? lost : item));
    if (key) writeOffReplies.set(key, { body: sent, saved: lost });
    if (api.dropNextWriteOffAnswer) {
      api.dropNextWriteOffAnswer = false;
      api.offline = true;
      throw new TypeError('Network request failed');
    }
    return Response.json(lost, { status: 201 });
  };

  const answerOpeningWriteOff = async (request: Request, id: string): Promise<Response> => {
    const key = request.headers.get('idempotency-key');
    const body = request.method === 'POST' ? ((await request.json()) as { reason: string }) : null;
    api.writeOffRequests.push({ target: 'OPENING_BALANCE', id, method: request.method, key, body });
    if (api.role !== 'OWNER') return problem(403, 'Solo el propietario puede dar por perdido un saldo');
    const found = api.openingBalances.get(id);
    if (!found) return problem(404, 'Saldo inicial no encontrado');
    if (request.method === 'DELETE') {
      if (!found.writeOff) return problem(409, 'Este saldo no está perdido');
      const undone: CustomerOpeningBalance = { ...found, writeOff: null, state: found.dueDate < '2026-12-28' ? 'OVERDUE' : 'LATER' };
      api.openingBalances.set(id, undone);
      return Response.json(undone);
    }
    const sent = JSON.stringify(body);
    const replay = key ? writeOffReplies.get(key) : undefined;
    if (replay) {
      if (replay.body !== sent) return problem(422, 'Esta Idempotency-Key ya se usó con otra petición');
      return Response.json(replay.saved, { status: 201 });
    }
    if (found.balance <= 0) return problem(409, 'Este saldo inicial ya está pagado');
    if (found.writeOff) return problem(409, 'Este saldo ya está perdido');
    const lost: CustomerOpeningBalance = { ...found, state: 'WRITTEN_OFF', canChange: false, writeOff: { ...markWriteOff(found.balance), reason: body?.reason ?? '' } };
    api.openingBalances.set(id, lost);
    if (key) writeOffReplies.set(key, { body: sent, saved: lost });
    if (api.dropNextWriteOffAnswer) {
      api.dropNextWriteOffAnswer = false;
      api.offline = true;
      throw new TypeError('Network request failed');
    }
    return Response.json(lost, { status: 201 });
  };

  const answerOpeningBalance = async (request: Request, id: string, paymentId: string | null): Promise<Response> => {
    const found = api.openingBalances.get(id);
    if (!found) return problem(404, 'Saldo inicial no encontrado');
    if (request.method === 'GET') return Response.json(found);
    if (!new URL(request.url).pathname.includes('/payments')) return changeOpeningBalance(request, found);
    const key = request.headers.get('idempotency-key');
    const body: unknown = request.method === 'DELETE' ? null : await request.json();
    api.openingPaymentRequests.push({ method: request.method, openingBalanceId: id, paymentId, key, body });
    const replay = key ? openingReplies.get(key) : undefined;
    if (replay) return Response.json(replay, { status: request.method === 'POST' ? 201 : 200 });
    const refused = shiftRefusal();
    if (refused) return refused;
    const sent = body as { paymentMethodId?: string; amount?: number; reference?: string | null; notes?: string | null } | null;
    if (request.method === 'POST' && found.writeOff && (sent?.amount ?? 0) > found.writeOff.stillLost) return problem(422, 'El abono supera lo que falta');
    const method = api.paymentMethods.find((item) => item.id === sent?.paymentMethodId);
    const payments =
      request.method === 'POST'
        ? [
            {
              id: `ab-ob-${found.payments.length + 1}`,
              paymentDate: '2026-12-28T15:00:00.000Z',
              amount: sent?.amount ?? 0,
              paymentMethod: { id: method?.id ?? '', name: method?.name ?? '', type: method?.type ?? 'CASH' },
              reference: sent?.reference ?? null,
              notes: sent?.notes ?? null,
              lockReason: null,
              recovered: found.writeOff !== null,
            },
            ...found.payments,
          ]
        : request.method === 'DELETE'
          ? found.payments.filter((payment) => payment.id !== paymentId)
          : found.payments.map((payment) => (payment.id === paymentId ? { ...payment, ...(sent ?? {}) } : payment));
    const paid = payments.reduce((sum, payment) => sum + payment.amount, 0);
    const recovered = request.method === 'POST' && found.writeOff ? found.writeOff.recovered + (sent?.amount ?? 0) : (found.writeOff?.recovered ?? 0);
    const saved: CustomerOpeningBalance = {
      ...found,
      payments,
      paid,
      balance: found.amount - paid,
      canChange: payments.length === 0,
      ...(found.writeOff ? { writeOff: { ...found.writeOff, recovered, stillLost: found.writeOff.lost - recovered } } : {}),
    };
    api.openingBalances.set(id, saved);
    if (key) openingReplies.set(key, saved);
    if (api.dropNextAbonoAnswer && request.method === 'POST') {
      api.dropNextAbonoAnswer = false;
      api.offline = true;
      throw new TypeError('Network request failed');
    }
    return Response.json(saved, { status: request.method === 'POST' ? 201 : 200 });
  };

  const answerPayables = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const { pathname } = url;
    if (pathname === '/api/v1/accounts-payable/export') {
      api.payablesExports += 1;
      await api.holdExports;
      if (api.failExports) return problem(500, 'Error interno');
      return new Response(new Uint8Array([80, 75, 3, 4]), {
        headers: {
          'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'content-disposition': 'attachment; filename="cuentas-por-pagar-24-dic-2026.xlsx"',
        },
      });
    }
    if (api.failPayables) return problem(500, 'Error interno');
    if (pathname === '/api/v1/accounts-payable') return Response.json(api.payablesSummary);
    if (pathname === '/api/v1/accounts-payable/suppliers') return page(api.payableSuppliers, url.searchParams, api.pageSize);
    const [, encodedId = '', kind = ''] = /^\/api\/v1\/suppliers\/([^/]+)\/(.+)$/.exec(pathname) ?? [];
      const supplierId = decodeURIComponent(encodedId);
    const account = api.supplierAccounts.get(supplierId);
    if (!account) return problem(404, 'Proveedor no encontrado');
    if (kind === 'accounts-payable') return Response.json(account);
    const lines = (amount: number) => api.allocationOf(supplierId, amount);
    if (kind === 'payment-allocation') {
      const amount = Number(url.searchParams.get('amount'));
      const paymentDate = url.searchParams.get('paymentDate');
      api.allocationQueries.push({ supplierId, amount, paymentDate });
      if (Math.round(amount * 100) > Math.round(account.balance * 100)) {
        return problem(422, `El pago supera el saldo por pagar del proveedor: ${expenseMoney.format(account.balance)}`);
      }
      return Response.json({ supplierId, amount, paymentDate: paymentDate ?? '2026-12-24', balance: account.balance, lines: lines(amount) });
    }
    const body = (await request.json()) as RecordSplitSupplierPaymentRequest;
    const key = request.headers.get('idempotency-key');
    api.splitRequests.push({ supplierId, key, body });
    if (!key) return problem(400, 'Falta el encabezado Idempotency-Key');
    const replay = payableReplies.get(key);
    if (replay) return Response.json(replay.answer, { status: 201 });
    if (api.splitConflict) {
      const change = api.splitConflict;
      api.splitConflict = null;
      change();
      return problem(409, 'El reparto cambió mientras tanto. Revísalo y confírmalo otra vez.');
    }
    const current = lines(body.amount);
    if (JSON.stringify(current.map((line) => [line.purchaseId, line.amount])) !== JSON.stringify(body.allocation.map((line) => [line.purchaseId, line.amount]))) {
      return problem(409, 'El reparto cambió mientras tanto. Revísalo y confírmalo otra vez.');
    }
    const method = api.paymentMethods.find((item) => item.id === body.paymentMethodId);
    if (!method) return problem(422, 'El medio de pago no existe o está inactivo');
    const day = body.paymentDate ?? '2026-12-24';
    const split = current.length > 1;
    const payments = current.map((line, index) => ({
      id: `sp-split-${api.splitRequests.length}-${index}`,
      purchaseId: line.purchaseId,
      purchaseNumber: line.purchaseNumber,
      kind: line.kind,
      balanceDate: line.balanceDate,
      paymentDate: day,
      amount: line.amount,
      paymentMethod: { id: method.id, name: method.name, type: method.type },
      notes: body.notes ?? null,
      createdBy: { id: 'u-owner', name: 'Eliab' },
      createdAt: '2026-12-24T15:00:00.000Z',
      receipts: [],
    }));
    api.purchases = api.purchases.map((item) => {
      const created = payments.filter((payment) => payment.purchaseId === item.id);
      if (created.length === 0) return item;
      const added = created.map(({ purchaseId: _purchase, purchaseNumber: _number, kind: _kind, balanceDate: _date, ...payment }) => payment);
      return { ...item, payments: [...item.payments, ...added] };
    });
    const balance = (Math.round(account.balance * 100) - Math.round(body.amount * 100)) / 100;
    api.supplierAccounts.set(supplierId, {
      ...account,
      balance,
      payments: [
        ...payments.map(({ createdBy: _by, createdAt: _at, ...line }) => ({ ...line, advance: false, split })).reverse(),
        ...account.payments,
      ],
    });
    const answer: SplitSupplierPayment = { allocationId: split ? `al-${api.splitRequests.length}` : null, supplierId, amount: body.amount, balance, payments };
    payableReplies.set(key, { body: JSON.stringify(body), answer });
    return Response.json(answer, { status: 201 });
  };
  return api;
}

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

export const cashRegister = (
  name: string,
  store: { id: string; name: string },
  fields: Partial<CashRegister> = {},
): CashRegister => ({
  id: `r-${store.name}-${name}`,
  name,
  storeId: store.id,
  storeName: store.name,
  isActive: true,
  ...fields,
});

export const invitation = (
  email: string,
  store: Invitation['store'],
  overrides: Partial<Invitation> = {},
): Invitation => {
  const id = `7f3c-invitacion-inventada-${email.split('@')[0]}-a91`;
  return {
    id,
    email,
    role: 'ADMIN',
    store,
    expiresAt: '2026-12-26T15:00:00.000Z',
    url: `https://pos.ejemplo.co/invitacion/${id}`,
    ...overrides,
  };
};

export const member = (id: string, name: string, overrides: Partial<Member> = {}): Member => ({
  id,
  name,
  email: `${id}@pos.test`,
  role: 'ADMIN',
  status: 'ACTIVE',
  emailVerified: true,
  store: null,
  lastLoginAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  passwordChangedAt: null,
  ...overrides,
});

export const auditLog = (id: string, overrides: Partial<AuditLogDetail> = {}): AuditLogDetail => ({
  id,
  createdAt: '2026-12-19T15:30:00.000Z',
  event: 'sale.created',
  eventLabel: 'Venta registrada',
  theme: 'SALES',
  themeLabel: 'Ventas',
  description: 'SC-000001 por $ 33.000',
  user: { id: 'u1', name: 'Ana Propietaria' },
  channel: 'APP',
  assistant: null,
  changes: [],
  link: null,
  ...overrides,
});

type ExpenseCategory = { id: string; name: string; isActive: boolean };

export const expenseCategory = (name: string, fields: Partial<ExpenseCategory> = {}): ExpenseCategory => ({
  id: `ec-${name}`,
  name,
  isActive: true,
  ...fields,
});

export const expense = (id: string, fields: Partial<Expense> = {}): Expense => ({
  id,
  expenseDate: '2026-12-10',
  amount: 35000,
  category: { id: 'ec-Transporte', name: 'Transporte' },
  paymentMethod: { id: 'pm-Efectivo', name: 'Efectivo', type: 'CASH' },
  store: null,
  notes: null,
  createdBy: { id: 'u1', name: 'Ana Propietaria' },
  createdAt: '2026-12-10T15:00:00.000Z',
  ...fields,
});

type PlanOf = NonNullable<Loan['plan']>;

const corePlanOf = (plan: PlanOf): LoanPlan => ({
  kind: plan.kind ?? 'EQUAL',
  finalDate: plan.finalDate ?? null,
  frequency: plan.frequency,
  installments: plan.installments,
  installmentAmount: plan.installmentAmount,
  total: plan.total,
  firstDate: plan.firstDate,
  monthlyRate: plan.monthlyRate,
});

const planRequestOf = (plan: PlanOf): LoanPlanRequest => ({
  ...(plan.kind === 'INTEREST_ONLY' ? { kind: 'INTEREST_ONLY' as const, finalDate: plan.finalDate ?? plan.firstDate } : { installments: plan.installments }),
  frequency: plan.frequency,
  installmentAmount: plan.installmentAmount,
  firstDate: plan.firstDate,
  monthlyRate: plan.monthlyRate,
});

export function planFor(
  request: LoanPlanRequest,
  capital: number,
  standing: { paid: number; interestPaid: number; outstanding: number } = { paid: 0, interestPaid: 0, outstanding: capital },
): PlanOf {
  const monthlyRate = request.monthlyRate ?? null;
  const core: LoanPlan =
    request.kind === 'INTEREST_ONLY'
      ? interestOnlyPlan(
          {
            frequency: request.frequency,
            installmentAmount: request.installmentAmount,
            firstDate: request.firstDate,
            finalDate: request.finalDate ?? request.firstDate,
            monthlyRate,
          },
          capital,
        )
      : {
          kind: 'EQUAL',
          frequency: request.frequency,
          installments: request.installments ?? 1,
          installmentAmount: request.installmentAmount,
          total:
            request.total ??
            planTotal({
              principal: capital,
              frequency: request.frequency,
              installments: request.installments ?? 1,
              installmentAmount: request.installmentAmount,
              monthlyRate,
            }),
          firstDate: request.firstDate,
          monthlyRate,
        };
  const figures = planFigures(core, capital);
  const rows = loanInstallments(core, capital, { ...standing, status: 'OPEN' }, dayKey(new Date()));
  const where = loanPlanStanding(rows, standing.outstanding, core.kind);
  return {
    kind: core.kind ?? 'EQUAL',
    frequency: core.frequency,
    installments: core.installments,
    installmentAmount: core.installmentAmount,
    total: core.total,
    firstDate: core.firstDate,
    finalDate: core.finalDate ?? null,
    monthlyRate,
    interest: figures.interest,
    installmentCapital: figures.installmentCapital,
    installmentInterest: figures.installmentInterest,
    lastInstallment: figures.lastInstallment,
    lastDate: figures.lastDate,
    capital,
    paid: standing.paid,
    interestPaid: standing.interestPaid,
    remaining: where.remaining,
    overdue: where.overdue,
    nextInstallment: where.nextInstallment,
    nextDue: ((row) => (row ? { number: row.number, dueDate: row.dueDate, pending: row.pending } : null))(
      rows.find((item) => item.status === 'UPCOMING'),
    ),
  };
}

export const loan = (id: string, fields: Partial<Loan> = {}): Loan => ({
  id,
  lender: 'Don Efraín Rojas',
  principal: 1000000,
  loanDate: '2026-12-01',
  notes: null,
  disbursement: {
    date: '2026-12-01',
    paymentMethod: { id: 'pm-Efectivo', name: 'Efectivo', type: 'CASH' },
    amount: 1000000,
    deducted: 0,
  },
  capitalPaid: 0,
  interestPaid: 0,
  discounted: 0,
  outstanding: 1000000,
  planCapital: fields.principal ?? 1000000,
  status: 'OPEN',
  canDelete: true,
  plan: null,
  createdBy: { id: 'u1', name: 'Ana Propietaria' },
  createdAt: '2026-12-01T15:00:00.000Z',
  ...fields,
});

export const paymentOf = (id: string, fields: Partial<LoanPayment> = {}): LoanPayment => ({
  id,
  kind: 'PAYMENT',
  deleteNeedsPlan: false,
  deleteRemovesPlan: false,
  paymentDate: '2026-12-21',
  amount: 20000,
  interest: 3333,
  capital: 16667,
  paymentMethod: { id: 'pm-Efectivo', name: 'Efectivo', type: 'CASH' },
  notes: null,
  receipts: [],
  createdBy: { id: 'u1', name: 'Ana Propietaria' },
  createdAt: '2026-12-21T15:00:00.000Z',
  ...fields,
});

export const PASSWORD = 'Clave-de-prueba-1';

export const ME = {
  user: { id: 'u1', name: 'Ana Propietaria', email: 'ana@pos.test' },
  organization: { id: 'o1', name: 'Tienda Ana' },
  role: 'OWNER' as const,
  store: null,
  features: { paymentReceipts: true },
};

export type StockAlert = DashboardStockAlerts['data'][number];
export type SalesPoint = DashboardSalesByPeriod['data'][number];
export type TopProduct = DashboardTopProducts['data'][number];
export type CashRow = DashboardCashStatus['data'][number];

export const salesPoint = (period: string, revenue: number, fields: Partial<SalesPoint> = {}): SalesPoint => ({
  period,
  revenue,
  salesCount: 1,
  averageTicket: revenue,
  ...fields,
});

export const topProduct = (productName: string, quantitySold: number, totalRevenue: number, fields: Partial<TopProduct> = {}): TopProduct => ({
  productId: `p-${productName}`,
  productName,
  productImage: null,
  quantitySold,
  totalRevenue,
  numberOfSales: 1,
  percentageOfTotal: 10,
  categoryName: null,
  brandName: null,
  currentStock: 5,
  ...fields,
});

export const cashRow = (paymentMethodName: string, totalAmount: number, transactionCount: number, percentageOfTotal: number, fields: Partial<CashRow> = {}): CashRow => ({
  paymentMethodId: `m-${paymentMethodName}`,
  paymentMethodName,
  paymentType: 'CASH',
  totalAmount,
  transactionCount,
  percentageOfTotal,
  averageTransactionAmount: transactionCount ? Math.round(totalAmount / transactionCount) : 0,
  ...fields,
});

type Day = DashboardKpis['today'];

export function dashboardKpis(
  today: Day = { revenue: 0, salesCount: 0, averageTicket: 0 },
  yesterday: Day = { revenue: 0, salesCount: 0, averageTicket: 0 },
  change: Day = { revenue: 0, salesCount: 0, averageTicket: 0 },
): DashboardKpis {
  return { date: '2026-12-11', today, yesterday, change };
}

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

const withoutCost = <Item extends { costPrice?: number; lossPerUnit?: number | null }>({
  costPrice: _cost,
  lossPerUnit: _loss,
  ...rest
}: Item) => rest;

export const lossOf = (costPrice: number, salePrice: number) =>
  costPrice > 0 && salePrice < costPrice ? Math.round((costPrice - salePrice) * 100) / 100 : null;

export const pricedProduct = (name: string, costPrice: number, salePrice: number, fields: Partial<Product> = {}): Product =>
  product(name, { costPrice, salePrice, lossPerUnit: lossOf(costPrice, salePrice), ...fields });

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
  description: null,
  categoryId: null,
  brandId: null,
  unitMeasureId: null,
  category: null,
  brand: null,
  unitMeasure: null,
  alcoholGrade: null,
  volume: null,
  size: null,
  color: null,
  model: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  ...fields,
});

export const stockMovement = (id: string, fields: Partial<StockMovementDetail> = {}): StockMovementDetail => ({
  id,
  type: 'IN',
  quantity: 6,
  previousStock: 8,
  newStock: 14,
  reason: null,
  reference: null,
  storeId: null,
  createdAt: new Date().toISOString(),
  product: { id: 'p-Aceite', name: 'Aceite', sku: null, imageUrl: null },
  user: { id: 'u1', name: 'Ana Propietaria', email: 'ana@pos.test' },
  source: null,
  deletion: { allowed: true, reason: null },
  ...fields,
});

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

export const customerDetail = (
  firstName: string,
  lastName: string,
  fields: Partial<CustomerDetail> = {},
): CustomerDetail => ({
  ...customer(firstName, lastName),
  address: null,
  city: null,
  department: null,
  createdAt: '2026-12-01T15:00:00.000Z',
  updatedAt: '2026-12-01T15:00:00.000Z',
  ...fields,
});

export const shop = (name: string, fields: Partial<Store> = {}): Store => ({
  id: `s-${name}`,
  name,
  address: 'Calle 1',
  city: null,
  department: null,
  phone: null,
  isActive: true,
  description: null,
  saleNumberPrefix: 'T',
  lastSaleNumber: 0,
  ...fields,
});

export const seller = (name: string, overrides: Partial<Seller> = {}): Seller => ({
  id: `se-${name}`,
  name,
  isActive: true,
  hasAccount: false,
  ...overrides,
});

export const paymentMethod = (name: string, type: PaymentMethod['type']): PaymentMethod => ({
  id: `pm-${name}`,
  name,
  type,
  isActive: true,
});

export const shiftOption = (name: string, fields: Partial<ShiftOption> = {}): ShiftOption => ({
  id: `r-${name}`,
  name,
  store: { id: 'st1', name: 'Tienda Centro' },
  lastCountedCash: null,
  openShift: null,
  ...fields,
});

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

export const otherShift = (cashRegister: string, person: string, fields: Partial<Shift> = {}): Shift =>
  openShift(cashRegister, { id: `s-${cashRegister.replaceAll(' ', '-')}`, openedBy: { id: `u-${person}`, name: person }, ...fields });

export const pastShift = (cashRegister: string, fields: Partial<ShiftHistoryItem> = {}): ShiftHistoryItem => ({
  id: `h-${cashRegister}`,
  status: 'CLOSED',
  openedAt: '2026-12-09T13:00:00.000Z',
  closedAt: '2026-12-09T23:00:00.000Z',
  forced: false,
  cashRegister: { id: `r-${cashRegister}`, name: cashRegister },
  store: { id: 'st1', name: 'Tienda Centro' },
  openedBy: { id: 'u9', name: 'Carlos Ruiz' },
  count: null,
  ...fields,
});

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

export const closingShift = (cashRegister: string, count: NonNullable<Shift['count']>): Shift =>
  openShift(cashRegister, { status: 'CLOSING', count });

const toSummary = ({ id, saleNumber, status, overdue, saleDate, dueDate, total, balance, approvedWithoutStock, store, seller, customer, createdBy, itemsCount, writeOff }: Sale): SaleSummary =>
  ({ id, saleNumber, status, overdue, saleDate, dueDate, total, balance, approvedWithoutStock, store, seller, customer: customer && { id: customer.id, name: customer.name }, createdBy, itemsCount, writeOff });

type SaleCustomer = NonNullable<Sale['customer']>;
type SaleLine = Sale['items'][number];

const saleCustomer = (customer: Pick<SaleCustomer, 'id' | 'name'>): SaleCustomer => ({
  email: null,
  phone: null,
  document: null,
  documentType: null,
  ...customer,
});

const saleLine = (line: Omit<SaleLine, 'product'>): SaleLine => ({
  product: { image: null, description: null, unitMeasure: null, volume: null, alcoholGrade: null, size: null, color: null },
  ...line,
});

type SaleFields = Partial<Omit<Sale, 'customer' | 'items'>> & {
  customer?: Pick<SaleCustomer, 'id' | 'name'> | null;
  items?: Omit<SaleLine, 'product'>[];
};

export const sale = (saleNumber: string, { customer, items, ...fields }: SaleFields = {}): Sale => ({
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
  customer: customer ? saleCustomer(customer) : null,
  createdBy: { id: ME.user.id, name: ME.user.name },
  itemsCount: (items ?? [null]).length,
  subtotal: fields.total ?? 5000,
  items: (items ?? [{ id: 'i1', productId: 'p1', productName: 'Arroz', quantity: 2, unitPrice: 2500, subtotal: 5000 }]).map(saleLine),
  payments: [
    {
      id: 'pg1',
      amount: 5000,
      reference: null,
      notes: null,
      paymentDate: '2026-12-09T15:00:00.000Z',
      shiftId: 't1',
      shiftStatus: 'OPEN',
      lockReason: null,
      paymentMethod: { id: 'm1', name: 'Efectivo', type: 'CASH' },
      recovered: false,
    },
  ],
  createdAt: '2026-12-09T15:00:00.000Z',
  ...fields,
  writeOff: fields.writeOff ?? null,
});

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

export const assistantConnection = (id: string, fields: Partial<AssistantConnection> = {}): AssistantConnection => ({
  id,
  assistant: { name: 'Claude', domain: 'claude.ai' },
  organization: { id: 'o1', name: 'Don Pepe' },
  access: 'OPERATE',
  connectedAt: '2026-12-10T13:30:00.000Z',
  lastUsedAt: null,
  ...fields,
});

const toPurchaseSummary = ({
  items,
  notes: _notes,
  payments: _payments,
  discounts: _discounts,
  plan: _plan,
  installments: _installments,
  nextInstallment: _nextInstallment,
  ...rest
}: Purchase): PurchaseSummary => ({
  ...rest,
  itemCount: items.length,
});

const sumCents = (rows: { amount: number }[]) => rows.reduce((total, row) => total + Math.round(row.amount * 100), 0);

export function derivePayables(item: Purchase): Purchase {
  const paidCents = sumCents(item.payments);
  const discountedCents = sumCents(item.discounts);
  const payments = item.payments.map((payment) => ({ ...payment, receipts: payment.receipts ?? [] }));
  const base = { ...item, payments, paid: paidCents / 100, discounted: discountedCents / 100 };
  if (item.status !== 'RECEIVED' || (item.paymentStatus !== 'OWING' && item.paymentStatus !== 'PAID')) return base;
  const balanceCents = Math.max(Math.round(item.total * 100) - paidCents - discountedCents, 0);
  const paymentStatus = balanceCents === 0 ? 'PAID' : 'OWING';
  const { plan } = item;
  if (!plan) return { ...base, balance: balanceCents / 100, paymentStatus, overdue: 0, installments: [], nextInstallment: null };
  const today = new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10);
  const covering = sumCents(item.payments.filter((payment) => payment.paymentDate >= plan.firstDate));
  const installments = coverInstallments(scheduleInstallments(plan, (balanceCents + covering) / 100), covering / 100, today);
  const next = installments.find((installment) => installment.status === 'UPCOMING');
  return {
    ...base,
    balance: balanceCents / 100,
    paymentStatus,
    overdue:
      installments.filter((installment) => installment.status === 'OVERDUE').reduce((total, row) => total + Math.round(row.pending * 100), 0) / 100,
    installments,
    nextInstallment: next ? { dueDate: next.dueDate, amount: next.pending } : null,
  };
}

export const purchase = (
  purchaseNumber: string,
  supplier: string,
  lines: { product: string; quantity: number; unitCost: number }[],
  fields: Partial<Purchase> = {},
): Purchase => ({
  id: `pu-${purchaseNumber}`,
  purchaseNumber,
  status: 'PENDING',
  kind: 'PURCHASE',
  stillOwed: false,
  balanceDate: null,
  total: lines.reduce((sum, line) => sum + line.quantity * line.unitCost, 0),
  purchaseDate: '2026-12-10T15:00:00.000Z',
  receivedDate: null,
  notes: null,
  supplier: { id: `su-${supplier}`, name: supplier, contactName: null, taxId: null, email: null },
  items: lines.map((line, index) => ({
    id: `${purchaseNumber}-${index}`,
    productId: `p-${line.product}`,
    productName: line.product,
    quantity: line.quantity,
    unitCost: line.unitCost,
    subtotal: line.quantity * line.unitCost,
  })),
  paid: 0,
  discounted: 0,
  balance: 0,
  paymentStatus: null,
  overdue: 0,
  plan: null,
  installments: [],
  nextInstallment: null,
  payments: [],
  discounts: [],
  createdAt: '2026-12-10T15:00:00.000Z',
  updatedAt: '2026-12-10T15:00:00.000Z',
  ...fields,
});

export const supplier = (name: string, fields: Partial<Supplier> = {}): Supplier => ({
  id: `su-${name}`,
  name,
  contactName: null,
  email: null,
  phone: null,
  address: null,
  city: null,
  department: null,
  taxId: null,
  isActive: true,
  createdAt: '2026-04-10T15:00:00.000Z',
  updatedAt: '2026-11-10T15:00:00.000Z',
  ...fields,
});
