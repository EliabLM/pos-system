import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { AUDIT_EVENTS, READ_ONLY_EVENTS, themeOf, type AuditEvent, type AuditTheme } from '@pos/core/audit';
import { writeSites } from './write-sites.js';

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
  'supplier-payments:recordPurchasePayment': ['supplier_payment.created'],
  'supplier-payments:updatePurchasePayment': ['supplier_payment.updated'],
  'supplier-payment-allocation:recordSupplierPayment': ['supplier_payment.created'],
  'supplier-payments:deletePurchasePayment': ['supplier_payment.deleted'],
  'payment-receipts:addPaymentReceipt': ['supplier_payment.receipt_added'],
  'payment-receipts:removePaymentReceipt': ['supplier_payment.receipt_removed'],
  'supplier-discounts:recordPurchaseDiscount': ['supplier_discount.created'],
  'supplier-discounts:updatePurchaseDiscount': ['supplier_discount.updated'],
  'supplier-discounts:deletePurchaseDiscount': ['supplier_discount.deleted'],
  'payment-plans:setPurchasePaymentPlan': ['payment_plan.created', 'payment_plan.updated'],
  'payment-plans:removePurchasePaymentPlan': ['payment_plan.removed'],
  'opening-balances:createOpeningBalance': ['opening_balance.created'],
  'opening-balances:updateOpeningBalance': ['opening_balance.updated'],
  'opening-balances:deleteOpeningBalance': ['opening_balance.deleted'],
  'opening-balances:markPurchaseStillOwed': ['purchase.still_owed'],
  'opening-balances:undoPurchaseStillOwed': ['purchase.still_owed_undone'],
  'users:changeMemberPassword': ['user.password_changed'],
  'users:removeMember': ['user.removed'],
  'users:restoreMember': ['user.restored'],
  'users:updateMember': ['user.updated', 'user.password_changed'],
  'users:setMemberActive': ['user.updated'],
  'assistant-connections:disconnectAssistant': ['assistant_connection.deleted'],
  'assistant-connections:disconnectAssistantOnce': ['assistant_connection.deleted'],
  'product-writes:createProduct': ['product.created'],
  'product-writes:updateProduct': ['product.updated'],
  'product-writes:deleteProduct': ['product.deleted'],
  'purchases:createPurchase': ['purchase.created'],
  'stock-movements:recordStockMovements': ['stock_movement.created'],
  'stock-movements:deleteLastStockMovement': ['stock_movement.deleted'],
  'catalog-writes:createBrand': ['brand.created'],
  'catalog-writes:updateBrand': ['brand.updated'],
  'catalog-writes:deleteBrand': ['brand.deleted'],
  'catalog-writes:createCategory': ['category.created'],
  'catalog-writes:updateCategory': ['category.updated'],
  'catalog-writes:deleteCategory': ['category.deleted'],
  'catalog-writes:createPaymentMethod': ['payment_method.created'],
  'catalog-writes:updatePaymentMethod': ['payment_method.updated'],
  'catalog-writes:deletePaymentMethod': ['payment_method.deleted'],
  'catalog-writes:createSeller': ['seller.created'],
  'catalog-writes:updateSeller': ['seller.updated'],
  'catalog-writes:deleteSeller': ['seller.deleted'],
  'catalog-writes:createUnitMeasure': ['unit_measure.created'],
  'catalog-writes:updateUnitMeasure': ['unit_measure.updated'],
  'catalog-writes:deleteUnitMeasure': ['unit_measure.deleted'],
  'customers:createCustomer': ['customer.created'],
  'customers:updateCustomer': ['customer.updated'],
  'customers:toggleCustomerActive': ['customer.updated'],
  'customers:deleteCustomer': ['customer.deleted'],
  'suppliers:createSupplier': ['supplier.created'],
  'suppliers:updateSupplier': ['supplier.updated'],
  'suppliers:toggleSupplierActive': ['supplier.updated'],
  'suppliers:deleteSupplier': ['supplier.deleted'],
  'stores:createStore': ['store.created', 'cash_register.created'],
  'stores:updateStore': ['store.updated'],
  'stores:deleteStore': ['store.deleted'],
  'cash-registers:createCashRegister': ['cash_register.created'],
  'cash-registers:updateCashRegister': ['cash_register.updated'],
  'business-config:createBusinessSetting': ['business_setting.created'],
  'business-config:updateBusinessSetting': ['business_setting.updated'],
  'organizations:createOrganization': ['organization.created'],
  'report-exports:exportReport': ['report.exported'],
  'own-seller:ensureOwnSellers': ['seller.created'],
};

