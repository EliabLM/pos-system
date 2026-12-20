import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AUDIT_EVENTS, READ_ONLY_EVENTS, themeOf, type AuditEvent, type AuditTheme } from '@pos/core/audit';

const corePackage = JSON.parse(
  readFileSync(new URL('../../../packages/core/package.json', import.meta.url), 'utf8'),
) as { exports: Record<string, string> };

const WRITES: Record<string, readonly AuditEvent[]> = {
  'sales:createSale': ['sale.created', 'sale.discount_applied', 'sale.price_raised'],
  'sales:recordSale': ['sale.created', 'sale.discount_applied', 'sale.price_raised'],
  'sale-cancel:cancelSale': ['sale.cancelled', 'cash_movement.created'],
  'sale-payments:addSalePayment': ['sale_payment.created'],
  'sale-payments:updateSalePayment': ['sale_payment.updated'],
  'sale-payments:deleteSalePayment': ['sale_payment.deleted'],
  'pending-sales:requestSaleApproval': ['sale.approval_requested'],
  'pending-sales:withdrawPendingSale': ['sale.approval_withdrawn'],
  'pending-sales:cancelShiftPendingSales': ['sale.approval_cancelled'],
  'pending-sales:approvePendingSale': ['sale.created', 'sale.approval_approved'],
  'pending-sales:rejectPendingSale': ['sale.approval_rejected'],
  'pending-sales:createSaleApprovingShortages': ['sale.created', 'sale.approval_approved'],
  'shifts:openShift': ['shift.opened'],
  'shift-close:countShift': ['shift.counted'],
  'shift-close:closeShift': ['shift.closed', 'sale.approval_cancelled'],
  'shift-close:forceCloseShift': ['shift.counted', 'shift.closed', 'sale.approval_cancelled'],
  'shift-movements:recordShiftMovement': ['cash_movement.created'],
  'assistant-operations:confirmAssistantOperation': [
    'sale.created',
    'sale.approval_requested',
    'sale.approval_approved',
    'sale.approval_rejected',
    'sale_payment.created',
    'shift.opened',
    'cash_movement.created',
  ],
  'expenses:recordExpense': ['expense.created'],
  'expenses:updateExpense': ['expense.updated'],
  'expenses:deleteExpense': ['expense.deleted'],
  'expense-categories:createExpenseCategory': ['expense_category.created'],
  'expense-categories:updateExpenseCategory': ['expense_category.updated'],
  'expense-categories:deleteExpenseCategory': ['expense_category.deleted'],
  'purchases:receivePurchase': ['purchase.received'],
  'purchases:cancelPurchase': ['purchase.cancelled'],
  'users:changeMemberPassword': ['user.password_changed'],
  'users:removeMember': ['user.removed'],
  'users:restoreMember': ['user.restored'],
};

const BITACORA_ISSUES = ['#600', '#601'] as const;

