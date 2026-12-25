import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import { ActorError } from '@pos/core/actor-error';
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
    features: z
      .object({
        paymentReceipts: z
          .boolean()
          .describe('Si puede adjuntar soportes a los pagos a proveedor: solo el propietario, y solo con el almacenamiento de imágenes configurado'),
      })
      .describe('Lo que la web y la app muestran según el servidor'),
  }),
);

export interface MeFeatures {
  paymentReceipts: boolean;
}

export const createMeRoute = (actors: ActorResolver, features: MeFeatures) =>
  defineRoute({
    method: 'get',
    path: '/me',
    operationId: 'getMe',
    tag: 'Cuenta',
    summary: 'Quién soy, en qué organización y con qué rol',
    access: 'session',
    responses: { 200: { description: 'La persona de la sesión', schema: me } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    return {
      status: 200,
      body: {
        ...(await getActorProfile(actor)),
        features: { paymentReceipts: features.paymentReceipts && actor.role === 'OWNER' },
      },
    };
  });

const access = component(
  'MeAccess',
  z.discriminatedUnion('state', [
    z.object({ state: z.literal('member'), role: z.enum(['OWNER', 'ADMIN']) }),
    z.object({ state: z.literal('onboarding') }),
    z.object({
      state: z.literal('blocked'),
      reason: z.enum(['organizacion-desactivada', 'membresia-suspendida']),
    }),
  ]),
);

export const createMeAccessRoute = (actors: ActorResolver) =>
  defineRoute({
    method: 'get',
    path: '/me/access',
    operationId: 'getMeAccess',
    tag: 'Cuenta',
    summary: 'Dónde debe entrar quien tiene sesión: al sistema, al alta del negocio o bloqueado',
    access: 'session',
    responses: { 200: { description: 'El acceso de la persona de la sesión', schema: access } },
  }).handle(async (req) => {
    const headers = fromNodeHeaders(req.headers);
    try {
      const actor = await actors.requireActor(headers);
      return { status: 200, body: { state: 'member' as const, role: actor.role } };
    } catch (error) {
      if (!(error instanceof ActorError) || error.code !== 'FORBIDDEN') throw error;
    }
    try {
      await actors.requireOnboardingUser(headers);
      return { status: 200, body: { state: 'onboarding' as const } };
    } catch (error) {
      if (!(error instanceof ActorError) || error.code !== 'FORBIDDEN') throw error;
    }
    return { status: 200, body: { state: 'blocked' as const, reason: await actors.blockedMembershipReason(headers) } };
  });
