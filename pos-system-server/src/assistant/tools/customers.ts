import { z } from 'zod';
import { getCustomerAccount } from '@pos/core/customer-account';
import { getCustomerDetail, listCustomers, type CustomerListItem } from '@pos/core/customers';
import { prisma } from '@pos/core/db';
import { RuleError } from '@pos/core/errors';
import { bogota, bogotaDay, bogotaIso, cop } from '../format.js';
import { defineTool } from '../tool.js';
import { moreResults, nextCursor, pageInput } from './paging.js';

const CREDIT_SALES_SHOWN = 20;
const PAYMENTS_SHOWN = 10;

const asDay = (value: string) => new Date(`${value}T12:00:00.000Z`);

const customer = z.object({
  id: z.string().describe('Para pedir su detalle con `detalle_cliente`'),
  name: z.string(),
  documentType: z.string().nullable(),
  document: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
});

const toCustomer = (found: CustomerListItem): z.output<typeof customer> => ({
  id: found.id,
  name: `${found.firstName} ${found.lastName}`.trim(),
  documentType: found.documentType,
  document: found.document,
  phone: found.phone,
  email: found.email,
});

const identity = (found: z.output<typeof customer>) =>
  [
    found.document ? `${found.documentType ?? 'Documento'} ${found.document}` : null,
    found.phone ? `tel. ${found.phone}` : null,
  ]
    .filter(Boolean)
    .join(', ');

export const searchCustomersTool = defineTool({
  name: 'buscar_clientes',
  title: 'Buscar clientes',
  description:
    'Busca clientes por nombre, documento o teléfono (también por correo). Úsala para saber cuál es el cliente ' +
    'antes de pedir su detalle o su saldo. Si hay varios parecidos, muestra hasta 3 y pregunta cuál.',
  access: 'read',
  input: z.object({
    search: z.string().trim().min(1).max(100).describe('Parte del nombre, el documento o el teléfono'),
    ...pageInput({ defaultSize: 10, maxSize: 20 }),
  }),
  output: z.object({ customers: z.array(customer), nextCursor }),
  run: async ({ actor }, { search, limit, cursor }) => {
    const page = await listCustomers(prisma, actor, { search }, { cursor, limit });
    const customers = page.data.map(toCustomer);
    const text =
      customers.length === 0
        ? `No encontré clientes con «${search}».`
        : [
            `Clientes con «${search}»:`,
            ...customers.map(
              (found) => `- ${found.name}${identity(found) ? ` (${identity(found)})` : ''}. Id: ${found.id}`,
            ),
            ...moreResults(page.nextCursor),
          ].join('\n');
    return { text, data: { customers, nextCursor: page.nextCursor } };
  },
});

const creditSale = z.object({
  kind: z.enum(['SALE', 'OPENING_BALANCE']).describe('`OPENING_BALANCE` es un saldo inicial: lo que debía antes de usar POS'),
  saleNumber: z.string().nullable().describe('Vacío en un saldo inicial'),
  store: z.string(),
  date: z.string().describe('Fecha de la venta o de cuando se anotó el saldo inicial, hora de Bogotá (ISO 8601 con -05:00)'),
  dueDate: z.string().nullable().describe('Vencimiento (AAAA-MM-DD)'),
  total: z.number().describe('COP'),
  balance: z.number().describe('Lo que falta por cobrar de esta venta o de este saldo inicial, en COP'),
  overdue: z.boolean().describe('Vencida (su vencimiento ya pasó)'),
});

const payment = z.object({
  date: z.string().describe('Hora de Bogotá (ISO 8601 con -05:00)'),
  amount: z.number().describe('COP'),
  method: z.string().describe('Medio de pago'),
  kind: z.enum(['SALE', 'OPENING_BALANCE']),
  saleNumber: z.string().nullable().describe('Vacío si es un abono a un saldo inicial'),
  store: z.string(),
  reference: z.string().nullable(),
});