const PENDING: Record<string, { issue: (typeof BITACORA_ISSUES)[number]; theme: AuditTheme }> = {
  'product-writes:createProduct': { issue: '#600', theme: 'CATALOG' },
  'product-writes:updateProduct': { issue: '#600', theme: 'CATALOG' },
  'product-writes:deleteProduct': { issue: '#600', theme: 'CATALOG' },
  'purchases:createPurchase': { issue: '#600', theme: 'PURCHASES' },
  'stock-movements:recordStockMovements': { issue: '#600', theme: 'INVENTORY' },
  'stock-movements:recordStockEntries': { issue: '#600', theme: 'INVENTORY' },
  'stock-movements:deleteLastStockMovement': { issue: '#600', theme: 'INVENTORY' },
  'catalog-writes:createBrand': { issue: '#600', theme: 'CATALOG' },
  'catalog-writes:updateBrand': { issue: '#600', theme: 'CATALOG' },
  'catalog-writes:deleteBrand': { issue: '#600', theme: 'CATALOG' },
  'catalog-writes:createCategory': { issue: '#600', theme: 'CATALOG' },
  'catalog-writes:updateCategory': { issue: '#600', theme: 'CATALOG' },
  'catalog-writes:deleteCategory': { issue: '#600', theme: 'CATALOG' },
  'catalog-writes:createPaymentMethod': { issue: '#600', theme: 'CATALOG' },
  'catalog-writes:updatePaymentMethod': { issue: '#600', theme: 'CATALOG' },
  'catalog-writes:deletePaymentMethod': { issue: '#600', theme: 'CATALOG' },
  'catalog-writes:createSeller': { issue: '#600', theme: 'CATALOG' },
  'catalog-writes:updateSeller': { issue: '#600', theme: 'CATALOG' },
  'catalog-writes:deleteSeller': { issue: '#600', theme: 'CATALOG' },
  'catalog-writes:createUnitMeasure': { issue: '#600', theme: 'CATALOG' },
  'catalog-writes:updateUnitMeasure': { issue: '#600', theme: 'CATALOG' },
  'catalog-writes:deleteUnitMeasure': { issue: '#600', theme: 'CATALOG' },
  'own-seller:createOwnSeller': { issue: '#600', theme: 'CATALOG' },
  'own-seller:syncOwnSellerName': { issue: '#600', theme: 'CATALOG' },
  'own-seller:ensureOwnSellers': { issue: '#600', theme: 'CATALOG' },
  'stores:createStore': { issue: '#600', theme: 'BUSINESS' },
  'stores:updateStore': { issue: '#600', theme: 'BUSINESS' },
  'stores:deleteStore': { issue: '#600', theme: 'BUSINESS' },
  'cash-registers:createCashRegister': { issue: '#600', theme: 'BUSINESS' },
  'cash-registers:updateCashRegister': { issue: '#600', theme: 'BUSINESS' },
  'suppliers:createSupplier': { issue: '#600', theme: 'PURCHASES' },
  'suppliers:updateSupplier': { issue: '#600', theme: 'PURCHASES' },
  'suppliers:deleteSupplier': { issue: '#600', theme: 'PURCHASES' },
  'suppliers:toggleSupplierActive': { issue: '#600', theme: 'PURCHASES' },
  'business-config:createBusinessSetting': { issue: '#600', theme: 'BUSINESS' },
  'business-config:updateBusinessSetting': { issue: '#600', theme: 'BUSINESS' },
  'organizations:createOrganization': { issue: '#600', theme: 'BUSINESS' },
  'users:updateMember': { issue: '#600', theme: 'USERS' },
  'users:setMemberActive': { issue: '#600', theme: 'USERS' },
  'users:softDeleteMember': { issue: '#600', theme: 'USERS' },
  'assistant-connections:disconnectAssistant': { issue: '#600', theme: 'USERS' },
  'assistant-connections:disconnectAssistantOnce': { issue: '#600', theme: 'USERS' },
  'invitations:createInvitation': { issue: '#601', theme: 'USERS' },
  'invitations:cancelInvitation': { issue: '#601', theme: 'USERS' },
};

const PENDING_BASE = 44;

const BETTER_AUTH = new Set(['auth:createAuth']);

const WRITTEN_ELSEWHERE: Record<string, readonly AuditEvent[]> = {
  'Better Auth, fuera de nuestra transacción (ADR 0019)': [
    'auth.login',
    'auth.logout',
    'invitation.created',
    'invitation.cancelled',
    'invitation.accepted',
  ],
  'escrituras pendientes que ya registran una parte': ['user.role_changed', 'product.price_changed', 'stock.adjusted'],
  'la edición de una venta en la web (updateSale, ADR 0002)': ['sale.updated'],
};

const STEPS: Record<string, string> = {
  'stock:recordStockLines': 'el stock de una venta, una anulación, una compra o un movimiento; lo registra quien la llama',
  'stock-movements:auditStockChange': 'escribe stock.adjusted por recordStockMovements',
  'assistant-connections:revokeAssistantConnections': 'parte de user.removed y user.password_changed',
  'audit:audit': 'la Bitácora misma',
  'audit:auditChange': 'la Bitácora misma',
  'audit:auditSafely': 'la Bitácora misma (excepción de Better Auth)',
};

const NOT_BUSINESS_WRITES = new Set([
  'idempotency:runIdempotent',
  'assistant-connections:recordAssistantUse',
  'assistant:chooseConnectionOrganization',
  'product-writes:discardUnusedProductImage',
  'images:uploadProductImage',
  'images:copyImagesToStorage',
  'images:sweepOrphanImages',
  'images:createImageUploadQuota',
  'assistant-operations:prepareSale',
  'assistant-operations:preparePayment',
  'assistant-operations:prepareOpening',
  'assistant-operations:prepareMovement',
  'assistant-operations:prepareDecision',
  'tenant-db:scopeClient',
  'tenant-db:systemSetting',
  'tenant-db:tenantSetting',
]);

