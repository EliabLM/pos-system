import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import { getAccountsReceivable } from '@pos/core/accounts-receivable';
import { ACCOUNT_PAYMENTS_LIMIT, getCustomerAccount, type CustomerAccount } from '@pos/core/customer-account';
import { prisma } from '@pos/core/db';
import { defineRoute } from '../contract/route.js';
import { component } from '../contract/schemas.js';
import { validate } from '../shared/infra/http/validate.js';

const receivableQuery = z.object({
  storeId: z
    .uuid()
    .optional()
    .describe('Solo lo de esa tienda (propietario). Al administrador se le ignora: siempre recibe lo de su tienda'),
  search: z
    .string()
    .trim()
    .max(100)
    .optional()
    .describe('Busca el cliente por nombre, documento o teléfono, sin distinguir mayúsculas ni tildes; los números se comparan sin espacios ni signos. Solo filtra las filas: el resumen no cambia'),
});

const summarySchema = component(
  'AccountsReceivableSummary',
  z.object({
    total: z.number().describe('Suma de los saldos por cobrar de las ventas a crédito, también de clientes desactivados y de ventas sin cliente'),
    overdue: z
      .number()
      .describe('Lo vencido: el saldo de las ventas cuyo vencimiento ya pasó en Colombia. Es el mismo total de Ventas filtrada por Vencida'),
    customers: z.int().describe('Cuántas filas tienen saldo, contando «Sin cliente»'),
    overdueCustomers: z.int().describe('Cuántas filas tienen algo vencido, contando «Sin cliente»'),
    withoutCustomer: z
      .object({ balance: z.number(), overdue: z.number() })
      .nullable()
      .describe('Lo que suman las ventas viejas sin cliente, ya incluido en `total` y `overdue`; `null` si no hay'),
    upcoming: z.object({
      amount: z.number().describe('Saldo de las ventas que vencen entre `from` y `to`, sin lo vencido'),
      count: z.int().describe('Cuántas ventas suman ese monto'),
      from: z.iso.date().describe('Hoy en Colombia (AAAA-MM-DD)'),
      to: z.iso.date().describe('Siete días después de hoy, incluido'),
    }),
  }),
  'Lo que los clientes le deben al negocio, en la tienda que se ve',
);

const customerRow = component(
  'CustomerReceivable',
  z.object({
    customer: z
      .object({
        id: z.string(),
        firstName: z.string(),
        lastName: z.string(),
        document: z.string().nullable(),
        documentType: z.string().nullable(),
        phone: z.string().nullable(),
        isActive: z.boolean().describe('Un cliente desactivado sigue saliendo mientras deba'),
      })
      .nullable()
      .describe('`null` en la fila «Sin cliente»: las ventas viejas a crédito que no tienen uno, juntas'),
    balance: z.number().describe('Suma de los saldos por cobrar de sus ventas'),
    overdue: z.number().describe('Lo que tiene vencido'),
    salesCount: z.int().describe('Cuántas ventas con saldo suma'),
    oldestDueDate: z.iso.date().nullable().describe('El vencimiento más viejo de esas ventas (AAAA-MM-DD, Colombia); `null` si ninguna tiene'),
  }),
  'Un cliente con saldo por cobrar',
);

const receivableSchema = component(
  'AccountsReceivable',
  z.object({
    store: z
      .object({ id: z.string(), name: z.string() })
      .nullable()
      .describe('La tienda que se ve: la pedida por el propietario o la del administrador; `null` si son todas'),
    summary: summarySchema,
    customers: z
      .array(customerRow)
      .describe('Una fila por cliente: primero lo vencido, del vencimiento más viejo al más nuevo; después lo demás por vencimiento'),
  }),
  'Cuentas por cobrar: el resumen y quién debe',
);

const customerParams = z.object({ id: z.uuid().describe('Id del cliente') });

const storeRef = z.object({ id: z.string(), name: z.string() });

