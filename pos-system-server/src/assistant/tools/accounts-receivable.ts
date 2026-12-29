import { z } from 'zod';
import { getAccountsReceivable } from '@pos/core/accounts-receivable';
import { prisma } from '@pos/core/db';
import { RuleError } from '@pos/core/errors';
import { getWrittenOffReceivables } from '@pos/core/written-off-receivables';
import { receivableName, WITHOUT_CUSTOMER } from '@pos/core/receivable-figures';
import { cop } from '../format.js';
import { defineTool } from '../tool.js';
import { moreResults, nextCursor, pageInput } from './paging.js';

const cursorKey = z.object({
  o: z.boolean(),
  d: z.string().nullable(),
  n: z.string(),
  i: z.string(),
});

type CursorKey = z.output<typeof cursorKey>;

const row = z.object({
  id: z.string().nullable().describe('Para pedir su detalle con `detalle_cliente`; vacío en «Sin cliente»'),
  name: z.string().describe('Nombre del cliente, un dato del negocio'),
  isActive: z.boolean().describe('Un cliente desactivado sigue saliendo mientras deba'),
  balance: z.number().describe('Lo que debe, COP'),
  overdue: z.number().describe('Lo vencido, COP'),
  salesCount: z.int().describe('Cuántas ventas a crédito con saldo'),
  openingBalancesCount: z.int().describe('Cuántos saldos iniciales con saldo'),
  oldestDueDate: z.string().nullable().describe('El vencimiento más viejo (AAAA-MM-DD, Colombia)'),
});

const keyOf = (entry: { id: string | null; name: string; overdue: number; oldestDueDate: string | null }): CursorKey => ({
  o: entry.overdue > 0,
  d: entry.oldestDueDate,
  n: entry.name,
  i: entry.id ?? '',
});

const byDueDate = (a: string | null, b: string | null): number => {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a.localeCompare(b);
};

const compareKeys = (a: CursorKey, b: CursorKey): number =>
  Number(b.o) - Number(a.o) || byDueDate(a.d, b.d) || a.n.localeCompare(b.n, 'es') || a.i.localeCompare(b.i);

const encodeCursor = (key: CursorKey): string => Buffer.from(JSON.stringify(key)).toString('base64url');

const decodeCursor = (cursor: string | undefined): CursorKey | null => {
  if (cursor === undefined) return null;
  try {
    return cursorKey.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
  } catch {
    throw new RuleError('INVALID', 'El cursor no es válido: pide la primera página otra vez.');
  }
};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

const lineOf = (customer: z.output<typeof row>): string => {
  const parts = [`debe ${cop(customer.balance)}`];
  if (customer.overdue > 0) parts.push(`${cop(customer.overdue)} vencidos`);
  if (customer.oldestDueDate) parts.push(`su vencimiento más viejo es el ${customer.oldestDueDate}`);
  if (customer.openingBalancesCount > 0) parts.push(`incluye ${plural(customer.openingBalancesCount, 'saldo inicial', 'saldos iniciales')}`);
  return `- ${customer.name}${customer.isActive ? '' : ' (desactivado)'}${customer.id ? `. Id: ${customer.id}` : ''}: ${parts.join(', ')}`;
};