const READS_AND_LOCKS = new Set([
  'actor-profile:getActorProfile',
  'actor:createActorResolver',
  'assistant-connections:listOwnAssistantConnections',
  'assistant-operations:priceChangedSincePreviewMessage',
  'assistant-operations:stockChangedSincePreviewMessage',
  'assistant:canConnectOrganization',
  'assistant:findAssistantClient',
  'assistant:findAssistantConnection',
  'assistant:listConnectableOrganizations',
  'audit-queries:findAuditLogs',
  'audit-queries:listAuditLogs',
  'audit:auditChanges',
  'audit:auditValues',
  'audit:themeOf',
  'auth/env:assertAuthEnv',
  'auth/options:assertAuthEnv',
  'auth/options:buildAuthOptions',
  'auth/options:secureCookiesFromEnv',
  'business-config:getBusinessConfig',
  'business-config:getBusinessType',
  'cash-registers:findCashRegisters',
  'catalogs:findActiveSellers',
  'catalogs:findBrands',
  'catalogs:findCategories',
  'catalogs:findPaymentMethods',
  'catalogs:findSellers',
  'catalogs:findUnitMeasures',
  'catalogs:listBrands',
  'catalogs:listCashRegisters',
  'catalogs:listCategories',
  'catalogs:listPaymentMethods',
  'catalogs:listSellers',
  'catalogs:listStores',
  'catalogs:listUnitMeasures',
  'customer-balance:getCustomerBalance',
  'customer-reports:getCustomerActivityReport',
  'customer-reports:getCustomerCohortReport',
  'customer-reports:getCustomerRetentionReport',
  'customer-reports:getCustomerSegmentsReport',
  'customer-reports:getCustomerSummaryReport',
  'customer-reports:getTopCustomersReport',
  'customers:customerWhere',
  'customers:getCustomerDetail',
  'customers:listCustomers',
  'dashboard:dashboardStore',
  'dashboard:getDashboardCashStatus',
  'dashboard:getDashboardKpis',
  'dashboard:getDashboardSalesByPeriod',
  'dashboard:getDashboardStockAlerts',
  'dashboard:getDashboardTopProducts',
  'expense-categories:categoryDeleteBlockedMessage',
  'expense-categories:lockExpenseCategory',
  'expenses:listExpenseCategories',
  'expenses:listExpenses',
  'financial-reports:getCashFlowReport',
  'financial-reports:getProfitLossReport',
  'financial-reports:getProfitabilityReport',
  'idempotency:findStoredResponse',
  'images:assertValidKey',
  'images:detectImageType',
  'images:imageEtag',
  'images:imageStorageFromEnv',
  'images:isOrgProductImageKey',
  'images:isValidKey',
  'images:keyFromProductImagePath',
  'images:maxUploadBytes',
  'images:processProductImage',
  'images:productImageKey',
  'images:productImagePath',
  'images:readUploadedImage',
  'images:s3ConfigFromEnv',
  'inventory-reports:getInventoryRotationReport',
  'inventory-reports:getInventoryValuationReport',
  'inventory-reports:getStockMovementsReport',
  'inventory-reports:getStockStatusReport',
  'invitations:findPendingInvitations',
  'pending-sales:countPendingSales',
  'pending-sales:findPendingSale',
  'pending-sales:listPendingSales',
  'prisma-client:createPrismaClient',
  'product-writes:isOrgProductImage',
  'products:findProduct',
  'products:findProducts',
  'products:getProductDetail',
  'products:listProducts',
  'purchases:findPurchase',
  'purchases:findPurchases',
  'purchases:listPurchases',
  'report-queries:customerPurchaseMonths',
  'report-queries:dailyExpensesByCategory',
  'report-queries:dailyExpensesByMethod',
  'report-queries:dailyPaymentsByMethod',
  'report-queries:dailySales',
  'report-queries:periodOfDay',
  'report-queries:salePaymentsByMethod',
  'report-queries:saleWhere',
  'report-queries:salesByCategory',
  'report-queries:salesBySeller',
  'report-queries:salesPerProduct',
  'report-queries:salesTotals',
  'report-queries:salesTotalsByBucket',
  'report-queries:scopeBounds',
  'report-queries:topProductsByRevenue',
  'report-queries:unitsSoldByProduct',
  'sale-payments:dueDateRemovalDenial',
  'sale-payments:lockSale',
  'sale-payments:manualStatusDenial',
  'sale-payments:overBalanceMessage',
  'sale-queries:balanceOf',
  'sale-queries:findSale',
  'sale-queries:findSaleRecord',
  'sale-queries:findSales',
  'sale-queries:isOverdue',
  'sale-queries:listSales',
  'sale-queries:overdueWhere',
  'sale-queries:saleScope',
  'sales-day:findSalesStore',
  'sales-day:getSalesTotals',
  'sales-day:storeLabels',
  'sales-reports:collectedByPaymentMethod',
  'sales-reports:getDetailedSalesReport',
  'sales-reports:getSalesByCategoryReport',
  'sales-reports:getSalesByPaymentMethodReport',
  'sales-reports:getSalesByProductReport',
  'sales-reports:getSalesBySellerReport',
  'sales:checkSale',
  'sales:holdActiveCustomer',
  'sales:holdNewSaleCustomer',
  'sales:priceChangedMessage',
  'shift-cash:expectedCash',
  'shift-cash:lockShift',
  'shift-close:listUnclosedShifts',
  'shift-close:lockOwnShift',
  'shift-history:buildShiftReport',
  'shift-history:getShiftReport',
  'shift-history:listShifts',
  'shift-movements:getCurrentShiftSummary',
  'shift-status:getShiftStatus',
  'shifts:findCurrentShift',
  'shifts:getShiftOptions',
  'shifts:isShiftInClosingError',
  'shifts:toMoney',
  'stock-movements:findStockMovement',
  'stock-movements:findStockMovements',
  'stock-movements:listStockMovements',
  'stock:lockProducts',
  'stock:movementTimes',
  'stock:stockShortages',
  'stores:findAssignableStore',
  'stores:findStores',
  'stores:getStore',
  'suppliers:findSuppliers',
  'suppliers:listSuppliers',
  'users:findMembers',
  'users:getMember',
  'users:listMembers',
  'users:memberStatusOf',
  'violated-constraint:violatedConstraint',
]);

