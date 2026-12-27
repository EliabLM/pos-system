import { z } from 'zod';
import { loansDue, type LoansDue } from '@pos/core/loan-due';
import { loansSummary } from '@pos/core/loan-figures';
import { listLoans, loadDueLoans, type LoanView } from '@pos/core/loans';
import { prisma } from '@pos/core/db';
import { RuleError } from '@pos/core/errors';
import { cop } from '../format.js';
import { defineTool } from '../tool.js';

const OWNER_ONLY = 'Los préstamos del negocio son solo para el propietario.';

const LOANS_SHOWN = 20;

const loan = z.object({
  id: z.string(),
  lender: z.string().describe('Quién prestó, un dato del negocio'),
  status: z.enum(['OPEN', 'PAID']).describe('`PAID` es un préstamo cuyo capital llegó a cero'),
  loanDate: z.string().describe('Día del préstamo (AAAA-MM-DD, Colombia)'),
  principal: z.number().describe('Capital prestado, COP'),
  outstanding: z.number().describe('Capital pendiente: lo que se debe, COP'),
  hasPlan: z.boolean().describe('Si tiene plan de cuotas; sin plan nunca sale vencido'),
  remaining: z.number().nullable().describe('Lo que falta con intereses, COP; `null` sin plan'),
  overdue: z.number().describe('Lo vencido, COP'),
  nextDueDate: z.string().nullable().describe('Día de su próxima cuota que no está vencida (la de hoy cuenta)'),
  nextAmount: z.number().nullable().describe('Lo que falta de esa cuota, COP'),
  notes: z.string().nullable().describe('Nota escrita en el negocio, un dato'),
});

type Row = z.output<typeof loan>;

const toRow = (view: LoanView): Row => ({
  id: view.id,
  lender: view.lender,
  status: view.status,
  loanDate: view.loanDate,
  principal: view.principal,
  outstanding: view.outstanding,
  hasPlan: view.plan !== null,
  remaining: view.plan?.remaining ?? null,
  overdue: view.plan?.overdue ?? 0,
  nextDueDate: view.plan?.nextDue?.dueDate ?? null,
  nextAmount: view.plan?.nextDue?.pending ?? null,
  notes: view.notes,
});

const lineOf = (row: Row): string => {
  if (row.status === 'PAID') return `- ${row.lender}: pagado (${cop(row.principal)} prestados)`;
  const parts = [`debes ${cop(row.outstanding)}`];
  if (row.remaining !== null) parts.push(`falta con intereses ${cop(row.remaining)}`);
  else parts.push('sin plan de cuotas');
  if (row.overdue > 0) parts.push(`${cop(row.overdue)} vencidos`);
  if (row.nextDueDate && row.nextAmount !== null) parts.push(`próxima cuota ${cop(row.nextAmount)} el ${row.nextDueDate}`);
  return `- ${row.lender}: ${parts.join(', ')}`;
};

const cents = (amount: number) => Math.round(amount * 100);

