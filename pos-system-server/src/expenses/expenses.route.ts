import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { prisma } from '@pos/core/db';
import { listExpenseCategories, listExpenses, recordExpense, type ExpenseView } from '@pos/core/expenses';
import { runIdempotent } from '@pos/core/idempotency';
import { defineRoute } from '../contract/route.js';
import { component, pageInfoSchema, pageOf, pageQuerySchema } from '../contract/schemas.js';
import { idempotencyKeyOf } from '../shared/infra/http/idempotency.js';
import { validate } from '../shared/infra/http/validate.js';
import { money, optionalText } from '../sales/sales.route.js';

const businessDay = z.iso.date('Usa el formato AAAA-MM-DD');

const expenseCategory = component(
  'ExpenseCategory',
  z.object({ id: z.string(), name: z.string(), isActive: z.boolean() }),
  'Categoría de gasto de la organización',
);

const expenseSchema = component(
  'Expense',
  z.object({
    id: z.string(),
    expenseDate: z.iso.date().describe('Día del gasto en Colombia (AAAA-MM-DD)'),
    amount: z.number().describe('Monto en COP'),
    category: z.object({ id: z.string(), name: z.string() }),
    paymentMethod: z.object({
      id: z.string(),
      name: z.string(),
      type: z.enum(['CASH', 'CARD', 'TRANSFER', 'CREDIT', 'CHECK', 'OTHER']),
    }),
    store: z
      .object({ id: z.string(), name: z.string() })
      .nullable()
      .describe('Tienda que carga con el gasto; `null` si es de todo el negocio'),
    notes: z.string().nullable(),
    createdBy: z.object({ id: z.string(), name: z.string() }).describe('Quién lo registró'),
    createdAt: z.iso.datetime(),
  }),
  'Gasto del negocio: plata que se paga por operar y que no pasa por la caja',
);

const expensePage = component(
  'ExpensePage',
  z.object({
    data: z.array(expenseSchema),
    pageInfo: pageInfoSchema,
    summary: z
      .object({
        count: z.int().describe('Cuántos gastos cumplen los filtros, en todas las páginas'),
        total: z.number().describe('Suma de sus montos en COP'),
      })
      .describe('Totales de lo filtrado, no solo de esta página'),
  }),
  'Una página de gastos con el total de lo filtrado',
);

const recordRequest = component(
  'RecordExpenseRequest',
  z.strictObject({
    expenseDate: businessDay
      .optional()
      .describe('Día del gasto (AAAA-MM-DD, hora de Colombia); sin él, hoy. No puede ser futuro'),
    categoryId: z.uuid().describe('Categoría de gasto activa de la organización'),
    amount: money
      .positive('El monto debe ser mayor a 0')
      .multipleOf(0.01, 'El monto admite como mucho dos decimales')
      .describe('Monto en COP'),
    paymentMethodId: z.uuid().describe('Medio de pago activo de la organización; nunca uno de tipo `CREDIT`'),
    storeId: z.uuid().nullish().describe('Tienda de la organización que carga con el gasto; sin ella, todo el negocio'),
    notes: optionalText(500),
  }),
  'Gasto nuevo. No pide caja ni turno',
);

const listFilters = z.object({
  from: businessDay.optional().describe('Desde este día del gasto, incluido (AAAA-MM-DD, hora de Colombia)'),
  to: businessDay.optional().describe('Hasta este día del gasto, incluido (AAAA-MM-DD, hora de Colombia)'),
  categoryId: z.uuid().optional().describe('Solo los de esta categoría de gasto'),
  storeId: z.uuid().optional().describe('Solo los de esta tienda'),
});

const listQuery = pageQuerySchema.extend(listFilters.shape);

const categoryFilters = z.object({
  status: z.enum(['active', 'inactive', 'all']).default('active').describe('Cuáles traer según su estado'),
});

const categoryQuery = pageQuerySchema.extend(categoryFilters.shape);

const toExpense = (expense: ExpenseView): z.output<typeof expenseSchema> => ({
  ...expense,
  createdAt: expense.createdAt.toISOString(),
});

const TAG = 'Gastos';
const OWNER = { roles: ['OWNER'] } as const;

export const createExpenseRoutes = (actors: ActorResolver) => [
  defineRoute({
    method: 'get',
    path: '/expenses',
    operationId: 'listExpenses',
    tag: TAG,
    summary:
      'Gastos del más reciente al más antiguo por día del gasto, con filtros por fechas, categoría y tienda, y el total de lo filtrado. Solo el propietario',
    access: 'session',
    paginated: true,
    query: listFilters,
    responses: { 200: { description: 'Una página de gastos', schema: expensePage } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { cursor, limit, ...filters } = validate(listQuery, req.query);
    const page = await listExpenses(prisma, actor, filters, { cursor, limit });
    return {
      status: 200,
      body: { data: page.data.map(toExpense), pageInfo: { nextCursor: page.nextCursor }, summary: page.summary },
    };
  }),
  defineRoute({
    method: 'post',
    path: '/expenses',
    operationId: 'recordExpense',
    tag: TAG,
    summary:
      'Registrar un gasto. No pasa por la caja ni pide turno abierto; queda en la Auditoría. 422 con monto de cero o menos, fecha futura, medio de pago inactivo o de tipo crédito, categoría inactiva o tienda que no es de la organización. Solo el propietario',
    access: 'session',
    body: recordRequest,
    idempotent: true,
    responses: { 201: { description: 'El gasto registrado', schema: expenseSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const key = idempotencyKeyOf(req);
    const input = validate(recordRequest, req.body);
    return runIdempotent(prisma, actor, { key, operation: 'recordExpense', payload: input }, async (tx) => ({
      status: 201 as const,
      body: toExpense(await recordExpense(tx, actor, input)),
    }));
  }),
  defineRoute({
    method: 'get',
    path: '/expense-categories',
    operationId: 'listExpenseCategories',
    tag: TAG,
    summary: 'Categorías de gasto de la organización por nombre. Solo el propietario',
    access: 'session',
    paginated: true,
    query: categoryFilters,
    responses: {
      200: { description: 'Una página de categorías de gasto', schema: pageOf('ExpenseCategoryPage', expenseCategory) },
    },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { cursor, limit, status } = validate(categoryQuery, req.query);
    const page = await listExpenseCategories(prisma, actor, { status }, { cursor, limit });
    return { status: 200, body: { data: page.data, pageInfo: { nextCursor: page.nextCursor } } };
  }),
];
