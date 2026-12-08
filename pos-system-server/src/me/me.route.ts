import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { getActorProfile } from '@pos/core/actor-profile';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';

const named = z.object({ id: z.string(), name: z.string() });

const me = component(
  'Me',
  z.object({
    user: z.object({ id: z.string(), name: z.string(), email: z.string() }),
    organization: named,
    role: z.enum(['OWNER', 'ADMIN']).describe('OWNER: propietario. ADMIN: administrador de una tienda'),
    store: named.nullable().describe('Tienda asignada; `null` si no tiene'),
  }),
);

export const createMeRoute = (actors: ActorResolver) =>
  defineRoute({
    method: 'get',
    path: '/me',
    operationId: 'getMe',
    tag: 'Cuenta',
    summary: 'Quién soy, en qué organización y con qué rol',
    access: 'session',
    responses: { 200: { description: 'La persona de la sesión', schema: me } },
  }).handle(async (req) => {
    // First await of the handler: the tenant the actor opens reaches the query below (#26).
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    return { status: 200, body: await getActorProfile(actor) };
  });
