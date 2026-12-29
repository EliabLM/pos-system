import { z } from 'zod';
import { findAssistantClient } from '@pos/core/assistant';
import {
  confirmAssistantOperation,
  prepareDecision,
  prepareMovement,
  prepareOpening,
  preparePayment,
  prepareReceipt,
  prepareSale,
  type AssistantOperation,
  type ConfirmedOperation,
  type DecisionPreview,
  type ReceiptPreview,
  type SalePreview,
} from '@pos/core/assistant-operations';
import { prisma } from '@pos/core/db';
import { RuleError } from '@pos/core/errors';
import { findStoredResponse, runIdempotent } from '@pos/core/idempotency';
import { bogota, bogotaIso, cop } from '../format.js';
import { defineTool, type AssistantContext } from '../tool.js';

const CONFIRM_OPERATION = 'assistant.confirm';

export const KEY_INVALID_MESSAGE =
  'Esa clave no es válida: debe ser exactamente la que devolvió la vista previa. Prepara la operación de nuevo';
export const KEY_OTHER_PERSON_MESSAGE =
  'Esa clave la preparó otra persona u otra organización: no la puedo confirmar. Prepara la operación de nuevo';
export const KEY_OTHER_CONNECTION_MESSAGE =
  'Esa clave se preparó en otra conexión del asistente: no la puedo confirmar aquí. Prepara la operación de nuevo';
export const KEY_EXPIRED_MESSAGE =
  'La vista previa venció (dura 10 minutos) y no registré nada. Prepara la operación de nuevo para ver los datos actuales';

const money = z.number().max(9_999_999_999.99, 'El monto es demasiado grande');
const text = (max: number) => z.string().trim().max(max, `No puede superar ${max} caracteres`);

const storeName = text(100)
  .min(1)
  .optional()
  .describe('Nombre de la tienda, si la persona la dice o si hay que elegir entre varias');

const prepared = <Summary extends z.ZodObject>(summary: Summary) =>
  z.object({
    key: z.string().describe('Clave para `confirmar`. Úsala tal cual, solo después de que la persona acepte el resumen'),
    expiresAt: z.string().describe('Hasta cuándo se puede confirmar, hora de Bogotá (ISO 8601 con -05:00)'),
    summary,
  });

function sign(context: AssistantContext, operation: AssistantOperation) {
  const { token, claims } = context.keys.issue({
    userId: context.actor.userId,
    organizationId: context.actor.organizationId,
    connectionId: context.connection.id,
    operation,
  });
  const expiresAt = new Date(claims.expiresAt);
  return {
    key: token,
    expiresAt: bogotaIso(expiresAt),
    footer:
      `Todavía no se ha registrado nada. Si la persona está de acuerdo, llama a confirmar con esta clave ` +
      `(vence ${bogota(expiresAt)}):\n${token}`,
  };
}

const saleSummary = z.object({
  store: z.string().describe('Tienda del turno abierto'),
  cashRegister: z.string().describe('Caja del turno abierto'),
  seller: z.string().describe('Vendedor'),
  customer: z.string().nullable().describe('Cliente; `null` sin cliente'),
  credit: z.boolean().describe('Venta a crédito'),
  dueDate: z.string().nullable().describe('Vencimiento (AAAA-MM-DD), solo a crédito'),
  lines: z.array(
    z.object({
      product: z.string(),
      quantity: z.int(),
      unitPrice: z.number().describe('Precio de la venta, COP'),
      listPrice: z.number().describe('Precio de lista, COP'),
      subtotal: z.number(),
    }),
  ),
  total: z.number().describe('Total en COP'),
  payments: z.array(z.object({ method: z.string(), amount: z.number() })).describe('Pagos (a crédito, el pago inicial)'),
  paid: z.number(),
  balance: z.number().describe('Saldo por cobrar que queda (a crédito)'),
  creditWarning: z
    .object({
      overdue: z.number().describe('Lo que el cliente tiene vencido, COP'),
      lost: z.number().describe('Lo que sigue perdido, COP'),
      store: z.object({ id: z.string(), name: z.string() }).nullable().describe('Tienda a la que se limitan las cifras (la del administrador); `null` son todas'),
    })
    .nullable()
    .describe('Aviso al fiar: el cliente tiene algo vencido o perdido. No impide confirmar; `null` si está al día'),
  outcome: z
    .enum(['SALE', 'APPROVAL', 'APPROVE_SHORTAGE'])
    .describe(
      '`SALE` se registra; `APPROVAL` falta stock y queda pendiente de aprobación del propietario; ' +
        '`APPROVE_SHORTAGE` el propietario la aprueba sin stock y se crea la Entrada automática por venta sin stock',
    ),
  shortages: z
    .array(z.object({ product: z.string(), requested: z.int(), available: z.int(), missing: z.int() }))
    .describe('Lo que el stock no alcanza, por producto'),
});