const accountSchema = component(
  'CustomerAccount',
  z.object({
    customer: z
      .object({
        id: z.string(),
        firstName: z.string(),
        lastName: z.string(),
        document: z.string().nullable(),
        documentType: z.string().nullable(),
        phone: z.string().nullable(),
        isActive: z.boolean().describe('Un cliente desactivado se ve mientras deba'),
        createdAt: z.string().describe('ISO 8601: desde cuándo es cliente'),
      })
      .nullable()
      .describe('`null` en la cuenta «Sin cliente»'),
    store: storeRef
      .nullable()
      .describe('La tienda del administrador, la única que ve; `null` para el propietario, que ve todas'),
    summary: z.object({
      balance: z.number().describe('Saldo por cobrar: la suma de lo que falta en sus ventas. Es la cifra de su fila en `GET /accounts-receivable`'),
      overdue: z.number().describe('Lo vencido de ese saldo'),
      salesCount: z.int().describe('Cuántas ventas con saldo suma'),
      storesCount: z.int().describe('En cuántas tiendas debe'),
      upcoming: z.object({
        amount: z.number().describe('Saldo de lo que vence entre `from` y `to`, sin lo vencido'),
        count: z.int(),
        from: z.iso.date(),
        to: z.iso.date(),
      }),
    }),
    debts: z
      .array(
        z.object({
          saleId: z.string(),
          saleNumber: z.string(),
          saleDate: z.iso.date().describe('Día de la venta en Colombia'),
          dueDate: z.iso.date().nullable().describe('Vencimiento (AAAA-MM-DD, Colombia); `null` si no tiene'),
          total: z.number(),
          paid: z.number().describe('Lo abonado, sin los pagos con medio Crédito ni los borrados'),
          balance: z.number().describe('Lo que falta: total menos lo abonado'),
          state: z
            .enum(['OVERDUE', 'UPCOMING', 'LATER', 'UNDATED'])
            .describe('`OVERDUE` ya venció; `UPCOMING` vence en los próximos 7 días; `LATER` después; `UNDATED` sin vencimiento'),
          store: storeRef,
        }),
      )
      .describe('Las ventas con saldo, la que vence primero a la última y las que no tienen fecha al final'),
    payments: z
      .array(
        z.object({
          id: z.string(),
          paymentDate: z.string().describe('ISO 8601'),
          amount: z.number(),
          paymentMethod: z.object({
            id: z.string(),
            name: z.string(),
            type: z.enum(['CASH', 'CARD', 'TRANSFER', 'CREDIT', 'CHECK', 'OTHER']),
          }),
          sale: z.object({ id: z.string(), saleNumber: z.string() }),
          store: storeRef,
        }),
      )
      .describe(`Los últimos ${ACCOUNT_PAYMENTS_LIMIT} abonos a sus ventas a crédito (también a las ya saldadas), del más reciente al más antiguo`),
  }),
  'La cuenta de un cliente: lo que debe venta por venta y sus abonos',
);

const toAccount = (account: CustomerAccount): z.output<typeof accountSchema> => ({
  customer: account.customer ? { ...account.customer, createdAt: account.customer.createdAt.toISOString() } : null,
  store: account.store,
  summary: account.summary,
  debts: account.debts.map((debt) => ({
    saleId: debt.saleId,
    saleNumber: debt.saleNumber,
    saleDate: debt.date,
    dueDate: debt.dueDate,
    total: debt.total,
    paid: debt.paid,
    balance: debt.balance,
    state: debt.state,
    store: debt.store,
  })),
  payments: account.payments.map((payment) => ({
    ...payment,
    paymentDate: payment.paymentDate.toISOString(),
    paymentMethod: { ...payment.paymentMethod, type: payment.paymentMethod.type as z.output<typeof accountSchema>['payments'][number]['paymentMethod']['type'] },
  })),
});

export const createAccountsReceivableRoutes = (actors: ActorResolver) => [
  defineRoute({
    method: 'get',
    path: '/accounts-receivable',
    operationId: 'getAccountsReceivable',
    tag: 'Cuentas por cobrar',
    summary:
      'Total por cobrar, lo vencido, lo de los próximos 7 días y una fila por cliente con saldo. El propietario ve todas las tiendas o una; el administrador, solo la suya. 404 si la tienda pedida no es del negocio',
    access: 'session',
    query: receivableQuery,
    responses: { 200: { description: 'Las cuentas por cobrar', schema: receivableSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const filters = validate(receivableQuery, req.query);
    return { status: 200, body: await getAccountsReceivable(prisma, actor, filters) };
  }),
  defineRoute({
    method: 'get',
    path: '/accounts-receivable/customers/:id',
    operationId: 'getCustomerAccount',
    tag: 'Cuentas por cobrar',
    summary:
      'La cuenta de un cliente: lo que debe venta por venta (con su vencimiento, total, abonado y lo que falta) y sus abonos. El propietario ve todas las tiendas; el administrador, solo la suya: si el cliente no debe en ella, recibe todo en cero. 404 si el cliente no es del negocio',
    access: 'session',
    params: customerParams,
    responses: { 200: { description: 'La cuenta del cliente', schema: accountSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    const { id } = validate(customerParams, req.params);
    return { status: 200, body: toAccount(await getCustomerAccount(prisma, actor, { customerId: id })) };
  }),
  defineRoute({
    method: 'get',
    path: '/accounts-receivable/without-customer',
    operationId: 'getWithoutCustomerAccount',
    tag: 'Cuentas por cobrar',
    summary:
      'La cuenta «Sin cliente»: las ventas viejas a crédito que no tienen cliente, cada una con su saldo y sus abonos. Pueden ser personas distintas, por eso cada venta se abona por separado. El administrador ve solo las de su tienda',
    access: 'session',
    responses: { 200: { description: 'La cuenta «Sin cliente»', schema: accountSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers));
    return { status: 200, body: toAccount(await getCustomerAccount(prisma, actor, { withoutCustomer: true })) };
  }),
];
