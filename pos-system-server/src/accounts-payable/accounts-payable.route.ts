import { fromNodeHeaders } from 'better-auth/node';
import { z } from 'zod';
import type { ActorResolver } from '@pos/core/actor';
import {
  getAccountsPayableSummary,
  getSupplierAccount,
  listSuppliersWithBalance,
  type SupplierAccount,
} from '@pos/core/accounts-payable';
import type { SupplierBalance } from '@pos/core/payable-figures';
import { prisma } from '@pos/core/db';
import { defineRoute } from '../contract/route.js';
import { component, pageOf, pageQuerySchema } from '../contract/schemas.js';
import { kindSchema, paymentStatusSchema, planSchema } from '../purchases/purchases.route.js';
import { validate } from '../shared/infra/http/validate.js';

const dueSchema = component(
  'AccountsPayableNext',
  z.object({
    dueDate: z.iso.date().describe('Día de la cuota (AAAA-MM-DD, Colombia)'),
    amount: z.number().describe('Lo que falta de esa cuota; si dos compras vencen el mismo día, la suma'),
  }),
  'La próxima cuota por venir',
);

const summarySchema = component(
  'AccountsPayableSummary',
  z.object({
    total: z
      .number()
      .describe('Suma de los saldos por pagar de todos los proveedores, también los desactivados. No incluye compras pendientes ni sin datos de pago'),
    overdue: z.number().describe('Lo vencido: la parte sin cubrir de las cuotas cuyo día ya terminó en Colombia'),
    overdueSuppliers: z.int().describe('Cuántos proveedores tienen algo vencido'),
    suppliers: z.int().describe('Cuántos proveedores tienen saldo'),
    upcoming: z.object({
      amount: z.number().describe('Lo que vence entre `from` y `to`, sin lo vencido'),
      from: z.iso.date().describe('Hoy en Colombia (AAAA-MM-DD)'),
      to: z.iso.date().describe('Siete días después de hoy, incluido'),
    }),
  }),
  'Cuentas por pagar de la organización: lo que se les debe a los proveedores. Solo el propietario',
);

const supplierBalanceSchema = component(
  'SupplierBalance',
  z.object({
    supplier: z.object({
      id: z.string(),
      name: z.string(),
      taxId: z.string().nullable().describe('NIT'),
      isActive: z.boolean().describe('Un proveedor desactivado sigue sumando y se le sigue pagando'),
    }),
    balance: z.number().describe('Suma de los saldos por pagar de sus compras y saldos iniciales'),
    overdue: z.number().describe('Lo que tiene vencido'),
    next: dueSchema.nullable().describe('Su próxima cuota por venir, o `null` si no tiene plan o solo tiene cuotas vencidas'),
  }),
  'Un proveedor con saldo por pagar',
);

const debtLine = component(
  'SupplierDebtLine',
  z.object({
    id: z.string().describe('Id de la compra o del saldo inicial'),
    purchaseNumber: z.string(),
    kind: kindSchema,
    stillOwed: z.boolean().describe('Compra marcada con Todavía la debo'),
    balanceDate: z.iso.date().nullable().describe('Día del saldo inicial; `null` en una compra'),
    notes: z.string().nullable(),
    purchaseDate: z.iso.datetime(),
    total: z.number(),
    paid: z.number().describe('Suma de sus pagos'),
    discounted: z.number().describe('Suma de sus rebajas del proveedor: bajan el saldo, pero no son pagos'),
    balance: z.number().describe('Saldo por pagar, mayor que 0'),
    overdue: z.number(),
    plan: planSchema.nullable(),
    nextInstallment: dueSchema.nullable(),
  }),
  'Compra recibida o saldo inicial con saldo por pagar',
);

const otherLine = component(
  'SupplierOtherLine',
  z.object({
    id: z.string(),
    purchaseNumber: z.string(),
    kind: kindSchema,
    stillOwed: z.boolean(),
    balanceDate: z.iso.date().nullable(),
    notes: z.string().nullable(),
    status: z.enum(['PENDING', 'RECEIVED', 'CANCELLED']),
    paymentStatus: paymentStatusSchema,
    purchaseDate: z.iso.datetime(),
    total: z.number(),
    paid: z.number().describe('Los anticipos, si está pendiente'),
  }),
  'Compra que no suma a lo que se debe: pendiente, pagada o sin datos de pago',
);