const BETTER_AUTH: Record<string, readonly AuditEvent[]> = {
  'auth:createAuth': ['auth.login', 'auth.logout', 'auth.login_failed', 'invitation.accepted'],
  'email-confirmation:recordEmailConfirmed': ['user.email_verified'],
  'invitations:createInvitation': ['invitation.created', 'invitation.cancelled'],
  'invitations:cancelInvitation': ['invitation.cancelled'],
};

const BETTER_AUTH_EVENTS: readonly AuditEvent[] = [
  'auth.login',
  'auth.logout',
  'auth.login_failed',
  'invitation.created',
  'invitation.cancelled',
  'invitation.accepted',
  'user.email_verified',
];

const INNER_WRITES: Record<string, string> = {
  'adapters/auth/member-guard:withMembershipRules': 'auth:createAuth',
  'auth:recordAcceptedInvitation': 'auth:createAuth',
  'assistant-connections:removeConnections': 'assistant-connections:disconnectAssistant',
  'customers:changeCustomer': 'customers:updateCustomer',
  'invitations:cancelOlderInvitations': 'invitations:createInvitation',
  'organizations:create': 'organizations:createOrganization',
  'organizations:seed': 'organizations:createOrganization',
  'purchases:saveCosts': 'purchases:receivePurchase',
  'sale-payments:syncSaleStatus': 'sale-payments:addSalePayment',
  'stock-movements:recordAdjustments': 'stock-movements:recordStockMovements',
  'stock-movements:setStock': 'stock-movements:recordStockMovements',
  'suppliers:changeSupplier': 'suppliers:updateSupplier',
};

