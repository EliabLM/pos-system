import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { getCreditWarning } from '@pos/core/customer-credit-warning';
import { prisma } from '@pos/core/db';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { validate } from '../shared/infra/http/validate.js';

const params = z.object({ id: z.uuid().describe('Identificador del cliente') });

const creditWarning = component(
  'CreditWarning',
  z.object({
    overdue: z.number().describe('Lo que tiene vencido, ventas y saldos iniciales, sin lo perdido'),
    lost: z.number().describe('Lo que sigue perdido: lo dado por perdido menos lo recuperado'),
    store: z
      .object({ id: z.string(), name: z.string() })
      .nullable()
      .describe('La tienda a la que se limitan las cifras (la del administrador); null si son de todas'),
  }),
);

export const createCreditWarningRoutes = (actors: ActorResolver) => [
  defineRoute({
    method: 'get',
    path: '/customers/:id/credit-warning',
    operationId: 'getCustomerCreditWarning',
    tag: 'Clientes',
    summary:
      'El aviso al vender a crédito: lo que el cliente tiene vencido y lo que sigue perdido, con los saldos iniciales y de la misma cuenta de Cuentas por cobrar. Cualquier miembro; el administrador solo ve lo de su tienda. No bloquea nada. 404 si el cliente no es del negocio',
    access: 'session',
    params,
    responses: { 200: { description: 'Lo vencido y lo perdido', schema: creditWarning } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { id } = validate(params, req.params);
    return { status: 200, body: await getCreditWarning(prisma, actor, id) };
  }),
];