const paymentLine = component(
  'SupplierPaymentLine',
  z.object({
    id: z.string(),
    purchaseId: z.string(),
    purchaseNumber: z.string(),
    kind: kindSchema,
    balanceDate: z.iso.date().nullable(),
    advance: z.boolean().describe('Anticipo sobre una compra pendiente'),
    paymentDate: z.iso.date(),
    amount: z.number(),
    paymentMethod: z.object({ id: z.string(), name: z.string() }),
    notes: z.string().nullable(),
  }),
  'Pago a proveedor con la compra o el saldo inicial a que va',
);

const discountLine = component(
  'SupplierDiscountLine',
  z.object({
    id: z.string(),
    purchaseId: z.string(),
    purchaseNumber: z.string(),
    kind: kindSchema,
    balanceDate: z.iso.date().nullable(),
    discountDate: z.iso.date(),
    amount: z.number(),
    reason: z.string(),
  }),
  'Rebaja del proveedor con la compra o el saldo inicial a que va',
);

const supplierAccountSchema = component(
  'SupplierAccount',
  z.object({
    supplier: z.object({
      id: z.string(),
      name: z.string(),
      contactName: z.string().nullable(),
      taxId: z.string().nullable(),
      isActive: z.boolean(),
    }),
    balance: z.number(),
    overdue: z.number(),
    next: dueSchema.nullable(),
    debts: z.array(debtLine).describe('Lo que se le debe, primero lo que tiene algo vencido'),
    others: z.array(otherLine).describe('Sus otras compras, que no suman: las 100 más recientes'),
    payments: z.array(paymentLine).describe('Sus pagos, el más reciente primero: los 100 más recientes'),
    discounts: z.array(discountLine).describe('Sus rebajas, la más reciente primero: las 100 más recientes'),
  }),
  'Ficha de un proveedor: su saldo, lo que se le debe, sus otras compras y sus pagos',
);

const supplierParams = z.object({ id: z.uuid().describe('Identificador del proveedor') });

const toBalance = (row: SupplierBalance): z.output<typeof supplierBalanceSchema> => row;

const toAccount = (account: SupplierAccount): z.output<typeof supplierAccountSchema> => ({
  ...account,
  debts: account.debts.map((debt) => ({ ...debt, purchaseDate: debt.purchaseDate.toISOString() })),
  others: account.others.map((other) => ({ ...other, purchaseDate: other.purchaseDate.toISOString() })),
});

const TAG = 'Cuentas por pagar';
const OWNER = { roles: ['OWNER'] } as const;

export const createAccountsPayableRoutes = (actors: ActorResolver) => [
  defineRoute({
    method: 'get',
    path: '/accounts-payable',
    operationId: 'getAccountsPayable',
    tag: TAG,
    summary: 'Total por pagar, lo vencido y lo que vence en los próximos 7 días. Solo el propietario',
    access: 'session',
    responses: { 200: { description: 'El resumen', schema: summarySchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    return { status: 200, body: await getAccountsPayableSummary(prisma, actor) };
  }),
  defineRoute({
    method: 'get',
    path: '/accounts-payable/suppliers',
    operationId: 'listAccountsPayableSuppliers',
    tag: TAG,
    summary: 'Proveedores con saldo por pagar: primero los que tienen algo vencido, luego por saldo. Solo el propietario',
    access: 'session',
    paginated: true,
    responses: { 200: { description: 'Una página de proveedores', schema: pageOf('SupplierBalancePage', supplierBalanceSchema) } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { cursor, limit } = validate(pageQuerySchema, req.query);
    const page = await listSuppliersWithBalance(prisma, actor, { cursor, limit });
    return { status: 200, body: { data: page.data.map(toBalance), pageInfo: { nextCursor: page.nextCursor } } };
  }),
  defineRoute({
    method: 'get',
    path: '/suppliers/:id/accounts-payable',
    operationId: 'getSupplierAccount',
    tag: TAG,
    summary: 'Ficha de un proveedor con su saldo: lo que se le debe, sus otras compras y sus pagos. Solo el propietario',
    access: 'session',
    params: supplierParams,
    responses: { 200: { description: 'La ficha', schema: supplierAccountSchema } },
  }).handle(async (req) => {
    const actor = await actors.requireActor(fromNodeHeaders(req.headers), OWNER);
    const { id } = validate(supplierParams, req.params);
    return { status: 200, body: toAccount(await getSupplierAccount(prisma, actor, id)) };
  }),
];