const WRITE_SITES: Record<string, readonly string[]> = {
  'adapters/auth/member-guard:withMembershipRules': ['membership.create'],
  'assistant-connections:recordAssistantUse': ['oauthConsent.updateMany'],
  'assistant-connections:removeConnections': [
    'oauthAccessToken.deleteMany',
    'oauthConsent.deleteMany',
    'oauthRefreshToken.deleteMany',
  ],
  'assistant:chooseConnectionOrganization': ['session.updateMany'],
  'audit:audit': ['auditLog.create'],
  'auth:recordAcceptedInvitation': ['membership.update'],
  'business-config:createBusinessSetting': ['systemConfig.create'],
  'business-config:updateBusinessSetting': ['systemConfig.update'],
  'cash-registers:createCashRegister': ['cashRegister.create'],
  'cash-registers:updateCashRegister': ['cashRegister.update'],
  'catalog-writes:createBrand': ['brand.create'],
  'catalog-writes:createCategory': ['category.create'],
  'catalog-writes:createPaymentMethod': ['paymentMethod.create'],
  'catalog-writes:createSeller': ['seller.create'],
  'catalog-writes:createUnitMeasure': ['unitMeasure.create'],
  'catalog-writes:deleteBrand': ['brand.update'],
  'catalog-writes:deleteCategory': ['category.update'],
  'catalog-writes:deletePaymentMethod': ['paymentMethod.update'],
  'catalog-writes:deleteSeller': ['seller.update'],
  'catalog-writes:deleteUnitMeasure': ['unitMeasure.update'],
  'catalog-writes:updateBrand': ['brand.update'],
  'catalog-writes:updateCategory': ['category.update'],
  'catalog-writes:updatePaymentMethod': ['paymentMethod.update'],
  'catalog-writes:updateSeller': ['seller.update'],
  'catalog-writes:updateUnitMeasure': ['unitMeasure.update'],
  'customers:changeCustomer': ['customer.update'],
  'customers:createCustomer': ['customer.create'],
  'customers:deleteCustomer': ['customer.update'],
  'due-notices:claimNoticeDelivery': ['noticeDelivery.createMany', 'noticeDelivery.updateMany'],
  'due-notices:markNoticeDeliveryFailed': ['noticeDelivery.updateMany'],
  'due-notices:markNoticeDeliverySent': ['noticeDelivery.updateMany'],
  'email-confirmation:rememberEmailConfirmation': ['verification.create', 'verification.deleteMany'],
  'email-confirmation:forgetEmailConfirmation': ['verification.deleteMany'],
  'email-confirmation:recordEmailConfirmed': ['user.update', 'verification.deleteMany'],
  'expense-categories:createExpenseCategory': ['expenseCategory.create'],
  'expense-categories:deleteExpenseCategory': ['expenseCategory.update'],
  'expense-categories:updateExpenseCategory': ['expenseCategory.update'],
  'expenses:deleteExpense': ['expense.update'],
  'expenses:recordExpense': ['expense.create'],
  'expenses:updateExpense': ['expense.update'],
  'idempotency:runIdempotent': ['idempotencyKey.createMany', 'idempotencyKey.deleteMany', 'idempotencyKey.update'],
  'invitations:cancelOlderInvitations': ['invitation.updateMany'],
  'organizations:create': ['membership.create', 'organization.create', 'session.updateMany'],
  'organizations:seed': [
    'brand.createMany',
    'category.createMany',
    'expenseCategory.createMany',
    'paymentMethod.createMany',
    'systemConfig.create',
    'unitMeasure.createMany',
  ],
  'own-seller:createOwnSeller': ['seller.create'],
  'own-seller:ensureOwnSellers': ['seller.createManyAndReturn'],
  'own-seller:syncOwnSellerName': ['seller.updateMany'],
  'payment-plans:removePurchasePaymentPlan': ['purchase.update'],
  'opening-balances:createOpeningBalance': ['purchase.create'],
  'opening-balances:updateOpeningBalance': ['purchase.update'],
  'opening-balances:deleteOpeningBalance': ['purchase.update'],
  'opening-balances:markPurchaseStillOwed': ['purchase.update'],
  'opening-balances:undoPurchaseStillOwed': ['purchase.update'],
  'payment-plans:setPurchasePaymentPlan': ['purchase.update'],
  'pending-sales:approvePendingSale': ['pendingSale.update'],
  'pending-sales:cancelShiftPendingSales': ['pendingSale.updateManyAndReturn'],
  'pending-sales:createSaleApprovingShortages': ['pendingSale.create'],
  'pending-sales:rejectPendingSale': ['pendingSale.update'],
  'pending-sales:requestSaleApproval': ['pendingSale.create'],
  'pending-sales:withdrawPendingSale': ['pendingSale.update'],
  'product-writes:createProduct': ['product.create'],
  'product-writes:deleteProduct': ['product.update'],
  'product-writes:updateProduct': ['product.update'],
  'purchases:cancelPurchase': ['purchase.update'],
  'purchases:createPurchase': ['purchase.create', 'purchaseItem.createMany'],
  'purchases:receivePurchase': ['purchase.update'],
  'purchases:saveCosts': ['sql:UPDATE'],
  'sale-cancel:cancelSale': ['cashMovement.create', 'sale.update'],
  'sale-payments:addSalePayment': ['salePayment.create'],
  'sale-payments:deleteSalePayment': ['salePayment.update'],
  'sale-payments:syncSaleStatus': ['sale.update', 'sale.update'],
  'sale-payments:updateSalePayment': ['salePayment.update'],
  'sales:recordSale': ['sale.create', 'saleItem.createMany', 'salePayment.createMany', 'store.update'],
  'shift-close:closeShift': ['cashShift.update'],
  'shift-close:countShift': ['cashShift.update'],
  'shift-movements:recordShiftMovement': ['cashMovement.create'],
  'shifts:openShift': ['cashShift.create'],
  'stock-movements:deleteLastStockMovement': ['stockMovement.delete'],
  'stock-movements:recordAdjustments': ['stockMovement.createManyAndReturn'],
  'stock-movements:setStock': ['sql:UPDATE'],
  'stock:recordStockLines': ['sql:UPDATE', 'stockMovement.createManyAndReturn'],
  'stores:createStore': ['cashRegister.create', 'store.create'],
  'stores:deleteStore': ['store.update'],
  'stores:updateStore': ['store.update'],
  'supplier-payments:recordPurchasePayment': ['supplierPayment.create'],
  'supplier-payments:updatePurchasePayment': ['supplierPayment.update'],
  'supplier-payment-allocation:recordSupplierPayment': ['supplierPayment.create'],
  'supplier-payments:deletePurchasePayment': ['supplierPayment.update'],
  'payment-receipts:addPaymentReceipt': ['paymentReceipt.upsert', 'paymentReceiptLink.createMany'],
  'payment-receipts:removePaymentReceipt': ['paymentReceipt.delete', 'paymentReceiptLink.deleteMany'],
  'supplier-discounts:recordPurchaseDiscount': ['supplierDiscount.create'],
  'supplier-discounts:updatePurchaseDiscount': ['supplierDiscount.update'],
  'supplier-discounts:deletePurchaseDiscount': ['supplierDiscount.update'],
  'suppliers:changeSupplier': ['supplier.update'],
  'suppliers:createSupplier': ['supplier.create'],
  'suppliers:deleteSupplier': ['supplier.update'],
  'users:restoreMember': ['membership.updateMany', 'seller.updateMany', 'user.update'],
  'users:setMemberActive': ['user.update'],
  'users:softDeleteMember': ['membership.updateMany', 'seller.updateMany', 'session.deleteMany', 'user.update'],
  'users:updateMember': ['account.upsert', 'membership.updateMany', 'noticeDelivery.deleteMany', 'session.deleteMany', 'user.update'],
};

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

