import { fromNodeHeaders } from 'better-auth/node';
import { ipKeyGenerator } from 'express-rate-limit';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { BUSINESS_TYPES } from '@pos/core/business-config';
import { normalizeNit } from '@pos/core/nit';
import { createOrganization } from '@pos/core/organizations';
import { createWindowLimiter } from '@pos/core/rate-limit';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { TooManyRequestsError } from '../shared/domain/errors.js';
import { validate } from '../shared/infra/http/validate.js';

/** Creations a person, and a client IP, may try per hour (#405). */
const CREATIONS_PER_HOUR = 10;
const TOO_MANY_MESSAGE = 'Hiciste demasiados intentos de registrar un negocio. Intenta de nuevo más tarde';

/**
 * Its own limit, far below the API's: creations go one at a time, each one
 * waiting holds a connection of the pool, and the 409 tells which NIT already
 * has a business. `ip` is `req.ip`: the address Traefik saw (`trust proxy`),
 * never one the client wrote in a header.
 */
function createCreationLimit() {
  const perUser = createWindowLimiter(CREATIONS_PER_HOUR, 60 * 60 * 1000);
  const perIp = createWindowLimiter(CREATIONS_PER_HOUR, 60 * 60 * 1000);
  return (userId: string, ip: string) => {
    // A person over their own limit does not use up that of the others behind the same IP.
    const over = perUser.hit(userId) ?? perIp.hit(ipKeyGenerator(ip));
    if (over) throw new TooManyRequestsError(TOO_MANY_MESSAGE, over.retryAfterSeconds);
  };
}

const optionalText = (max: number) => z.string().trim().max(max).nullish();
const businessTypeField = z.enum(BUSINESS_TYPES).describe('Giro del negocio: `liquor_store` licorera, `shoe_store` zapatería');

const createRequest = component(
  'CreateOrganizationRequest',
  z.strictObject({
    name: z.string().trim().min(1, 'El nombre es requerido').max(150),
    nit: z
      .string()
      .max(30)
      .refine((value) => normalizeNit(value) !== null, 'El NIT es requerido')
      .describe('Se guarda sin puntos ni espacios: `900.123.456-7` queda `900123456-7`'),
    businessType: businessTypeField.describe(
      'Giro del negocio: `liquor_store` licorera, `shoe_store` zapatería. Decide los catálogos iniciales y no cambia después',
    ),
    email: z.string().trim().email('Email inválido').max(254).optional().describe('El de la cuenta si no se envía'),
    phone: optionalText(30),
    address: optionalText(255),
    city: optionalText(100),
    department: optionalText(100),
    taxId: optionalText(30),
  }),
);

const organization = component(
  'CreatedOrganization',
  z.object({
    id: z.string(),
    name: z.string(),
    email: z.string(),
    nit: z.string().nullable(),
    businessType: businessTypeField,
    phone: z.string().nullable(),
    address: z.string().nullable(),
    city: z.string().nullable(),
    department: z.string().nullable(),
    taxId: z.string().nullable(),
  }),
);

/**
 * Onboarding (#357): the only endpoint for someone without an organization. It
 * asks for a session of this API (an assistant's token is not one) of a person
 * with no membership at all, and it reads nothing of any organization.
 */
export const createOrganizationRoute = (actors: ActorResolver) => {
  const countCreation = createCreationLimit();
  return defineRoute({
    method: 'post',
    path: '/organizations',
    operationId: 'createOrganization',
    tag: 'Cuenta',
    summary:
      `Crear mi organización, con sus catálogos según el giro, y quedar como propietario. Solo quien tiene sesión y no pertenece a ninguna (403). ${CREATIONS_PER_HOUR} intentos por hora, por persona y por IP; después 429`,
    access: 'session',
    body: createRequest,
    problems: [409, 503],
    responses: { 201: { description: 'La organización creada', schema: organization } },
  }).handle(async (req) => {
    const { userId } = await actors.requireOnboardingUser(fromNodeHeaders(req.headers));
    const input = validate(createRequest, req.body);
    countCreation(userId, req.ip ?? '');
    const created = await createOrganization(userId, input);
    const { id, name, email, nit, phone, address, city, department, taxId } = created;
    return {
      status: 201,
      body: { id, name, email, nit, businessType: input.businessType, phone, address, city, department, taxId },
    };
  });
};
