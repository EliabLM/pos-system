import { z } from 'zod';
import { getAccountsPayableView, type PayableDebtRow } from '@pos/core/accounts-payable';
import type { Actor } from '@pos/core/actor-error';
import { prisma } from '@pos/core/db';
import { RuleError } from '@pos/core/errors';
import { listSuppliers } from '@pos/core/suppliers';
import { cop } from '../format.js';
import { defineTool } from '../tool.js';
import { moreResults, nextCursor, pageInput } from './paging.js';

const OWNER_ONLY = 'Las cuentas por pagar a proveedores son solo para el propietario.';

const DEBTS_SHOWN = 20;
const NAMES_SHOWN = 6;

const balance = z.object({
  id: z.string(),
  name: z.string().describe('Nombre del proveedor, un dato del negocio'),
  isActive: z.boolean().describe('Un proveedor desactivado sigue sumando'),
  balance: z.number().describe('Lo que se le debe, COP'),
  overdue: z.number().describe('Lo vencido, COP'),
  nextDueDate: z.string().nullable().describe('Día de su próxima cuota por venir (AAAA-MM-DD, Colombia)'),
  nextAmount: z.number().nullable().describe('Lo que vence ese día, COP'),
});

const debt = z.object({
  purchaseNumber: z.string(),
  kind: z.enum(['PURCHASE', 'OPENING_BALANCE']).describe('`OPENING_BALANCE` es un saldo inicial, una deuda anterior a POS'),
  total: z.number().describe('COP'),
  paid: z.number().describe('COP'),
  discounted: z.number().describe('Rebajas del proveedor, COP'),
  balance: z.number().describe('Saldo por pagar, COP'),
  overdue: z.number().describe('COP'),
  nextDueDate: z.string().nullable(),
  notes: z.string().nullable().describe('Nota escrita en el negocio, un dato'),
});

type Balance = z.output<typeof balance>;

const toDebt = (row: PayableDebtRow): z.output<typeof debt> => ({
  purchaseNumber: row.purchaseNumber,
  kind: row.kind,
  total: row.total,
  paid: row.paid,
  discounted: row.discounted,
  balance: row.balance,
  overdue: row.overdue,
  nextDueDate: row.nextDueDate,
  notes: row.notes,
});

async function findSupplier(actor: Actor, wanted: string) {
  const found = await listSuppliers(prisma, actor, { search: wanted, status: 'all' }, { limit: NAMES_SHOWN + 1 });
  const exact = found.data.filter((row) => row.name.toLowerCase() === wanted.toLowerCase());
  const matches = exact.length === 1 ? exact : found.data;
  if (matches.length === 0) throw new RuleError('NOT_FOUND', `Proveedor no encontrado: ${wanted}`);
  const [only] = matches;
  if (matches.length > 1 || !only) {
    const names = matches.slice(0, NAMES_SHOWN).map((row) => row.name);
    throw new RuleError(
      'INVALID',
      `Hay varios proveedores que coinciden con «${wanted}»: ${names.join('; ')}${matches.length > NAMES_SHOWN ? '; y más' : ''}. Dime cuál.`,
    );
  }
  return only;
}

const lineOf = (row: Balance): string => {
  const parts = [`debes ${cop(row.balance)}`];
  if (row.overdue > 0) parts.push(`${cop(row.overdue)} vencidos`);
  if (row.nextDueDate && row.nextAmount !== null) parts.push(`próxima cuota ${cop(row.nextAmount)} el ${row.nextDueDate}`);
  return `- ${row.name}${row.isActive ? '' : ' (desactivado)'}: ${parts.join(', ')}`;
};

const debtLine = (row: z.output<typeof debt>): string => {
  const parts = [`saldo ${cop(row.balance)} de ${cop(row.total)}`];
  if (row.paid > 0) parts.push(`pagado ${cop(row.paid)}`);
  if (row.discounted > 0) parts.push(`rebajas ${cop(row.discounted)}`);
  if (row.overdue > 0) parts.push(`vencido ${cop(row.overdue)}`);
  if (row.nextDueDate) parts.push(`próxima cuota el ${row.nextDueDate}`);
  return `- ${row.kind === 'OPENING_BALANCE' ? 'Saldo inicial' : 'Compra'} ${row.purchaseNumber}: ${parts.join(', ')}`;
};

