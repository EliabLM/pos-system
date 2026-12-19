import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { prisma } from '@pos/core/db';
import {
  createExpenseCategory,
  deleteExpenseCategory,
  MAX_CATEGORY_NAME,
  updateExpenseCategory,
} from '@pos/core/expense-categories';
import {
  deleteExpense,
  listExpenseCategories,
  listExpenses,
  NO_STORE,
  recordExpense,
  updateExpense,
  type ExpenseView,
} from '@pos/core/expenses';
import { runIdempotent } from '@pos/core/idempotency';
import { defineRoute } from '../contract/route.js';
import { component, pageInfoSchema, pageOf, pageQuerySchema } from '../contract/schemas.js';
import { idempotencyKeyOf } from '../shared/infra/http/idempotency.js';
import { hasChanges, NO_CHANGES_MESSAGE } from '../shared/infra/http/fields.js';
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

const updateRequest = component(
  'UpdateExpenseRequest',
  z
    .strictObject({
      expenseDate: businessDay.describe('Día del gasto (AAAA-MM-DD, hora de Colombia); no puede ser futuro'),
      categoryId: z.uuid().describe('Categoría de gasto activa; un gasto conserva la suya aunque se desactive'),
      amount: money
        .positive('El monto debe ser mayor a 0')
        .multipleOf(0.01, 'El monto admite como mucho dos decimales')
        .describe('Monto en COP'),
      paymentMethodId: z.uuid().describe('Medio de pago activo; nunca uno de tipo `CREDIT`'),
      storeId: z.uuid().nullable().describe('Tienda de la organización; `null` lo pasa a todo el negocio'),
      notes: optionalText(500),
    })
    .partial()
    .refine(hasChanges, NO_CHANGES_MESSAGE),
  'Lo que cambia de un gasto; lo que no se envía se queda como está',
);

const expenseParams = z.object({ id: z.uuid().describe('Identificador del gasto') });

const expenseRemoved = component('ExpenseRemoved', z.object({ id: z.string() }), 'Gasto borrado');

const listFilters = z.object({
  from: businessDay.optional().describe('Desde este día del gasto, incluido (AAAA-MM-DD, hora de Colombia)'),
  to: businessDay.optional().describe('Hasta este día del gasto, incluido (AAAA-MM-DD, hora de Colombia)'),
  categoryId: z.uuid().optional().describe('Solo los de esta categoría de gasto'),
  storeId: z
    .union([z.uuid(), z.literal(NO_STORE)])
    .optional()
    .describe('Solo los de esta tienda; `none` trae solo los de todo el negocio, los que no tienen tienda'),
});

const listQuery = pageQuerySchema.extend(listFilters.shape);

const categoryFilters = z.object({
  status: z.enum(['active', 'inactive', 'all']).default('active').describe('Cuáles traer según su estado'),
});

const categoryQuery = pageQuerySchema.extend(categoryFilters.shape);

const categoryName = z.string().trim().min(1, 'El nombre de la categoría es requerido').max(MAX_CATEGORY_NAME);

const categoryRequest = component(
  'ExpenseCategoryRequest',
  z.strictObject({ name: categoryName.describe('Nombre único en la organización, sin distinguir mayúsculas') }),
  'Categoría de gasto nueva; nace activa',
);

const categoryChange = component(
  'UpdateExpenseCategoryRequest',
  z
    .strictObject({
      name: categoryName.optional().describe('Nombre nuevo; también sale en los gastos viejos'),
      isActive: z
        .boolean()
        .optional()
        .describe('`false` la saca de las que se escogen al registrar (sus gastos siguen) y `true` la reactiva'),
    })
    .refine(hasChanges, NO_CHANGES_MESSAGE),
  'Lo que cambia de una categoría de gasto; lo que no se envía se queda como está',
);

const categoryParams = z.object({ id: z.uuid().describe('Identificador de la categoría de gasto') });