export const accountsReceivableTool = defineTool({
  name: 'cuentas_por_cobrar',
  title: 'Cuentas por cobrar',
  description:
    'Lo que los clientes le deben al negocio: el total por cobrar, lo vencido, lo que vence en los próximos 7 días y ' +
    'los clientes con saldo (primero los que tienen algo vencido), con las mismas cifras de Cuentas por cobrar en POS. ' +
    'Suma las ventas a crédito y los saldos iniciales (lo que debían antes de usar POS). Con `search` (nombre, documento ' +
    'o teléfono) filtra los clientes de la lista; el total, lo vencido y los próximos 7 días no cambian. Para ver las ventas de ' +
    'un cliente usa `detalle_cliente` con su `id`. Para el administrador cuenta solo lo de su tienda; para el propietario, ' +
    'todas. Trae aparte `writtenOff`: los saldos dados por perdidos (fuera del total por cobrar), lo recuperado con abonos y lo que sigue perdido. ' +
    'Solo consulta: no reparte abonos ni crea saldos iniciales, y tampoco marca ni deshace saldos perdidos; si te lo piden, dilo y que lo hagan en Cuentas por cobrar de POS.',
  access: 'read',
  input: z.object({
    search: z.string().trim().min(1).max(100).optional().describe('Parte del nombre, el documento o el teléfono del cliente'),
    ...pageInput({ defaultSize: 10, maxSize: 20 }),
  }),
  output: z.object({
    total: z.number().describe('Suma de los saldos por cobrar, COP'),
    overdue: z.number().describe('Lo vencido, COP'),
    overdueCustomers: z.int().describe('Cuántos clientes tienen algo vencido, contando «Sin cliente»'),
    customers: z.int().describe('Cuántos clientes tienen saldo, contando «Sin cliente»'),
    withoutCustomer: z
      .object({ balance: z.number(), overdue: z.number() })
      .nullable()
      .describe('Las ventas viejas a crédito sin cliente, ya incluidas en el total; `null` si no hay'),
    openingBalances: z
      .object({ balance: z.number(), overdue: z.number(), count: z.int() })
      .nullable()
      .describe('Los saldos iniciales, ya incluidos en el total; `null` si no hay'),
    writtenOff: z
      .object({
        count: z.int().describe('Cuántos saldos están dados por perdidos'),
        salesCount: z.int(),
        openingBalancesCount: z.int(),
        lost: z.number().describe('Lo dado por perdido, COP'),
        recovered: z.number().describe('Lo recuperado con abonos después, COP'),
        stillLost: z.number().describe('Lo que sigue perdido, COP'),
      })
      .nullable()
      .describe('Los saldos perdidos, aparte del total por cobrar; `null` si no hay'),
    upcoming: z.object({
      amount: z.number().describe('Lo que vence entre `from` y `to`, sin lo vencido, COP'),
      count: z.int().describe('Cuántas ventas y saldos iniciales suman ese monto'),
      from: z.string().describe('Hoy en Colombia (AAAA-MM-DD)'),
      to: z.string().describe('Siete días después, incluido'),
    }),
    store: z.object({ id: z.string(), name: z.string() }).nullable().describe('La tienda del administrador; `null` para el propietario, que ve todas'),
    rows: z.array(row).describe('Clientes con saldo, primero los que tienen algo vencido'),
    nextCursor,
  }),
  run: async ({ actor }, { search, limit, cursor }) => {
    const after = decodeCursor(cursor);
    const view = await getAccountsReceivable(prisma, actor, { search });
    const lostSummary = (await getWrittenOffReceivables(prisma, actor)).summary;
    const writtenOff = lostSummary.count > 0 ? lostSummary : null;
    const { summary } = view;
    const all = view.customers.map((entry) => ({
      id: entry.customer?.id ?? null,
      name: receivableName(entry.customer) ?? WITHOUT_CUSTOMER,
      entry,
    }));
    const remaining = after
      ? all.filter((item) => compareKeys(keyOf({ ...item, overdue: item.entry.overdue, oldestDueDate: item.entry.oldestDueDate }), after) > 0)
      : all;
    const page = remaining.slice(0, limit).map((item) => item.entry);
    const rows = page.map((entry) => ({
      id: entry.customer?.id ?? null,
      name: receivableName(entry.customer) ?? WITHOUT_CUSTOMER,
      isActive: entry.customer?.isActive ?? true,
      balance: entry.balance,
      overdue: entry.overdue,
      salesCount: entry.salesCount,
      openingBalancesCount: entry.openingBalancesCount,
      oldestDueDate: entry.oldestDueDate,
    }));
    const last = rows.at(-1);
    const next = last && remaining.length > limit ? encodeCursor(keyOf(last)) : null;
    const data = {
      total: summary.total,
      overdue: summary.overdue,
      overdueCustomers: summary.overdueCustomers,
      customers: summary.customers,
      withoutCustomer: summary.withoutCustomer,
      openingBalances: summary.openingBalances,
      writtenOff,
      upcoming: summary.upcoming,
      store: view.store,
      rows,
      nextCursor: next,
    };
    const readOnly =
      'Solo consulto: no reparto abonos ni creo saldos iniciales, y tampoco marco ni deshago saldos perdidos; eso se hace en Cuentas por cobrar de POS.';
    const lostLine = writtenOff
      ? [
          `Saldos perdidos: ${cop(writtenOff.stillLost)} siguen perdidos (${cop(writtenOff.lost)} dados por perdidos y ${cop(writtenOff.recovered)} recuperados, ` +
            `${plural(writtenOff.count, 'saldo', 'saldos')}). No suman en lo que te deben.`,
        ]
      : [];

    if (summary.customers === 0) {
      return { text: [`Nadie te debe nada${view.store ? ` en ${view.store.name}` : ''}: no hay saldos por cobrar.`, ...lostLine, readOnly].join('\n'), data };
    }
    const lines = [
      `Te deben ${cop(summary.total)}${view.store ? ` en ${view.store.name}` : ''}.`,
      summary.overdue > 0
        ? `Vencido: ${cop(summary.overdue)} (${plural(summary.overdueCustomers, 'cliente', 'clientes')}).`
        : 'No hay nada vencido.',
      `Vence del ${summary.upcoming.from} al ${summary.upcoming.to}: ${cop(summary.upcoming.amount)}` +
        ` (${plural(summary.upcoming.count, 'venta o saldo inicial', 'ventas o saldos iniciales')}).`,
      ...(summary.openingBalances
        ? [`Incluye ${cop(summary.openingBalances.balance)} de ${plural(summary.openingBalances.count, 'saldo inicial', 'saldos iniciales')}.`]
        : []),
      ...lostLine,
      search ? `Clientes con «${search}» (${view.customers.length}):` : `Clientes con saldo (${summary.customers}):`,
      ...(rows.length === 0
        ? [search ? `No hay clientes con saldo que coincidan con «${search}».` : 'No hay más clientes con saldo.']
        : rows.map(lineOf)),
      ...moreResults(next),
      readOnly,
    ];
    return { text: lines.join('\n'), data };
  },
});
