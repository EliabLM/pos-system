import type { ActorResolver } from '@pos/core/actor';
import { createAssistantConnectionRoutes } from '../assistant/connections.route.js';
import { createCatalogRoutes } from '../catalogs/catalogs.route.js';
import { createCustomerRoutes } from '../customers/customers.route.js';
import { createHealthRoutes, type ReadinessCheck } from '../health/health.route.js';
import { createMeRoute } from '../me/me.route.js';
import { createProductRoutes } from '../products/products.route.js';
import { createPendingSaleRoutes } from '../sales/pending-sales.route.js';
import { createSalePaymentRoutes } from '../sales/sale-payments.route.js';
import { createSaleRoutes } from '../sales/sales.route.js';
import { createShiftMovementRoutes } from '../shifts/movements.route.js';
import { createShiftHistoryRoutes } from '../shifts/shift-history.route.js';
import { createShiftRoutes } from '../shifts/shifts.route.js';
import type { ApiRoute } from './route.js';

/** Every endpoint of `/api/v1`. A new one is added here. */
export interface V1Dependencies {
  actors: ActorResolver;
  checkDatabase: ReadinessCheck;
  /** Public origin of the web, which serves the product images. */
  webUrl: string;
}

export const createV1Routes = (deps: V1Dependencies): ApiRoute[] => [
  ...createHealthRoutes(deps.checkDatabase),
  createMeRoute(deps.actors),
  ...createProductRoutes(deps.actors, deps.webUrl),
  ...createCatalogRoutes(deps.actors),
  ...createCustomerRoutes(deps.actors),
  ...createShiftRoutes(deps.actors),
  ...createShiftMovementRoutes(deps.actors),
  ...createShiftHistoryRoutes(deps.actors),
  ...createSaleRoutes(deps.actors),
  ...createSalePaymentRoutes(deps.actors),
  ...createPendingSaleRoutes(deps.actors),
  ...createAssistantConnectionRoutes(deps.actors),
];
