import type { ActorResolver } from '@pos/core/actor';
import { createHealthRoutes, type ReadinessCheck } from '../health/health.route.js';
import { createMeRoute } from '../me/me.route.js';
import type { ApiRoute } from './route.js';

/** Every endpoint of `/api/v1`. A new one is added here. */
export const createV1Routes = (deps: { actors: ActorResolver; checkDatabase: ReadinessCheck }): ApiRoute[] => [
  ...createHealthRoutes(deps.checkDatabase),
  createMeRoute(deps.actors),
];
