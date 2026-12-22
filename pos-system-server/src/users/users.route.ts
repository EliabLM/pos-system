import { fromNodeHeaders } from 'better-auth/node';
import type { Request } from 'express';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { prisma } from '@pos/core/db';
import {
  changeMemberPassword,
  getMember,
  listMembers,
  memberStatusOf,
  removeMember,
  restoreMember,
  updateMember,
  type UserWithTenancy,
} from '@pos/core/users';
import { PASSWORD_MAX_LENGTH, validatePassword } from '@pos/core/validation';
import { defineRoute } from '../contract/route.js';
import { component, pageOf, pageQuerySchema } from '../contract/schemas.js';
import { hasChanges, NO_CHANGES_MESSAGE } from '../shared/infra/http/fields.js';
import { validate } from '../shared/infra/http/validate.js';

const role = z.enum(['OWNER', 'ADMIN']).describe('`OWNER` propietario, `ADMIN` administrador de una tienda');

const member = component(
  'Member',
  z.object({
    id: z.string(),
    name: z.string(),
    email: z.string(),
    role,
    status: z
      .enum(['ACTIVE', 'INACTIVE', 'DELETED'])
      .describe('`ACTIVE` con acceso, `INACTIVE` desactivada, `DELETED` dada de baja'),
    emailVerified: z.boolean().describe('Si la persona confirmó su correo'),
    store: z
      .object({ id: z.string(), name: z.string() })
      .nullable()
      .describe('Tienda asignada; `null` para el propietario o sin tienda'),
    lastLoginAt: z.string().nullable().describe('Último ingreso (ISO 8601); `null` si nunca entró'),
    createdAt: z.string().describe('Alta de la cuenta (ISO 8601)'),
    updatedAt: z.string().describe('Último cambio de la cuenta (ISO 8601)'),
    passwordChangedAt: z.string().nullable().describe('Último cambio de contraseña (ISO 8601); `null` si nunca cambió'),
  }),
  'Persona de la organización: su cuenta y su membresía. Nunca trae la contraseña',
);

const updateRequest = component(
  'UpdateMemberRequest',
  z
    .strictObject({
      name: z.string().trim().min(1, 'El nombre es requerido').max(150, 'No puede superar 150 caracteres'),
      email: z.string().trim().toLowerCase().pipe(z.email('Email inválido').max(254)),
      isActive: z.boolean().describe('`false` la desactiva, `true` la reactiva'),
      role,
      storeId: z
        .uuid()
        .nullable()
        .describe('Tienda de la persona. `null` solo para un propietario: un administrador no puede quedar sin tienda (422)'),
    })
    .partial()
    .refine(hasChanges, NO_CHANGES_MESSAGE),
  'Lo que cambia de una persona; lo que no se envía se queda como está. Nombre, correo y estado no cambian si también está en otra organización (409)',
);

const passwordRequest = component(
  'ChangeMemberPasswordRequest',
  z.strictObject({
    password: z
      .string()
      .meta({ maxLength: PASSWORD_MAX_LENGTH })
      .superRefine((value, ctx) => {
        const result = validatePassword(value);
        if (!result.valid) ctx.addIssue({ code: 'custom', message: result.errors[0] ?? 'Contraseña inválida' });
      })
      .describe('La nueva contraseña, con la política del registro'),
  }),
);

const memberParams = z.object({ id: z.uuid().describe('Identificador de la persona') });

const memberQuery = z.object({
  search: z.string().trim().max(100).optional().describe('Busca en nombre y correo, sin distinguir mayúsculas'),
  role: role.optional(),
  storeId: z.uuid().optional().describe('Solo los asignados a esta tienda'),
  status: z
    .enum(['active', 'inactive', 'deleted'])
    .optional()
    .describe('Sin él, las activas y las desactivadas; `deleted`, las dadas de baja'),
});

const toMember = (user: UserWithTenancy): z.output<typeof member> => {
  if (!user.role) throw new Error(`User ${user.id} without a membership in the organization`);
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    status: memberStatusOf(user),
    emailVerified: user.emailVerified,
    store: user.store ? { id: user.store.id, name: user.store.name } : null,
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
    passwordChangedAt: user.passwordChangedAt?.toISOString() ?? null,
  };
};