function creditWarningText(preview: SalePreview): string[] {
  const warning = preview.creditWarning;
  if (!warning) return [];
  const parts: string[] = [];
  if (warning.overdue > 0) parts.push(`${cop(warning.overdue)} vencidos`);
  if (warning.lost > 0) parts.push(`${cop(warning.lost)} perdidos`);
  const lead = warning.overdue > 0 ? 'Debe' : 'Tiene';
  const joined = warning.overdue > 0 && warning.lost > 0 ? `${parts[0]} y tiene ${parts[1]}` : parts.join('');
  const where = warning.store ? ` en ${warning.store.name}` : '';
  const hint = preview.outcome === 'APPROVAL' ? 'Puedes enviarla a aprobación igual.' : 'Puedes seguir con la venta.';
  return [`Aviso: ${lead} ${joined}${where}. ${hint}`];
}

function saleText(preview: SalePreview, footer: string): string {
  const lines = [
    `Vista previa de la venta en ${preview.store} (${preview.cashRegister}). Vendedor: ${preview.seller}.` +
      (preview.customer ? ` Cliente: ${preview.customer}.` : ' Sin cliente.'),
    ...preview.lines.map(
      (line) =>
        `- ${line.quantity} × ${line.product} a ${cop(line.unitPrice)} = ${cop(line.subtotal)}` +
        (line.unitPrice !== line.listPrice ? ` (precio de lista ${cop(line.listPrice)}; el cambio queda en la auditoría)` : ''),
    ),
    `Total: ${cop(preview.total)}.`,
    ...creditWarningText(preview),
  ];
  const payments = preview.payments.map((payment) => `${payment.method} ${cop(payment.amount)}`).join(', ');
  if (preview.credit) {
    lines.push(
      `A crédito, vence el ${preview.dueDate}. ` +
        (payments ? `Pago inicial: ${payments}. ` : 'Sin pago inicial. ') +
        `Saldo por cobrar: ${cop(preview.balance)}.`,
    );
  } else {
    lines.push(`Pago: ${payments}.`);
  }
  const short = preview.shortages
    .map((item) => `${item.product} (hay ${item.available}, pides ${item.requested})`)
    .join('; ');
  if (preview.outcome === 'APPROVAL') {
    lines.push(
      `No hay stock suficiente de ${short}. Al confirmar, la venta queda pendiente de aprobación del propietario: ` +
        'no se cobra ni sale del inventario hasta que la apruebe.',
    );
  } else if (preview.outcome === 'APPROVE_SHORTAGE') {
    lines.push(
      `No hay stock suficiente de ${short}. Al confirmar, la apruebas sin stock y se crea una Entrada automática ` +
        `por venta sin stock: ${preview.shortages.map((item) => `${item.missing} de ${item.product}`).join('; ')}.`,
    );
  }
  lines.push(footer);
  return lines.join('\n');
}

