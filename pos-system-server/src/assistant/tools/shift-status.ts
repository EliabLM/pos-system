import { z } from 'zod';
import { prisma } from '@pos/core/db';
import { getShiftStatus } from '@pos/core/shift-status';
import type { ShiftWithRelations } from '@pos/core/shifts';
import { bogota, bogotaIso, cop } from '../format.js';
import { defineTool } from '../tool.js';

const STATUS_LABEL = { OPEN: 'abierto', CLOSING: 'en cierre' } as const;
const unclosed = z.enum(['OPEN', 'CLOSING']);

const ownShift = z.object({
  status: unclosed.describe('`OPEN` abierto, `CLOSING` en cierre: ya se contó el efectivo y solo falta cerrarlo'),
  cashRegister: z.string().describe('Caja'),
  store: z.string().describe('Tienda'),
  openedAt: z.string().describe('Apertura, hora de Bogotá (ISO 8601 con -05:00)'),
  base: z.number().describe('Base en COP'),
  summary: z
    .object({
      deposits: z.number().describe('Total de ingresos en COP'),
      withdrawals: z.number().describe('Total de retiros en COP'),
      salesCount: z.number().int().describe('Ventas del turno, sin las anuladas'),
    })
    .nullable()
    .describe('Cómo va el turno abierto; `null` en cierre'),
  count: z
    .object({
      countedCash: z.number().describe('Efectivo contado en COP'),
      expectedCash: z.number().describe('Efectivo esperado en COP'),
      difference: z.number().describe('Descuadre en COP: contado menos esperado'),
    })
    .nullable()
    .describe('El arqueo, solo en cierre: mientras el turno está abierto el conteo es ciego'),
});

const otherShift = z.object({
  status: unclosed,
  cashRegister: z.string(),
  store: z.string(),
  openedBy: z.string().describe('Responsable del turno'),
  openedAt: z.string().describe('Apertura, hora de Bogotá (ISO 8601 con -05:00)'),
});

const amount = (value: { toNumber(): number }) => value.toNumber();

const unclosedStatus = (shift: ShiftWithRelations): z.output<typeof unclosed> =>
  shift.status === 'CLOSING' ? 'CLOSING' : 'OPEN';

/** The person's shift and, for the OWNER, the other open shifts (#332). */
export const shiftStatusTool = defineTool({
  name: 'estado_turno',
  title: 'Estado del turno',
  description:
    'Dice si la persona tiene un turno abierto, en cierre o ninguno, con su caja, tienda, base y cómo va ' +
    '(ingresos, retiros y número de ventas). En cierre trae el arqueo con el efectivo esperado. Al propietario ' +
    'le dice además qué turnos de otras personas siguen abiertos o en cierre. Úsala antes de vender o registrar ' +
    'movimientos de caja, y cuando pregunten por el turno o quién está trabajando.',
  access: 'read',
  input: z.object({}),
  output: z.object({
    own: ownShift.nullable().describe('El turno de quien pregunta; `null` si no tiene'),
    openShifts: z
      .array(otherShift)
      .nullable()
      .describe('Solo para el propietario: los demás turnos abiertos o en cierre; `null` para el administrador'),
  }),
  run: async ({ actor }) => {
    const { own, others } = await getShiftStatus(prisma, actor);
    const lines: string[] = [];

    const ownData = own && {
      status: unclosedStatus(own.shift),
      cashRegister: own.shift.cashRegister.name,
      store: own.shift.cashRegister.store.name,
      openedAt: bogotaIso(own.shift.openedAt),
      base: amount(own.shift.base),
      summary: own.summary && {
        deposits: amount(own.summary.deposits),
        withdrawals: amount(own.summary.withdrawals),
        salesCount: own.summary.salesCount,
      },
      count:
        own.shift.status === 'CLOSING' && own.shift.countedCash && own.shift.expectedCash && own.shift.difference
          ? {
              countedCash: amount(own.shift.countedCash),
              expectedCash: amount(own.shift.expectedCash),
              difference: amount(own.shift.difference),
            }
          : null,
    };

    if (!ownData) {
      lines.push('No tienes un turno abierto.');
    } else {
      lines.push(
        `Tu turno está ${STATUS_LABEL[ownData.status]} en ${ownData.cashRegister} (${ownData.store}) ` +
          `desde ${bogota(own.shift.openedAt)}. Base: ${cop(ownData.base)}.`,
      );
      if (ownData.summary) {
        lines.push(
          `Ingresos: ${cop(ownData.summary.deposits)}. Retiros: ${cop(ownData.summary.withdrawals)}. ` +
            `Ventas: ${ownData.summary.salesCount}.`,
        );
      }
      if (ownData.count) {
        lines.push(
          `Contado: ${cop(ownData.count.countedCash)}. Esperado: ${cop(ownData.count.expectedCash)}. ` +
            `Descuadre: ${cop(ownData.count.difference)}. Este turno está en cierre: solo falta cerrarlo.`,
        );
      }
    }

    const openShifts =
      others?.map((shift) => ({
        status: unclosedStatus(shift),
        cashRegister: shift.cashRegister.name,
        store: shift.cashRegister.store.name,
        openedBy: shift.openedBy.name,
        openedAt: bogotaIso(shift.openedAt),
      })) ?? null;
    if (others) {
      lines.push(
        others.length === 0
          ? 'No hay otros turnos abiertos.'
          : `Otros turnos sin cerrar:\n${others
              .map(
                (shift) =>
                  `- ${shift.cashRegister.name} (${shift.cashRegister.store.name}): ${shift.openedBy.name}, ` +
                  `${STATUS_LABEL[unclosedStatus(shift)]} desde ${bogota(shift.openedAt)}`,
              )
              .join('\n')}`,
      );
    }

    return { text: lines.join('\n'), data: { own: ownData, openShifts } };
  },
});