const TAG = 'Usuarios';
const OWNER = { roles: ['OWNER'] } as const;

export const createUserRoutes = (actors: ActorResolver) => {
  const requireOwner = (req: Request) => actors.requireActor(fromNodeHeaders(req.headers), OWNER);
  return [
    defineRoute({
      method: 'get',
      path: '/users',
      operationId: 'listMembers',
      tag: TAG,
      summary: 'Personas de la organización, por nombre, con su rol, tienda y estado. Solo el propietario',
      access: 'session',
      paginated: true,
      query: memberQuery,
      responses: { 200: { description: 'Una página de personas', schema: pageOf('MemberPage', member) } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      const { cursor, limit, ...filters } = validate(pageQuerySchema.extend(memberQuery.shape), req.query);
      const page = await listMembers(prisma, actor, filters, { cursor, limit });
      return { status: 200, body: { data: page.data.map(toMember), pageInfo: { nextCursor: page.nextCursor } } };
    }),
    defineRoute({
      method: 'get',
      path: '/users/:id',
      operationId: 'getMember',
      tag: TAG,
      summary: 'Una persona de la organización. Solo el propietario',
      access: 'session',
      params: memberParams,
      responses: { 200: { description: 'La persona', schema: member } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      const { id } = validate(memberParams, req.params);
      return { status: 200, body: toMember(await getMember(prisma, actor, id)) };
    }),
    defineRoute({
      method: 'patch',
      path: '/users/:id',
      operationId: 'updateMember',
      tag: TAG,
      summary: 'Editar los datos de una persona, su rol o la tienda del administrador. Solo el propietario',
      access: 'session',
      params: memberParams,
      body: updateRequest,
      problems: [409],
      responses: { 200: { description: 'La persona como quedó', schema: member } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      const { id } = validate(memberParams, req.params);
      const changes = validate(updateRequest, req.body);
      return { status: 200, body: toMember(await updateMember(prisma, actor, id, changes)) };
    }),
    defineRoute({
      method: 'post',
      path: '/users/:id/password',
      operationId: 'changeMemberPassword',
      tag: TAG,
      summary: 'Cambiar la contraseña de una persona; cierra todas sus sesiones y desconecta sus asistentes. Solo el propietario',
      access: 'session',
      params: memberParams,
      body: passwordRequest,
      problems: [409],
      responses: { 204: { description: 'Contraseña cambiada, sesiones cerradas y asistentes desconectados', empty: true } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      const { id } = validate(memberParams, req.params);
      const { password } = validate(passwordRequest, req.body);
      await changeMemberPassword(prisma, actor, id, password);
      return { status: 204, body: undefined };
    }),
    defineRoute({
      method: 'delete',
      path: '/users/:id',
      operationId: 'removeMember',
      tag: TAG,
      summary:
        'Dar de baja a una persona: desactiva su vendedor, cierra sus sesiones y desconecta sus asistentes. 409 si tiene ventas, movimientos o un turno sin cerrar, o está en otra organización. Solo el propietario',
      access: 'session',
      params: memberParams,
      problems: [409],
      responses: { 200: { description: 'La persona dada de baja', schema: member } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      const { id } = validate(memberParams, req.params);
      return { status: 200, body: toMember(await removeMember(prisma, actor, id)) };
    }),
    defineRoute({
      method: 'post',
      path: '/users/:id/restore',
      operationId: 'restoreMember',
      tag: TAG,
      summary: 'Restaurar a una persona dada de baja y reactivar su vendedor. Sus asistentes se conectan de nuevo. Solo el propietario',
      access: 'session',
      params: memberParams,
      problems: [409],
      responses: { 200: { description: 'La persona restaurada', schema: member } },
    }).handle(async (req) => {
      const actor = await requireOwner(req);
      const { id } = validate(memberParams, req.params);
      return { status: 200, body: toMember(await restoreMember(prisma, actor, id)) };
    }),
  ];
};