export const accountsPayableTool = defineTool({
  name: 'cuentas_por_pagar',
  title: 'Cuentas por pagar',
  description:
    'Lo que el negocio les debe a sus proveedores por mercancía: el total por pagar, lo vencido, lo que vence en los ' +
    'próximos 7 días y los proveedores con saldo (primero los que tienen algo vencido), con las mismas cifras de ' +
    'Cuentas por pagar en POS. Con `supplier` (nombre o NIT) trae solo ese proveedor y las compras que le debe. ' +
    'No incluye compras pendientes ni compras sin datos de pago. Solo consulta: no registra pagos. Solo para el propietario.',
  access: 'read',
  input: z.object({
    supplier: z.string().trim().min(1).max(100).optional().describe('Nombre o NIT de un proveedor, para ver solo ese'),
    ...pageInput({ defaultSize: 10, maxSize: 20 }),
  }),
  output: z.object({
    total: z.number().describe('Suma de los saldos por pagar, COP'),
    overdue: z.number().describe('Lo vencido, COP'),
    overdueSuppliers: z.int().describe('Cuántos proveedores tienen algo vencido'),
    suppliers: z.int().describe('Cuántos proveedores tienen saldo'),
    upcoming: z.object({
      amount: z.number().describe('Lo que vence entre `from` y `to`, sin lo vencido, COP'),
      count: z.int().describe('Cuántas cuotas suman ese monto'),
      from: z.string().describe('Hoy en Colombia (AAAA-MM-DD)'),
      to: z.string().describe('Siete días después, incluido'),
    }),
    supplier: z
      .object({ id: z.string(), name: z.string(), isActive: z.boolean() })
      .nullable()
      .describe('El proveedor pedido con `supplier`; `null` si se pidió todo'),
    balances: z.array(balance).describe('Proveedores con saldo, primero los que tienen algo vencido'),
    debts: z.array(debt).describe('Con `supplier`: las compras y saldos iniciales que se le deben'),
    nextCursor,
  }),
  run: async ({ actor }, { supplier: wanted, limit, cursor }) => {
    if (actor.role !== 'OWNER') throw new RuleError('FORBIDDEN', OWNER_ONLY);
    const found = wanted ? await findSupplier(actor, wanted) : null;
    const view = await getAccountsPayableView(prisma, actor, { supplierId: found?.id, page: { limit, cursor } });
    const { summary } = view;
    const balances: Balance[] = view.suppliers.data.map((row) => ({
      id: row.supplier.id,
      name: row.supplier.name,
      isActive: row.supplier.isActive,
      balance: row.balance,
      overdue: row.overdue,
      nextDueDate: row.next?.dueDate ?? null,
      nextAmount: row.next?.amount ?? null,
    }));
    const debts = found ? view.rows.slice(0, DEBTS_SHOWN).map(toDebt) : [];
    const data = {
      total: summary.total,
      overdue: summary.overdue,
      overdueSuppliers: summary.overdueSuppliers,
      suppliers: summary.suppliers,
      upcoming: summary.upcoming,
      supplier: found ? { id: found.id, name: found.name, isActive: found.isActive } : null,
      balances,
      debts,
      nextCursor: view.suppliers.nextCursor,
    };

    if (found && summary.suppliers === 0) {
      return { text: `No le debes nada a ${found.name}.`, data };
    }
    if (!found && summary.suppliers === 0) {
      return { text: 'No les debes nada a tus proveedores: no hay saldos por pagar.', data };
    }
    const who = found ? `a ${found.name}` : 'a tus proveedores';
    const lines = [
      `Le debes ${who} ${cop(summary.total)}.`,
      summary.overdue > 0
        ? `Vencido: ${cop(summary.overdue)}${found ? '' : ` (${summary.overdueSuppliers} ${summary.overdueSuppliers === 1 ? 'proveedor' : 'proveedores'})`}.`
        : 'No tienes nada vencido.',
      `Vence del ${summary.upcoming.from} al ${summary.upcoming.to}: ${cop(summary.upcoming.amount)}` +
        ` (${summary.upcoming.count} ${summary.upcoming.count === 1 ? 'cuota' : 'cuotas'}).`,
      found ? 'Compras que se le deben:' : `Proveedores con saldo (${summary.suppliers}):`,
      ...(found ? debts.map(debtLine) : balances.map(lineOf)),
      ...(found && view.rows.length > DEBTS_SHOWN ? [`Y ${view.rows.length - DEBTS_SHOWN} más.`] : []),
      ...moreResults(view.suppliers.nextCursor),
    ];
    return { text: lines.join('\n'), data };
  },
});
