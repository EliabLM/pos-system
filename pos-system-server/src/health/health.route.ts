import { z } from 'zod';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';

/** `SELECT 1` against Postgres: resolves when the database answers. */
export type ReadinessCheck = () => Promise<void>;

const health = component('Health', z.object({ status: z.literal('ok') }));
const ready = component('Ready', z.object({ status: z.literal('ready') }));
const unavailable = component('Unavailable', z.object({ status: z.literal('unavailable') }));

export function createHealthRoutes(checkDatabase: ReadinessCheck) {
  return [
    // Liveness: the process answers. No database, no dependencies.
    defineRoute({
      method: 'get',
      path: '/health',
      operationId: 'getHealth',
      tag: 'Estado',
      summary: 'La API está viva',
      access: 'public',
      unlimited: true,
      responses: { 200: { description: 'El proceso responde', schema: health } },
    }).handle(async () => ({ status: 200, body: { status: 'ok' } })),
    // Readiness: 200 only when the database answers. 503 otherwise (no driver
    // details in the body: they carry host/port/credential hints).
    defineRoute({
      method: 'get',
      path: '/ready',
      operationId: 'getReady',
      tag: 'Estado',
      summary: 'La API puede atender peticiones',
      access: 'public',
      unlimited: true,
      responses: {
        200: { description: 'La base de datos responde', schema: ready },
        503: { description: 'La base de datos no responde', schema: unavailable },
      },
    }).handle(async () => {
      try {
        await checkDatabase();
        return { status: 200, body: { status: 'ready' } };
      } catch {
        return { status: 503, body: { status: 'unavailable' } };
      }
    }),
  ];
}