export const prepareSaleTool = defineTool({
  name: 'preparar_venta',
  title: 'Preparar venta',
  description:
    'Prepara una venta en el turno abierto de la persona, sin registrarla: valida productos, precios, stock y pagos ' +
    'y devuelve el resumen y una clave. Muestra el resumen y, solo si la persona acepta, llama a `confirmar` con la ' +
    'clave. Por defecto: el vendedor propio de la persona, la tienda y la caja de su turno, y pago en efectivo por el ' +
    'total. Cada producto se dice por nombre, SKU, código de barras o id; si hay varios parecidos devuelve hasta 3 ' +
    'para preguntar cuál: nunca elijas uno por tu cuenta. A crédito exige `customer` y `dueDate`: si la persona no dijo ' +
    'el cliente o la fecha, pregúntalos antes de preparar; una venta pagada no necesita cliente. Si el cliente tiene algo vencido o perdido, el resumen trae un aviso: ' +
    'muéstralo; no impide confirmar, la persona decide. Solo el ' +
    'propietario cambia el precio de una línea. Sin turno abierto, ofrece `preparar_apertura`.',
  access: 'prepare',
  input: z.object({
    items: z
      .array(
        z.object({
          product: text(200).min(1, 'Dime el producto').describe('Nombre, SKU, código de barras o id del producto'),
          quantity: z.int('La cantidad debe ser un número entero').min(1, 'La cantidad debe ser mayor a 0').max(1_000_000),
          unitPrice: money
            .nonnegative('El precio no puede ser negativo')
            .optional()
            .describe('Solo si el propietario pide otro precio; sin él, el precio de lista'),
        }),
      )
      .min(1, 'La venta debe tener al menos un producto')
      .max(50),
    customer: text(200).optional().describe('Cliente por nombre, documento, teléfono o id (obligatorio a crédito)'),
    seller: text(200).optional().describe('Otro vendedor activo, por nombre; sin él, el de la persona'),
    credit: z.boolean().optional().describe('Venta a crédito: lo que no se pague queda como saldo por cobrar'),
    dueDate: z.iso.date('Usa el formato AAAA-MM-DD').optional().describe('Vencimiento de la venta a crédito (AAAA-MM-DD)'),
    payments: z
      .array(
        z.object({
          method: text(100).optional().describe('Medio de pago por nombre (Efectivo, Transferencia…); sin él, efectivo'),
          amount: money.positive('El monto del pago debe ser mayor a 0'),
        }),
      )
      .max(10)
      .optional()
      .describe('Cómo pagó. Sin pagos: el total en efectivo (a crédito, sin pago inicial)'),
    notes: text(2000).optional().describe('Notas de la venta'),
  }),
  output: prepared(saleSummary),
  run: async (context, input) => {
    const { operation, preview } = await prepareSale(prisma, context.actor, input);
    const { key, expiresAt, footer } = sign(context, operation);
    return { text: saleText(preview, footer), data: { key, expiresAt, summary: preview } };
  },
});

export const preparePaymentTool = defineTool({
  name: 'preparar_abono',
  title: 'Preparar abono',
  description:
    'Prepara un abono de un cliente a una venta a crédito, en el turno abierto de la persona, sin registrarlo: ' +
    'devuelve el saldo por cobrar antes y después y una clave para `confirmar`. La venta se dice por su número ' +
    '(como A-000123); el pago es en efectivo si no se dice otro medio. Si el número está en varias tiendas, ' +
    'pregunta de cuál y pásala en `store`.',
  access: 'prepare',
  input: z.object({
    sale: text(100).min(1, 'Dime el número de la venta').describe('Número de la venta (A-000123) o su id'),
    store: storeName,
    amount: money.positive('El monto del abono debe ser mayor que cero').describe('Monto en COP'),
    method: text(100).optional().describe('Medio de pago por nombre; sin él, efectivo'),
    reference: text(255).optional().describe('Referencia del pago (opcional)'),
  }),
  output: prepared(
    z.object({
      saleNumber: z.string(),
      store: z.string().describe('Tienda de la venta'),
      customer: z.string().nullable(),
      method: z.string(),
      amount: z.number(),
      balanceBefore: z.number().describe('Saldo por cobrar antes del abono, COP'),
      balanceAfter: z.number().describe('Saldo por cobrar que queda, COP'),
    }),
  ),
  run: async (context, input) => {
    const { operation, preview } = await preparePayment(prisma, context.actor, input);
    const { key, expiresAt, footer } = sign(context, operation);
    return {
      text: [
        `Vista previa del abono a la venta ${preview.saleNumber} (${preview.store})` +
          `${preview.customer ? ` de ${preview.customer}` : ''}: ` +
          `${cop(preview.amount)} en ${preview.method}.`,
        `Saldo por cobrar: ${cop(preview.balanceBefore)} → ${cop(preview.balanceAfter)}` +
          (preview.balanceAfter === 0 ? ' (queda pagada).' : '.'),
        footer,
      ].join('\n'),
      data: { key, expiresAt, summary: preview },
    };
  },
});