export const loansTool = defineTool({
  name: 'prestamos',
  title: 'Préstamos',
  description:
    'La plata prestada al negocio por un banco, un familiar o un prestamista: el capital pendiente (lo que se debe), ' +
    'lo que falta con intereses, lo vencido, la cuota de hoy y lo que vence en los próximos 7 días, con el detalle de ' +
    'cada préstamo abierto (primero los que tienen algo vencido), con las mismas cifras de Préstamos en POS. ' +
    'Con `lender` trae solo los préstamos de ese prestamista, también los ya pagados. ' +
    'No es lo que el negocio le debe a sus proveedores por mercancía: eso es `cuentas_por_pagar`. ' +
    'Solo consulta: no registra préstamos ni pagos y no entrega soportes. Solo para el propietario.',
  access: 'read',
  input: z.object({
    lender: z.string().trim().min(1).max(100).optional().describe('Nombre (o parte) de quien prestó, para ver solo sus préstamos'),
  }),
  output: z.object({
    outstanding: z.number().describe('Capital pendiente de los préstamos abiertos, COP'),
    open: z.int().describe('Cuántos préstamos están abiertos'),
    paid: z.int().describe('Cuántos están pagados'),
    remaining: z.number().describe('Lo que falta con intereses de los préstamos abiertos con plan, COP'),
    withoutPlan: z
      .object({ count: z.int(), outstanding: z.number().describe('Capital pendiente de los que no tienen plan, COP') })
      .describe('Préstamos abiertos sin plan: solo se conoce su capital'),
    overdue: z.object({ amount: z.number().describe('COP'), count: z.int().describe('Cuántas cuotas') }),
    today: z.object({ amount: z.number().describe('COP'), count: z.int() }).describe('La cuota de hoy'),
    upcoming: z.object({
      amount: z.number().describe('Lo que vence entre `from` y `to`, sin lo vencido, COP'),
      count: z.int().describe('Cuántas cuotas suman ese monto'),
      from: z.string().describe('Hoy en Colombia (AAAA-MM-DD)'),
      to: z.string().describe('Siete días después, incluido'),
    }),
    loans: z.array(loan).describe('Préstamos abiertos, primero los que tienen algo vencido; con `lender`, también los pagados'),
  }),
  run: async ({ actor }, { lender: wanted }) => {
    if (actor.role !== 'OWNER') throw new RuleError('FORBIDDEN', OWNER_ONLY);
    const now = new Date();
    const list = await listLoans(prisma, actor, now);
    const needle = wanted?.toLowerCase();
    const views = needle ? list.data.filter((view) => view.lender.toLowerCase().includes(needle)) : list.data.filter((view) => view.status === 'OPEN');

    let figures: { outstanding: number; open: number; paid: number } & LoansDue;
    if (needle) {
      const ids = new Set(views.map((view) => view.id));
      const due = (await loadDueLoans(prisma, actor.organizationId, now)).filter((row) => ids.has(row.id));
      figures = { ...loansSummary(views), ...loansDue(due, now) };
    } else {
      figures = list.summary;
    }

    const open = views.filter((view) => view.status === 'OPEN');
    const planned = open.filter((view) => view.plan);
    const unplanned = open.filter((view) => !view.plan);
    const rows = views.map(toRow);
    const data = {
      outstanding: figures.outstanding,
      open: figures.open,
      paid: figures.paid,
      remaining: planned.reduce((total, view) => total + cents(view.plan?.remaining ?? 0), 0) / 100,
      withoutPlan: {
        count: unplanned.length,
        outstanding: unplanned.reduce((total, view) => total + cents(view.outstanding), 0) / 100,
      },
      overdue: { amount: figures.overdue.amount, count: figures.overdue.count },
      today: figures.today,
      upcoming: { from: figures.upcoming.from, to: figures.upcoming.to, amount: figures.upcoming.amount, count: figures.upcoming.count },
      loans: rows.slice(0, LOANS_SHOWN),
    };

    if (views.length === 0) {
      return {
        text: wanted ? `No hay préstamos de «${wanted}».` : 'No debes nada en préstamos: no hay préstamos abiertos.',
        data,
      };
    }
    const who = wanted ? ` con «${wanted}»` : '';
    const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
    const lines = [
      figures.open === 0
        ? `No debes nada en préstamos${who}.`
        : `Capital pendiente en préstamos${who}: ${cop(figures.outstanding)} (${plural(figures.open, 'préstamo abierto', 'préstamos abiertos')}).`,
      ...(planned.length > 0 ? [`Falta con intereses (los que tienen plan): ${cop(data.remaining)}.`] : []),
      ...(unplanned.length > 0
        ? [`Sin plan de cuotas: ${plural(unplanned.length, 'préstamo', 'préstamos')}, ${cop(data.withoutPlan.outstanding)} de capital.`]
        : []),
      figures.overdue.amount > 0
        ? `Vencido: ${cop(figures.overdue.amount)} (${plural(figures.overdue.count, 'cuota', 'cuotas')}).`
        : 'No tienes nada vencido.',
      `Cuota de hoy: ${cop(figures.today.amount)} (${plural(figures.today.count, 'cuota', 'cuotas')}).`,
      `Vence del ${figures.upcoming.from} al ${figures.upcoming.to}: ${cop(figures.upcoming.amount)}` +
        ` (${plural(figures.upcoming.count, 'cuota', 'cuotas')}).`,
      ...(figures.paid > 0 ? [`Pagados: ${figures.paid}.`] : []),
      wanted ? 'Préstamos encontrados:' : `Préstamos abiertos (${figures.open}):`,
      ...rows.slice(0, LOANS_SHOWN).map(lineOf),
      ...(rows.length > LOANS_SHOWN ? [`Y ${rows.length - LOANS_SHOWN} más: pide uno por el nombre de quien prestó.`] : []),
    ];
    return { text: lines.join('\n'), data };
  },
});
