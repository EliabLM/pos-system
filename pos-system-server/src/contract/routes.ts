import type { ActorResolver } from '@pos/core/actor';
import { createImageUploadQuota, keyFromProductImagePath, type ImageStorage } from '@pos/core/images';
import type { InvitationAuth } from '@pos/core/invitations';
import { createAssistantConnectionRoutes } from '../assistant/connections.route.js';
import { createAuditLogRoutes } from '../audit/audit-logs.route.js';
import { createBusinessConfigRoutes } from '../business-config/business-config.route.js';
import { createCatalogWriteRoutes } from '../catalogs/catalog-writes.route.js';
import { createCatalogRoutes } from '../catalogs/catalogs.route.js';
import { createCreditWarningRoutes } from '../customers/credit-warning.route.js';
import { createCustomerRoutes } from '../customers/customers.route.js';
import { createDashboardRoutes } from '../dashboard/dashboard.route.js';
import { createExpenseRoutes } from '../expenses/expenses.route.js';
import { createLoanRoutes } from '../loans/loans.route.js';
import { createHealthRoutes, type ReadinessCheck } from '../health/health.route.js';
import { createImageRoutes } from '../images/images.route.js';
import { createInvitationRoutes } from '../invitations/invitations.route.js';
import { createEmailConfirmationRoutes } from '../me/email-confirmation.route.js';
import { createMeAccessRoute, createMeRoute } from '../me/me.route.js';
import { createNoticePreferencesRoutes } from '../me/notice-preferences.route.js';
import { createEmailEventRoutes } from '../notices/email-events.route.js';
import { createNoticeUnsubscribeRoutes } from '../notices/notice-unsubscribe.route.js';
import type { EmailSender } from '../notices/email-sender.js';
import { createOrganizationRoute } from '../organizations/organizations.route.js';
import { createProductWriteRoutes } from '../products/product-writes.route.js';
import { createProductRoutes } from '../products/products.route.js';
import { createAccountsPayableRoutes } from '../accounts-payable/accounts-payable.route.js';
import { createAccountsReceivableRoutes } from '../accounts-receivable/accounts-receivable.route.js';
import { createPaymentReceiptRoutes } from '../purchases/payment-receipts.route.js';
import { createPurchaseRoutes } from '../purchases/purchases.route.js';
import { createCustomerReportRoutes } from '../reports/customer-reports.route.js';
import { createLoanExcelRoutes, createReceivableExcelRoutes, createReportExcelRoutes } from '../reports/report-excel.route.js';
import { createReportExportRoutes } from '../reports/report-exports.route.js';
import { createSalesReportRoutes } from '../reports/sales-reports.route.js';
import { createFinancialReportRoutes } from '../reports/financial-reports.route.js';
import { createInventoryReportRoutes } from '../reports/inventory-reports.route.js';
import { createPendingSaleRoutes } from '../sales/pending-sales.route.js';
import { createSalePaymentRoutes } from '../sales/sale-payments.route.js';
import { createSaleRoutes } from '../sales/sales.route.js';
import { createShiftMovementRoutes } from '../shifts/movements.route.js';
import { createShiftHistoryRoutes } from '../shifts/shift-history.route.js';
import { createShiftRoutes } from '../shifts/shifts.route.js';
import { createCashRegisterRoutes } from '../stores/cash-registers.route.js';
import { createStockMovementRoutes } from '../stock/stock-movements.route.js';
import { createStoreRoutes } from '../stores/stores.route.js';
import { createSupplierRoutes } from '../suppliers/suppliers.route.js';
import { createUserRoutes } from '../users/users.route.js';
import type { ApiRoute } from './route.js';

export interface V1Dependencies {
  actors: ActorResolver;
  auth: InvitationAuth;
  checkDatabase: ReadinessCheck;
  webUrl: string;
  apiUrl: string;
  imageStorage: ImageStorage | null;
  maxImageUploadBytes: number;
  imageUploadsPerHour: number;
  emailSender: EmailSender | null;
  emailConfirmationsPerHour?: number;
  emailDailyLimit: number;
  emailWebhookSecret: string | null;
}