export const prepareOpeningTool = defineTool({
  name: 'preparar_apertura',
  title: 'Preparar apertura de turno',
  description:
    'Prepara la apertura del turno de la persona en una caja libre con la base que contó, sin abrirlo: devuelve el ' +
    'resumen con lo contado en el último cierre de la caja (solo como referencia) y una clave para `confirmar`. ' +
    'La base la dice la persona: nunca la propongas. Sin caja, usa la única libre o pregunta cuál. Si el nombre ' +
    'de la caja está en varias tiendas, pregunta de cuál y pásala en `store`.',
  access: 'prepare',
  input: z.object({
    cashRegister: text(200).optional().describe('Nombre o id de la caja; sin ella, la única caja libre'),
    store: storeName,
    base: money.min(0, 'La base no puede ser negativa').describe('Efectivo que la persona contó en la caja, COP'),
  }),
  output: prepared(
    z.object({
      cashRegister: z.string(),
      store: z.string(),
      base: z.number(),
      lastCountedCash: z.number().nullable().describe('Lo contado en el último cierre de la caja; `null` si no tiene'),
      difference: z.number().nullable().describe('Base menos ese conteo'),
    }),
  ),
  run: async (context, input) => {
    const { operation, preview } = await prepareOpening(prisma, context.actor, input);
    const { key, expiresAt, footer } = sign(context, operation);
    const reference =
      preview.lastCountedCash === null
        ? 'La caja no tiene cierres anteriores.'
        : `Último cierre de la caja: ${cop(preview.lastCountedCash)} contados` +
          (preview.difference ? ` (diferencia de ${cop(preview.difference)}).` : ' (sin diferencia).');
    return {
      text: [
        `Vista previa de la apertura del turno en ${preview.cashRegister} (${preview.store}) con base de ${cop(preview.base)}.`,
        reference,
        footer,
      ].join('\n'),
      data: { key, expiresAt, summary: preview },
    };
  },
});

const MOVEMENT_LABEL = { DEPOSIT: 'ingreso', WITHDRAWAL: 'retiro' } as const;