export const customerDetailTool = defineTool({
  name: 'detalle_cliente',
  title: 'Detalle y saldo de un cliente',
  description:
    'Dice cuánto debe un cliente (saldo por cobrar), sus ventas a crédito y sus saldos iniciales con saldo, marcando lo vencido, y ' +
    'sus últimos abonos. Para el administrador cuenta solo lo de su tienda; para el propietario, todas. ' +
    'Necesita el `id` del cliente: búscalo antes con `buscar_clientes`.',
  access: 'read',
  input: z.object({ customerId: z.uuid().describe('El `id` que devuelve `buscar_clientes`') }),
  output: z.object({
    customer,
    balance: z.number().describe('Saldo por cobrar en COP'),
    overdueBalance: z.number().describe('Cuánto de ese saldo está vencido, en COP'),
    creditSalesCount: z.number().describe('Cuántas ventas a crédito y saldos iniciales tienen saldo'),
    creditSales: z
      .array(creditSale)
      .describe(`Ventas a crédito y saldos iniciales con saldo (mira \`kind\`): hasta ${CREDIT_SALES_SHOWN}, de la que vence primero a la última`),
    payments: z.array(payment).describe(`Los últimos ${PAYMENTS_SHOWN} abonos, del más reciente al más antiguo`),
  }),
  run: async ({ actor }, { customerId }) => {
    const found = await getCustomerDetail(prisma, actor, customerId);
    if (!found) throw new RuleError('NOT_FOUND', 'No existe ese cliente');
    const { summary, debts, payments: abonos } = await getCustomerAccount(prisma, actor, { customerId });

    const info = toCustomer(found);
    const balance = summary.balance;
    const overdueBalance = summary.overdue;
    const shown = debts.slice(0, CREDIT_SALES_SHOWN);
    const latest = abonos.slice(0, PAYMENTS_SHOWN);
    const creditSales = shown.map((debt) => ({
      kind: debt.kind,
      saleNumber: debt.kind === 'SALE' ? debt.saleNumber : null,
      store: debt.store.name,
      date: bogotaIso(new Date(debt.kind === 'SALE' ? debt.saleAt : debt.createdAt)),
      dueDate: debt.dueDate,
      total: debt.total,
      balance: debt.balance,
      overdue: debt.state === 'OVERDUE',
    }));
    const payments = latest.map((abono) => ({
      date: bogotaIso(abono.paymentDate),
      amount: abono.amount,
      method: abono.paymentMethod.name,
      kind: abono.sale ? ('SALE' as const) : ('OPENING_BALANCE' as const),
      saleNumber: abono.sale?.saleNumber ?? null,
      store: abono.store.name,
      reference: abono.reference,
    }));

    const lines = [`${info.name}${identity(info) ? ` (${identity(info)})` : ''}.`];
    if (actor.role === 'ADMIN') lines.push('Solo se cuentan las ventas y los saldos iniciales de tu tienda.');
    if (debts.length === 0) {
      lines.push('No debe nada.');
    } else {
      lines.push(
        `Saldo por cobrar: ${cop(balance)}${overdueBalance > 0 ? ` (vencido: ${cop(overdueBalance)})` : ''}.`,
        'Ventas a crédito y saldos iniciales:',
        ...shown.map(
          (debt) =>
            `- ${debt.kind === 'SALE' ? debt.saleNumber : 'Saldo inicial'} (${debt.store.name}): debe ` +
            `${cop(debt.balance)} de ${cop(debt.total)}${debt.dueDate ? `, vence ${bogotaDay(asDay(debt.dueDate))}` : ''}` +
            `${debt.state === 'OVERDUE' ? ' — VENCIDA' : ''}`,
        ),
      );
      if (debts.length > shown.length) {
        lines.push(`Y ${debts.length - shown.length} más, que vencen después.`);
      }
    }
    if (latest.length > 0) {
      lines.push(
        'Últimos abonos:',
        ...latest.map(
          (abono) =>
            `- ${bogota(abono.paymentDate)}: ${cop(abono.amount)} en ${abono.paymentMethod.name} ` +
            `${abono.sale ? `a la venta ${abono.sale.saleNumber}` : 'a un saldo inicial'}`,
        ),
      );
    }

    return {
      text: lines.join('\n'),
      data: { customer: info, balance, overdueBalance, creditSalesCount: debts.length, creditSales, payments },
    };
  },
});
