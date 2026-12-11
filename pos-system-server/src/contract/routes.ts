import type { ActorResolver } from '@pos/core/actor';
import { keyFromProductImagePath, type ImageStorage } from '@pos/core/images';
import type { InvitationAuth } from '@pos/core/invitations';
import { createAssistantConnectionRoutes } from '../assistant/connections.route.js';
import { createAuditLogRoutes } from '../audit/audit-logs.route.js';
import { createBusinessConfigRoutes } from '../business-config/business-config.route.js';
import { createCatalogWriteRoutes } from '../catalogs/catalog-writes.route.js';
import { createCatalogRoutes } from '../catalogs/catalogs.route.js';
import { createCustomerRoutes } from '../customers/customers.route.js';
import { createDashboardRoutes } from '../dashboard/dashboard.route.js';
import { createHealthRoutes, type ReadinessCheck } from '../health/health.route.js';
import { createImageRoutes } from '../images/images.route.js';
import { createInvitationRoutes } from '../invitations/invitations.route.js';
import { createMeRoute } from '../me/me.route.js';
import { createOrganizationRoute } from '../organizations/organizations.route.js';
import { createProductWriteRoutes } from '../products/product-writes.route.js';
import { createProductRoutes } from '../products/products.route.js';
import { createPurchaseRoutes } from '../purchases/purchases.route.js';
import { createCustomerReportRoutes } from '../reports/customer-reports.route.js';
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

/** Every endpoint of `/api/v1`. A new one is added here. */
export interface V1Dependencies {
  actors: ActorResolver;
  /** Better Auth of the API: it stores the invitations. */
  auth: InvitationAuth;
  checkDatabase: ReadinessCheck;
  /** Public origin of the web, which served the product images before the bucket. */
  webUrl: string;
  /** Public origin of the API, which serves the product images from the bucket. */
  apiUrl: string;
  /** The images' bucket; `null` when this deployment has none (the web keeps serving them). */
  imageStorage: ImageStorage | null;
  /** Largest image upload, in bytes. */
  maxImageUploadBytes: number;
  /** Image uploads per hour and organization. */
  imageUploadsPerHour: number;
}

export const createV1Routes = (deps: V1Dependencies): ApiRoute[] => {
  const apiImageUrl = (key: string) => new URL(`/api/v1/images/${key}`, deps.apiUrl).href;
  /** What a product stores (`/api/images/<key>`) as the URL a client loads. */
  const productImageUrl = (stored: string) => {
    const key = deps.imageStorage ? keyFromProductImagePath(stored) : null;
    return key ? apiImageUrl(key) : new URL(stored, deps.webUrl).href;
  };
  return [
  ...createHealthRoutes(deps.checkDatabase),
  createMeRoute(deps.actors),
  createOrganizationRoute(deps.actors),
  ...createProductRoutes(deps.actors, productImageUrl),
  ...createProductWriteRoutes(deps.actors, { storage: deps.imageStorage, imageUrl: productImageUrl }),
  ...createImageRoutes(deps.actors, {
    storage: deps.imageStorage,
    maxBytes: deps.maxImageUploadBytes,
    imageUrl: apiImageUrl,
    uploadsPerHour: deps.imageUploadsPerHour,
  }),
  ...createCatalogRoutes(deps.actors),
  ...createCatalogWriteRoutes(deps.actors),
  ...createStoreRoutes(deps.actors),
  ...createCashRegisterRoutes(deps.actors),
  ...createSupplierRoutes(deps.actors),
  ...createStockMovementRoutes(deps.actors),
  ...createPurchaseRoutes(deps.actors),
  ...createBusinessConfigRoutes(deps.actors),
  ...createCustomerRoutes(deps.actors),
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
  ...createInvitationRoutes(deps.actors, deps.auth),
  ];
};