const movementTool = (type: 'DEPOSIT' | 'WITHDRAWAL') =>
  defineTool({
    name: type === 'DEPOSIT' ? 'preparar_ingreso' : 'preparar_retiro',
    title: type === 'DEPOSIT' ? 'Preparar ingreso' : 'Preparar retiro',
    description:
      `Prepara un ${MOVEMENT_LABEL[type]} de efectivo en el turno abierto de la persona, con su monto y motivo, sin ` +
      'registrarlo: devuelve el resumen y una clave para `confirmar`. Si falta el monto o el motivo, pregúntalos.' +
      (type === 'WITHDRAWAL' ? ' Un retiro no puede dejar la caja en negativo.' : ''),
    access: 'prepare',
    input: z.object({
      amount: money.positive('El monto debe ser mayor que cero').describe('Monto en COP'),
      reason: text(500).min(1, 'Dime el motivo').describe('Motivo'),
    }),
    output: prepared(
      z.object({
        type: z.enum(['DEPOSIT', 'WITHDRAWAL']).describe('`DEPOSIT` ingreso, `WITHDRAWAL` retiro'),
        amount: z.number(),
        reason: z.string(),
        cashRegister: z.string(),
        store: z.string(),
      }),
    ),
    run: async (context, input) => {
      const { operation, preview } = await prepareMovement(prisma, context.actor, { type, ...input });
      const { key, expiresAt, footer } = sign(context, operation);
      return {
        text: [
          `Vista previa del ${MOVEMENT_LABEL[type]} de ${cop(preview.amount)} en ${preview.cashRegister} ` +
            `(${preview.store}). Motivo: ${preview.reason}.`,
          footer,
        ].join('\n'),
        data: { key, expiresAt, summary: preview },
      };
    },
  });

export const prepareDepositTool = movementTool('DEPOSIT');
export const prepareWithdrawalTool = movementTool('WITHDRAWAL');

function decisionText(preview: DecisionPreview, footer: string): string {
  const approve = preview.decision === 'APPROVE';
  const payments = preview.payments.map((payment) => `${payment.method} ${cop(payment.amount)}`).join(', ');
  const lines = [
    `Vista previa para ${approve ? 'aprobar' : 'rechazar'} la venta que pidió ${preview.requestedBy} en ${preview.store}. ` +
      `Vendedor: ${preview.seller}.` +
      (preview.customer ? ` Cliente: ${preview.customer}.` : ' Sin cliente.'),
    ...preview.lines.map((line) => `- ${line.quantity} × ${line.product} a ${cop(line.unitPrice)}`),
    `Total: ${cop(preview.total)}.`,
    preview.credit
      ? `A crédito, vence el ${preview.dueDate}. ${payments ? `Pago inicial: ${payments}.` : 'Sin pago inicial.'}`
      : `Pago: ${payments}.`,
  ];
  if (!approve) {
    lines.push('Al confirmar queda rechazada: no se registra la venta, no se cobra y no sale nada del inventario.');
  } else if (preview.shortages.length > 0) {
    lines.push(
      'Al confirmar se registra la venta con esos pagos, en el turno de quien la pidió, y se crea una Entrada ' +
        `automática por venta sin stock: ${preview.shortages.map((item) => `${item.missing} de ${item.product}`).join('; ')}.`,
    );
  } else {
    lines.push('Ya hay stock suficiente: al confirmar se registra la venta con esos pagos, en el turno de quien la pidió.');
  }
  lines.push(footer);
  return lines.join('\n');
}

export const prepareDecisionTool = defineTool({
  name: 'preparar_aprobacion',
  title: 'Preparar aprobación o rechazo',
  description:
    'Solo para el propietario: prepara la aprobación o el rechazo de una venta pendiente de aprobación, sin ' +
    'decidir nada todavía. Toma el id de `ventas_por_aprobar`. Devuelve el resumen (al aprobar, con la Entrada ' +
    'automática por venta sin stock de cada producto) y una clave para `confirmar`. La decisión es de la persona: ' +
    'nunca apruebes ni rechaces sin que te lo pida.',
  access: 'prepare',
  input: z.object({
    pendingSale: text(100).min(1, 'Dime cuál venta pendiente').describe('Id de la venta pendiente, de `ventas_por_aprobar`'),
    decision: z.enum(['APPROVE', 'REJECT']).describe('`APPROVE` aprobar, `REJECT` rechazar'),
  }),
  output: prepared(
    z.object({
      decision: z.enum(['APPROVE', 'REJECT']),
      pendingSaleId: z.string(),
      requestedBy: z.string().describe('Quién pidió la aprobación'),
      store: z.string(),
      seller: z.string(),
      customer: z.string().nullable(),
      credit: z.boolean(),
      dueDate: z.string().nullable(),
      lines: z.array(z.object({ product: z.string(), quantity: z.int(), unitPrice: z.number() })),
      total: z.number().describe('COP'),
      payments: z.array(z.object({ method: z.string(), amount: z.number() })),
      shortages: saleSummary.shape.shortages.describe('Al aprobar: lo que entra por Entrada automática, por producto'),
    }),
  ),
  run: async (context, input) => {
    const { operation, preview } = await prepareDecision(prisma, context.actor, input);
    const { key, expiresAt, footer } = sign(context, operation);
    return { text: decisionText(preview, footer), data: { key, expiresAt, summary: preview } };
  },
});