const categoryRemoved = component('ExpenseCategoryRemoved', z.object({ id: z.string() }), 'Categoría de gasto borrada');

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
      'Gastos del más reciente al más antiguo por día del gasto, con filtros por fechas, categoría y tienda (none para los de todo el negocio), y el total de lo filtrado. 422 si la fecha inicial es posterior a la final. Solo el propietario',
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
    method: 'patch',
    path: '/expenses/:id',
    operationId: 'updateExpense',
    tag: TAG,
    summary:
      'Corregir un gasto: monto, fecha, categoría, medio de pago, tienda o nota. Las mismas reglas de registrar, pero conserva su categoría, medio o tienda si no los cambias aunque ya estén inactivos. Queda en la Auditoría con lo que cambió. Sin Idempotency-Key: repetirlo deja lo mismo. 404 si fue borrado o es de otra organización. Solo el propietario',
    access: 'session',
    params: expenseParams,
    body: updateRequest,
    responses: { 200: { description: 'El gasto como quedó', schema: expenseSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(expenseParams, req.params);
    const changes = validate(updateRequest, req.body);
    return {
      status: 200,
      body: toExpense(await prisma.$transaction((tx) => updateExpense(tx, actor, id, changes))),
    };
  }),
  defineRoute({
    method: 'delete',
    path: '/expenses/:id',
    operationId: 'deleteExpense',
    tag: TAG,
    summary:
      'Borrar un gasto: deja de verse y de contar en la lista y en los reportes, pero el registro queda en la base. Queda en la Auditoría. Sin Idempotency-Key: repetirlo responde 404 sin tocar nada. Solo el propietario',
    access: 'session',
    params: expenseParams,
    responses: { 200: { description: 'El gasto borrado', schema: expenseRemoved } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(expenseParams, req.params);
    await prisma.$transaction((tx) => deleteExpense(tx, actor, id));
    return { status: 200, body: { id } };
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
  defineRoute({
    method: 'post',
    path: '/expense-categories',
    operationId: 'createExpenseCategory',
    problems: [409],
    tag: TAG,
    summary:
      'Agregar una categoría de gasto. Sin Idempotency-Key: repetirla responde 409 por el nombre. Queda en la Auditoría. 409 si ya existe una con ese nombre, sin distinguir mayúsculas. Solo el propietario',
    access: 'session',
    body: categoryRequest,
    responses: { 201: { description: 'La categoría creada', schema: expenseCategory } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const input = validate(categoryRequest, req.body);
    return { status: 201, body: await prisma.$transaction((tx) => createExpenseCategory(tx, actor, input)) };
  }),
  defineRoute({
    method: 'patch',
    path: '/expense-categories/:id',
    operationId: 'updateExpenseCategory',
    problems: [409],
    tag: TAG,
    summary:
      'Renombrar, desactivar o activar una categoría de gasto. Renombrar se refleja en los gastos viejos; desactivar la saca de las que se escogen al registrar, pero sus gastos siguen en la lista y en los reportes. Sin Idempotency-Key: repetirlo deja lo mismo. Queda en la Auditoría con lo que cambió. 409 si el nombre ya es de otra. Solo el propietario',
    access: 'session',
    params: categoryParams,
    body: categoryChange,
    responses: { 200: { description: 'La categoría como quedó', schema: expenseCategory } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(categoryParams, req.params);
    const changes = validate(categoryChange, req.body);
    return { status: 200, body: await prisma.$transaction((tx) => updateExpenseCategory(tx, actor, id, changes)) };
  }),
  defineRoute({
    method: 'delete',
    path: '/expense-categories/:id',
    operationId: 'deleteExpenseCategory',
    problems: [409],
    tag: TAG,
    summary:
      'Borrar una categoría de gasto sin gastos (borrado lógico). 409 si tiene gastos: desactívala. Sin Idempotency-Key: repetirlo responde 404 sin tocar nada. Queda en la Auditoría. Solo el propietario',
    access: 'session',
    params: categoryParams,
    responses: { 200: { description: 'La categoría borrada', schema: categoryRemoved } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(categoryParams, req.params);
    await prisma.$transaction((tx) => deleteExpenseCategory(tx, actor, id));
    return { status: 200, body: { id } };
  }),
];