const isClass = (value: unknown) => typeof value === 'function' && /^class\s/.test(Function.prototype.toString.call(value));

const MONEY_THEMES: readonly AuditTheme[] = ['SALES', 'CASH'];

describe('toda escritura del núcleo declara su evento de la Bitácora (#599, ADR 0065)', () => {
  it('cada función del núcleo está clasificada: escritura con su evento, pendiente de #600 o #601, o lectura', async () => {
    const classified = [
      ...Object.keys(WRITES),
      ...Object.keys(PENDING),
      ...BETTER_AUTH,
      ...Object.keys(STEPS),
      ...NOT_BUSINESS_WRITES,
      ...READS_AND_LOCKS,
    ];
    expect(classified.filter((name, index) => classified.indexOf(name) !== index)).toEqual([]);
    const candidates: string[] = [];
    for (const [subpath, target] of Object.entries(corePackage.exports)) {
      if (!target.includes('/adapters/')) continue;
      const name = subpath.replace(/^\.\//, '');
      const module = (await import(`@pos/core/${name}`)) as Record<string, unknown>;
      for (const [exported, value] of Object.entries(module)) {
        if (typeof value === 'function' && !isClass(value)) candidates.push(`${name}:${exported}`);
      }
    }

    expect(candidates.filter((candidate) => !classified.includes(candidate))).toEqual([]);
    expect(classified.filter((name) => !candidates.includes(name))).toEqual([]);
  });

  it('cada evento declarado existe y tiene su tema', () => {
    for (const events of Object.values(WRITES)) {
      for (const event of events) {
        expect(AUDIT_EVENTS).toContain(event);
        expect(themeOf(event)).toMatch(/^[A-Z]+$/);
      }
    }
  });

  it('todo evento que se escribe hoy lo declara alguna escritura o Better Auth', () => {
    const written = new Set([...Object.values(WRITES).flat(), ...Object.values(WRITTEN_ELSEWHERE).flat()]);
    const readOnly: readonly string[] = READ_ONLY_EVENTS;
    expect(AUDIT_EVENTS.filter((event) => !written.has(event) && !readOnly.includes(event))).toEqual([]);
  });

  it('la lista de pendientes no tiene escrituras de dinero y solo baja', () => {
    const money = Object.entries(PENDING).filter(([, pending]) => MONEY_THEMES.includes(pending.theme));
    expect(money).toEqual([]);
    expect(Object.keys(PENDING).length).toBeLessThanOrEqual(PENDING_BASE);
    for (const pending of Object.values(PENDING)) expect(BITACORA_ISSUES).toContain(pending.issue);
  });
});