const NO_PAYMENT_NOTE = 'Recibir no registra ningún pago: los pagos se anotan en POS.';

function owedLine({ paid, balance, supplier }: { paid: number; balance: number; supplier: string }, future: boolean): string[] {
  const advances = paid > 0 ? [`Anticipos: ${cop(paid)}.`] : [];
  if (balance <= 0) {
    return [...advances, future ? 'Los anticipos cubren el total: la compra queda pagada.' : 'Los anticipos cubrían el total: la compra quedó pagada.'];
  }
  return [...advances, `${future ? 'Quedarás debiendo' : 'Quedó debiendo'} ${cop(balance)} a ${supplier}, sin plan de pagos.`];
}

function receiptText(preview: ReceiptPreview, footer: string): string {
  return [
    `Vista previa de la recepción de la compra ${preview.purchaseNumber} a ${preview.supplier} por ${cop(preview.total)}:`,
    ...preview.items.map((item) => `- ${item.quantity} × ${item.product} a ${cop(item.unitCost)} = ${cop(item.subtotal)}`),
    ...owedLine(preview, true),
    NO_PAYMENT_NOTE,
    'Al confirmar, la mercancía entra al inventario y el costo promedio de cada producto se recalcula. La compra no se puede deshacer.',
    footer,
  ].join('\n');
}

export const prepareReceiptTool = defineTool({
  name: 'preparar_recepcion',
  title: 'Preparar recepción de compra',
  description:
    'Solo para el propietario: prepara la recepción de una compra pendiente, sin recibirla todavía. Toma el id de ' +
    '`compras_pendientes`. Devuelve el resumen (número, proveedor, productos con cantidad y costo, total) y una clave ' +
    'para `confirmar`, que mete la mercancía al inventario, recalcula el costo promedio y cuenta qué productos quedaron ' +
    'con Precio bajo el costo. Recibir es de la persona: nunca recibas una compra sin que te lo pida.',
  access: 'prepare',
  input: z.object({
    purchase: text(100).min(1, 'Dime cuál compra').describe('Id de la compra pendiente, de `compras_pendientes`'),
  }),
  output: prepared(
    z.object({
      purchaseId: z.string(),
      purchaseNumber: z.string(),
      supplier: z.string(),
      total: z.number().describe('COP'),
      paid: z.number().describe('Anticipos ya registrados sobre la compra, COP'),
      balance: z.number().describe('Lo que quedará debiendo al proveedor al recibirla, ya descontados los anticipos, COP'),
      items: z.array(z.object({ product: z.string(), quantity: z.int(), unitCost: z.number(), subtotal: z.number() })),
    }),
  ),
  run: async (context, input) => {
    const { operation, preview } = await prepareReceipt(prisma, context.actor, input);
    const { key, expiresAt, footer } = sign(context, operation);
    return { text: receiptText(preview, footer), data: { key, expiresAt, summary: preview } };
  },
});