const scannedWriteSites = () => {
  const modules = new Map(
    Object.entries(corePackage.exports).flatMap(([subpath, target]) => {
      const source = /^\.\/dist\/adapters\/(.+)\.js$/.exec(target)?.[1];
      return source ? [[source, subpath.replace(/^\.\//, '')] as const] : [];
    }),
  );
  const sites = writeSites(ROOT, [
    { path: 'packages/core/src/adapters', label: '' },
    { path: 'pos-system-server/src', label: 'server:', skip: ['test'] },
  ]);
  return Object.fromEntries(
    Object.entries(sites).map(([key, writes]) => {
      const file = key.slice(0, key.lastIndexOf(':'));
      const name = key.slice(key.lastIndexOf(':') + 1);
      const module = modules.get(file);
      if (module) return [`${module}:${name}`, writes];
      return [/^(client|server):/.test(file) ? key : `adapters/${file}:${name}`, writes];
    }),
  );
};


const STEPS: Record<string, string> = {
  'stock:recordStockLines': 'el stock de una venta, una anulación, una compra o un movimiento; lo registra quien la llama',
  'own-seller:createOwnSeller': 'el vendedor propio al crear la organización o aceptar una invitación; lo registra quien la llama',
  'own-seller:syncOwnSellerName': 'parte de user.updated',
  'users:softDeleteMember': 'parte de user.removed',
  'assistant-connections:revokeAssistantConnections': 'parte de user.removed y user.password_changed',
  'audit:audit': 'la Bitácora misma',
  'audit:auditChange': 'la Bitácora misma',
  'audit:auditSafely': 'la Bitácora misma (excepción de Better Auth)',
};

const NOT_BUSINESS_WRITES = new Set([
  'idempotency:runIdempotent',
  'due-notices:claimNoticeDelivery',
  'due-notices:markNoticeDeliverySent',
  'due-notices:markNoticeDeliveryFailed',
  'email-confirmation:issueEmailConfirmation',
  'email-confirmation:rememberEmailConfirmation',
  'email-confirmation:forgetEmailConfirmation',
  'email-confirmation:requestEmailConfirmation',
  'assistant-connections:recordAssistantUse',
  'assistant:chooseConnectionOrganization',
  'product-writes:discardUnusedProductImage',
  'images:uploadProductImage',
  'images:uploadPaymentReceiptImage',
  'images:copyImagesToStorage',
  'images:sweepOrphanImages',
  'images:createImageUploadQuota',
  'assistant-operations:prepareSale',
  'assistant-operations:preparePayment',
  'assistant-operations:prepareOpening',
  'assistant-operations:prepareMovement',
  'assistant-operations:prepareDecision',
  'assistant-operations:prepareReceipt',
  'tenant-db:scopeClient',
  'tenant-db:systemSetting',
  'tenant-db:tenantSetting',
]);

const READS_AND_LOCKS = new Set([
  'accounts-payable:loadPayableDebts',
  'due-notices:listDueNoticeOrganizations',
  'due-notices:loadOrganizationNotices',
  'email-confirmation:emailConfirmationLink',
  'email-confirmation:signEmailConfirmation',
  'email-confirmation:emailConfirmationClaims',
  'email-confirmation:assertLatestEmailConfirmation',
  'email-confirmation:getEmailConfirmationStatus',
  'accounts-payable:getAccountsPayableSummary',
  'accounts-payable:getAccountsPayableView',
  'accounts-payable:getPayableDebtRows',
  'accounts-payable:getSupplierAccount',
  'accounts-payable:listSuppliersWithBalance',
  'actor-profile:getActorProfile',
  'actor:createActorResolver',
  'assistant-connections:listOwnAssistantConnections',
  'assistant-operations:priceChangedSincePreviewMessage',
  'assistant-operations:stockChangedSincePreviewMessage',
  'assistant:canConnectOrganization',
  'assistant:findAssistantClient',
  'assistant:findAssistantConnection',
  'assistant:listConnectableOrganizations',
  'audit-queries:describeAuditEntry',
  'audit-queries:getAuditLog',
  'audit-queries:listAuditLogs',
  'audit:auditChanges',
  'audit:auditValues',
  'audit:themeOf',
  'auth/env:assertAuthEnv',
  'auth/options:assertAuthEnv',
  'auth/options:buildAuthOptions',
  'auth/options:channelFromOrigin',
  'auth/options:secureCookiesFromEnv',
  'business-config:getBusinessConfig',
  'business-config:getBusinessType',
  'cash-registers:findCashRegisters',
  'catalogs:findActiveSellers',
  'catalogs:findOwnSeller',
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
  'customer-purchases:findCustomerPurchases',
  'customer-purchases:getCustomerStatistics',
  'customer-purchases:listCustomerPurchases',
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
  'images:isOrgPaymentReceiptKey',
  'images:isOrgProductImageKey',
  'images:isPaymentReceiptKey',
  'images:isStoredImageKey',
  'images:isValidKey',
  'images:keyFromProductImagePath',
  'images:maxUploadBytes',
  'images:processProductImage',
  'images:paymentReceiptKey',
  'images:productImageKey',
  'payment-receipts:findVisiblePaymentReceiptKey',
  'payment-receipts:receiptsOfPayments',
  'images:productImagePath',
  'images:readUploadedImage',
  'images:s3ConfigFromEnv',
  'inventory-reports:getInventoryRotationReport',
  'inventory-reports:getInventoryValuationReport',
  'inventory-reports:getStockMovementsReport',
  'inventory-reports:getStockStatusReport',
  'invitations:findInvitationLinkView',
  'invitations:findPendingInvitations',
  'pending-sales:countPendingSales',
  'pending-sales:findPendingSale',
  'pending-sales:listPendingSales',
  'prisma-client:createPrismaClient',
  'product-writes:isOrgProductImage',
  'products:findBelowCostProducts',
  'products:findProduct',
  'products:findProducts',
  'products:getProductDetail',
  'products:listProducts',
  'purchases:findPurchase',
  'purchases:listPurchases',
  'purchases:nextPurchaseNumber',
  'report-queries:customerPurchaseMonths',
  'report-queries:dailyExpensesByCategory',
  'report-queries:dailyExpensesByMethod',
  'report-queries:dailyPaymentsByMethod',
  'report-queries:dailySupplierPaymentsByMethod',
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
  'sale-payments:lockSale',
  'sale-payments:overBalanceMessage',
  'sale-queries:balanceOf',
  'sale-queries:findSale',
  'sale-queries:findSaleRecord',
  'sale-queries:isOverdue',
  'sale-queries:listSales',
  'sale-queries:overdueWhere',
  'sale-queries:saleScope',
  'sale-queries:salesAfterCursor',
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
  'sales:priceChangedMessage',
  'shift-cash:expectedCash',
  'shift-cash:lockShift',
  'shift-close:listUnclosedShifts',
  'shift-close:lockOwnShift',
  'shift-history:buildShiftReport',
  'shift-history:getShiftReport',
  'shift-history:listShifts',
  'shift-movements:getCurrentShiftContext',
  'shift-movements:getCurrentShiftSummary',
  'shift-status:getShiftStatus',
  'shifts:findCurrentShift',
  'shifts:getShiftOptions',
  'shifts:isShiftInClosingError',
  'shifts:toMoney',
  'stock-movements:listStockMovements',
  'stock-movements:readStockMovement',
  'stock:lockProducts',
  'stock:movementTimes',
  'stock:stockShortages',
  'stores:findAssignableStore',
  'stores:findStores',
  'stores:getStore',
  'supplier-payment-allocation:overSupplierBalanceMessage',
  'supplier-payment-allocation:previewSupplierPayment',
  'supplier-payments:assertPayableMethod',
  'supplier-payments:lockPayablePurchase',
  'supplier-payments:paymentDay',
  'supplier-payments:toSupplierPaymentView',
  'supplier-discounts:toSupplierDiscountView',
  'supplier-purchases:findSupplierPurchases',
  'supplier-purchases:getSupplierStatistics',
  'supplier-purchases:listSupplierPurchases',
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
  it('cada función del núcleo está clasificada: escritura con su evento, excepción de Better Auth o lectura', async () => {
    const classified = [
      ...Object.keys(WRITES),
      ...Object.keys(BETTER_AUTH),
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
    const written = new Set([
      ...Object.values(WRITES).flat(),
      ...Object.values(BETTER_AUTH).flat(),
    ]);
    const readOnly: readonly string[] = READ_ONLY_EVENTS;
    expect(AUDIT_EVENTS.filter((event) => !written.has(event) && !readOnly.includes(event))).toEqual([]);
  });

  it('cada escritura a la base está en su lugar: una nueva, aun dentro de una función ya clasificada, hace fallar la prueba', () => {
    expect(scannedWriteSites()).toEqual(WRITE_SITES);
  });

  it('toda función que escribe está clasificada, o es un paso de una que lo está', () => {
    const classified = new Set([
      ...Object.keys(WRITES),
      ...Object.keys(BETTER_AUTH),
      ...Object.keys(STEPS),
      ...NOT_BUSINESS_WRITES,
    ]);
    const unclassified = Object.keys(WRITE_SITES).filter(
      (site) => !classified.has(site) && !classified.has(INNER_WRITES[site] ?? ''),
    );
    expect(unclassified).toEqual([]);
    expect(Object.keys(WRITE_SITES).filter((site) => site.startsWith('server:'))).toEqual([]);
  });

  it('no quedan pendientes: fuera de la regla solo está lo que escribe Better Auth, con sus eventos declarados (#601, ADR 0019)', () => {
    expect(Object.values(BETTER_AUTH).flat().filter((event) => !BETTER_AUTH_EVENTS.includes(event))).toEqual([]);
    expect(BETTER_AUTH_EVENTS.filter((event) => !Object.values(BETTER_AUTH).flat().includes(event))).toEqual([]);
    expect(BETTER_AUTH_EVENTS.map(themeOf).filter((theme) => MONEY_THEMES.includes(theme))).toEqual([]);
    const ruled = Object.values(WRITES).flat();
    expect(BETTER_AUTH_EVENTS.filter((event) => ruled.includes(event))).toEqual([]);
  });
});