export const createV1Routes = (deps: V1Dependencies): ApiRoute[] => {
  const apiImageUrl = (key: string) => new URL(`/api/v1/images/${key}`, deps.apiUrl).href;
  const receiptUrl = (id: string) => new URL(`/api/v1/payment-receipts/${id}`, deps.apiUrl).href;
  const quota = createImageUploadQuota(deps.imageUploadsPerHour);
  const productImageUrl = (stored: string) => {
    const key = deps.imageStorage ? keyFromProductImagePath(stored) : null;
    return key ? apiImageUrl(key) : new URL(stored, deps.webUrl).href;
  };
  return [
  ...createHealthRoutes(deps.checkDatabase),
  createMeRoute(deps.actors, { paymentReceipts: deps.imageStorage !== null }),
  createMeAccessRoute(deps.actors),
  ...createEmailConfirmationRoutes(deps.actors, {
    sender: deps.emailSender,
    webUrl: deps.webUrl,
    dailyLimit: deps.emailDailyLimit,
    ...(deps.emailConfirmationsPerHour ? { resendsPerHour: deps.emailConfirmationsPerHour } : {}),
  }),
  ...createNoticePreferencesRoutes(deps.actors, { available: deps.emailSender !== null }),
  ...createNoticeUnsubscribeRoutes(),
  ...createEmailEventRoutes({ secret: deps.emailWebhookSecret }),
  createOrganizationRoute(deps.actors),
  ...createProductRoutes(deps.actors, productImageUrl),
  ...createProductWriteRoutes(deps.actors, { storage: deps.imageStorage, imageUrl: productImageUrl }),
  ...createImageRoutes(deps.actors, {
    storage: deps.imageStorage,
    maxBytes: deps.maxImageUploadBytes,
    imageUrl: apiImageUrl,
    quota,
  }),
  ...createCatalogRoutes(deps.actors),
  ...createCatalogWriteRoutes(deps.actors),
  ...createStoreRoutes(deps.actors),
  ...createCashRegisterRoutes(deps.actors),
  ...createSupplierRoutes(deps.actors),
  ...createStockMovementRoutes(deps.actors, productImageUrl),
  ...createPurchaseRoutes(deps.actors, receiptUrl),
  ...createPaymentReceiptRoutes(deps.actors, {
    storage: deps.imageStorage,
    maxBytes: deps.maxImageUploadBytes,
    quota,
    receiptUrl,
  }),
  ...createAccountsPayableRoutes(deps.actors),
  ...createAccountsReceivableRoutes(deps.actors),
  ...createExpenseRoutes(deps.actors),
  ...createLoanExcelRoutes(deps.actors),
  ...createReceivableExcelRoutes(deps.actors),
  ...createLoanRoutes(deps.actors, { storage: deps.imageStorage, receiptUrl }),
  ...createBusinessConfigRoutes(deps.actors),
  ...createCustomerRoutes(deps.actors),
  ...createCreditWarningRoutes(deps.actors),
  ...createShiftRoutes(deps.actors),
  ...createShiftMovementRoutes(deps.actors),
  ...createShiftHistoryRoutes(deps.actors),
  ...createSaleRoutes(deps.actors),
  ...createSalePaymentRoutes(deps.actors),
  ...createPendingSaleRoutes(deps.actors),
  ...createAssistantConnectionRoutes(deps.actors),
  ...createUserRoutes(deps.actors),
  ...createAuditLogRoutes(deps.actors),
  ...createSalesReportRoutes(deps.actors),
  ...createDashboardRoutes(deps.actors, productImageUrl),
  ...createFinancialReportRoutes(deps.actors),
  ...createInventoryReportRoutes(deps.actors),
  ...createCustomerReportRoutes(deps.actors),
  ...createReportExportRoutes(deps.actors),
  ...createInvitationRoutes(deps.actors, deps.auth, deps.webUrl),
  ...createReportExcelRoutes(deps.actors),
  ];
};