const confirmedSchema = z.object({
  kind: z
    .enum(['sale', 'approval', 'payment', 'opening', 'movement', 'approved', 'rejected', 'received'])
    .describe(
      '`sale` venta, `approval` venta pendiente de aprobación, `payment` abono, `opening` apertura, ' +
        '`movement` ingreso o retiro, `approved` venta pendiente aprobada y registrada, `rejected` venta pendiente rechazada, ' +
        '`received` compra recibida',
    ),
  requestedBy: z.string().optional().describe('Quién pidió la venta que se aprobó o rechazó'),
  saleId: z.string().optional(),
  saleNumber: z.string().optional().describe('Número de la venta'),
  pendingSaleId: z.string().optional(),
  shiftId: z.string().optional(),
  movementId: z.string().optional(),
  store: z.string().optional(),
  cashRegister: z.string().optional(),
  total: z.number().optional(),
  paid: z.number().optional().describe('Lo pagado: en una venta, lo cobrado; en una compra recibida, los anticipos, COP'),
  balance: z.number().optional().describe('Saldo que queda, COP: por cobrar en una venta, por pagar al proveedor en una compra recibida'),
  credit: z.boolean().optional(),
  dueDate: z.string().nullable().optional(),
  amount: z.number().optional(),
  method: z.string().optional(),
  base: z.number().optional(),
  type: z.enum(['DEPOSIT', 'WITHDRAWAL']).optional(),
  reason: z.string().optional(),
  entries: z.array(z.object({ product: z.string(), units: z.int() })).optional().describe('Entrada automática por venta sin stock'),
  shortages: z.array(z.object({ product: z.string(), missing: z.int() })).optional(),
  purchaseId: z.string().optional(),
  purchaseNumber: z.string().optional(),
  supplier: z.string().optional(),
  items: z.array(z.object({ product: z.string(), quantity: z.int() })).optional().describe('Productos que entraron al inventario'),
  belowCost: z
    .array(
      z.object({
        productId: z.string(),
        product: z.string(),
        previousCost: z.number().describe('Costo promedio antes de la recepción, COP'),
        costPrice: z.number().describe('Costo promedio nuevo, COP'),
        salePrice: z.number().describe('Precio de venta, COP'),
        lossPerUnit: z.number().describe('Costo menos precio, COP'),
        alreadyBelowCost: z.boolean().describe('Ya estaba bajo el costo antes de esta compra'),
      }),
    )
    .optional()
    .describe('Productos de la compra que quedaron con Precio bajo el costo, la mayor pérdida por unidad primero'),
});

function confirmedText(done: ConfirmedOperation): string {
  switch (done.kind) {
    case 'sale':
      return [
        `Venta ${done.saleNumber} registrada en ${done.store} por ${cop(done.total)}.`,
        done.credit
          ? `A crédito, vence el ${done.dueDate}. Pagado: ${cop(done.paid)}. Saldo por cobrar: ${cop(done.balance)}.`
          : `Pagado: ${cop(done.paid)}.`,
        ...(done.entries.length > 0
          ? [`Aprobada sin stock: Entrada automática de ${done.entries.map((entry) => `${entry.units} de ${entry.product}`).join('; ')}.`]
          : []),
      ].join('\n');
    case 'approval':
      return (
        `Venta de ${cop(done.total)} enviada para aprobación del propietario: falta stock de ` +
        `${done.shortages.map((item) => `${item.product} (${item.missing})`).join('; ')}. ` +
        'No se cobró ni salió del inventario: espera a que el propietario la apruebe antes de entregar.'
      );
    case 'payment':
      return (
        `Abono de ${cop(done.amount)} (${done.method}) registrado en la venta ${done.saleNumber}. ` +
        (done.balance === 0 ? 'La venta quedó pagada.' : `Saldo por cobrar: ${cop(done.balance)}.`)
      );
    case 'opening':
      return `Turno abierto en ${done.cashRegister} (${done.store}) con base de ${cop(done.base)}.`;
    case 'approved':
      return [
        `Venta ${done.saleNumber} aprobada y registrada en ${done.store} por ${cop(done.total)}; la pidió ${done.requestedBy}.`,
        done.credit
          ? `A crédito, vence el ${done.dueDate}. Pagado: ${cop(done.paid)}. Saldo por cobrar: ${cop(done.balance)}.`
          : `Pagado: ${cop(done.paid)}.`,
        ...(done.entries.length > 0
          ? [`Entrada automática por venta sin stock: ${done.entries.map((entry) => `${entry.units} de ${entry.product}`).join('; ')}.`]
          : []),
      ].join('\n');
    case 'rejected':
      return (
        `Venta pendiente de ${cop(done.total)} rechazada: la había pedido ${done.requestedBy} en ${done.store}. ` +
        'No se registró ni se cobró nada.'
      );
    case 'received': {
      const lines = [
        `Compra ${done.purchaseNumber} de ${done.supplier} recibida por ${cop(done.total)}: ` +
          `${done.items.map((item) => `${item.quantity} × ${item.product}`).join(', ')} entraron al inventario.`,
        ...owedLine(done, false),
      ];
      if (done.belowCost.length > 0) {
        lines.push(
          'Quedaron con Precio bajo el costo (se vende con pérdida hasta subir el precio):',
          ...done.belowCost.map(
            (item) =>
              `- ${item.product}: costo promedio ${cop(item.costPrice)}, precio ${cop(item.salePrice)}, ` +
              `pierde ${cop(item.lossPerUnit)} por unidad${item.alreadyBelowCost ? ' (ya lo estaba antes de esta compra)' : ''}.`,
          ),
        );
      }
      return lines.join('\n');
    }
    case 'movement':
      return `${done.type === 'DEPOSIT' ? 'Ingreso' : 'Retiro'} de ${cop(done.amount)} registrado en ${done.cashRegister}. Motivo: ${done.reason}.`;
  }
}

const answerOf = (done: ConfirmedOperation) => ({ text: confirmedText(done), data: done });

export const confirmTool = defineTool({
  name: 'confirmar',
  title: 'Confirmar',
  description:
    'Registra una operación preparada con `preparar_venta`, `preparar_abono`, `preparar_apertura`, ' +
    '`preparar_ingreso`, `preparar_retiro`, `preparar_aprobacion` o `preparar_recepcion`, solo después de mostrar el resumen y de que la persona lo acepte. ' +
    'Recibe únicamente la clave de la vista previa (vence a los 10 minutos). Si el precio o el stock cambiaron, no ' +
    'registra y pide preparar de nuevo. Reintentar con la misma clave no duplica nada: devuelve lo ya registrado.',
  access: 'write',
  input: z.object({ key: z.string().min(1).max(20_000).describe('La clave que devolvió la vista previa, tal cual') }),
  output: confirmedSchema,
  run: async ({ actor, connection, keys }, { key }) => {
    const claims = keys.read(key);
    if (!claims) throw new RuleError('INVALID', KEY_INVALID_MESSAGE);
    if (claims.userId !== actor.userId || claims.organizationId !== actor.organizationId) {
      throw new RuleError('FORBIDDEN', KEY_OTHER_PERSON_MESSAGE);
    }
    if (claims.connectionId !== connection.id) throw new RuleError('FORBIDDEN', KEY_OTHER_CONNECTION_MESSAGE);

    const request = { key: claims.key, operation: CONFIRM_OPERATION, payload: claims.operation };
    if (keys.expired(claims)) {
      const stored = await findStoredResponse(prisma, actor, request);
      if (stored) return answerOf(stored.body as unknown as ConfirmedOperation);
      throw new RuleError('CONFLICT', KEY_EXPIRED_MESSAGE);
    }

    const client = await findAssistantClient(connection.clientId);
    const assistantActor = {
      ...actor,
      channel: { kind: 'ASSISTANT' as const, clientId: connection.clientId, clientName: client?.name ?? null },
    };
    const { body } = await runIdempotent(prisma, actor, request, async (tx) => ({
      status: 200,
      body: await confirmAssistantOperation(tx, assistantActor, claims.operation),
    }));
    return answerOf(body as unknown as ConfirmedOperation);
  },
});
