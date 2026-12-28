import type { Prisma } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { assertOwner } from '../../domain/owner-only.js';
import { audit } from './audit.js';
import { CUSTOMER_OPENING_BALANCE_NOT_FOUND_MESSAGE } from './customer-opening-balances.js';
import { lockSale } from './sale-payments.js';
import { ACTIVE_WRITE_OFF, COLLECTED_PAYMENT, SALE_NOT_FOUND_MESSAGE, saleScope } from './sale-queries.js';
import { toMoney } from './shifts.js';

export const WRITE_OFF_REASON_MESSAGE = 'Escribe el motivo: te ayuda a recordar qué pasó';
export const WRITE_OFF_REASON_MAX = 500;
export const SALE_PAID_WRITE_OFF_MESSAGE = 'La venta ya está pagada: no tiene saldo para dar por perdido';
export const SALE_CANCELLED_WRITE_OFF_MESSAGE = 'La venta está anulada: no tiene saldo para dar por perdido';
export const SALE_ALREADY_WRITTEN_OFF_MESSAGE = 'El saldo de esta venta ya está perdido';
export const SALE_NOT_WRITTEN_OFF_MESSAGE = 'Esta venta no tiene un saldo perdido para deshacer';
export const OPENING_BALANCE_PAID_WRITE_OFF_MESSAGE = 'El saldo inicial ya está pagado: no queda nada para dar por perdido';
export const OPENING_BALANCE_ALREADY_WRITTEN_OFF_MESSAGE = 'Este saldo inicial ya está perdido';
export const OPENING_BALANCE_NOT_WRITTEN_OFF_MESSAGE = 'Este saldo inicial no está perdido';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface WriteOffInput {
  reason: string;
}

function reasonOf(input: WriteOffInput): string {
  const reason = input.reason.trim();
  if (!reason || reason.length > WRITE_OFF_REASON_MAX) throw new RuleError('INVALID', WRITE_OFF_REASON_MESSAGE);
  return reason;
}

const amountOf = (balance: Prisma.Decimal) => balance.toNumber();

async function collected(tx: Prisma.TransactionClient, where: Prisma.SalePaymentWhereInput) {
  const payments = await tx.salePayment.findMany({ where: { ...where, ...COLLECTED_PAYMENT }, select: { amount: true } });
  return payments.reduce((sum, payment) => sum.plus(payment.amount), toMoney(0));
}

async function lockedSale(tx: Prisma.TransactionClient, actor: Actor, saleId: string) {
  const scope = saleScope(actor);
  const found = UUID.test(saleId)
    ? await tx.sale.findFirst({ where: { id: saleId, ...scope, isDeleted: false }, select: { id: true } })
    : null;
  if (!found || !(await lockSale(tx, actor.organizationId, found.id))) throw new RuleError('NOT_FOUND', SALE_NOT_FOUND_MESSAGE);
  const sale = await tx.sale.findUniqueOrThrow({
    where: { id: found.id },
    select: { id: true, storeId: true, status: true, total: true },
  });
  const balance = sale.total.minus(await collected(tx, { saleId: sale.id }));
  const active = await tx.receivableWriteOff.findFirst({
    where: { saleId: sale.id, ...ACTIVE_WRITE_OFF },
    select: { id: true, reason: true, markedAt: true },
  });
  return { sale, balance, active };
}

export async function writeOffSale(
  tx: Prisma.TransactionClient,
  actor: Actor,
  saleId: string,
  input: WriteOffInput,
): Promise<void> {
  assertOwner(actor);
  const reason = reasonOf(input);
  const { sale, balance, active } = await lockedSale(tx, actor, saleId);
  if (sale.status === 'CANCELLED') throw new RuleError('CONFLICT', SALE_CANCELLED_WRITE_OFF_MESSAGE);
  if (active) throw new RuleError('CONFLICT', SALE_ALREADY_WRITTEN_OFF_MESSAGE);
  if (sale.status === 'PAID' || !balance.greaterThan(0)) throw new RuleError('CONFLICT', SALE_PAID_WRITE_OFF_MESSAGE);

  await tx.receivableWriteOff.create({
    data: { organizationId: actor.organizationId, saleId: sale.id, reason, markedById: actor.userId },
    select: { id: true },
  });
  await audit(tx, actor, 'sale.written_off', {
    targetType: 'sale',
    targetId: sale.id,
    storeId: sale.storeId,
    newValues: { amount: amountOf(balance), reason },
  });
}

export async function undoSaleWriteOff(tx: Prisma.TransactionClient, actor: Actor, saleId: string): Promise<void> {
  assertOwner(actor);
  const { sale, balance, active } = await lockedSale(tx, actor, saleId);
  if (!active || sale.status === 'CANCELLED') throw new RuleError('CONFLICT', SALE_NOT_WRITTEN_OFF_MESSAGE);

  await tx.receivableWriteOff.update({
    where: { id: active.id },
    data: { undoneAt: new Date(), undoneById: actor.userId },
  });
  await audit(tx, actor, 'sale.write_off_undone', {
    targetType: 'sale',
    targetId: sale.id,
    storeId: sale.storeId,
    oldValues: { reason: active.reason, markedAt: active.markedAt.toISOString() },
    newValues: { amount: amountOf(balance) },
  });
}

async function lockedOpeningBalance(tx: Prisma.TransactionClient, actor: Actor, id: string) {
  const scope = saleScope(actor);
  const found = UUID.test(id)
    ? await tx.customerOpeningBalance.findFirst({ where: { id, ...scope, isDeleted: false }, select: { id: true } })
    : null;
  if (!found) throw new RuleError('NOT_FOUND', CUSTOMER_OPENING_BALANCE_NOT_FOUND_MESSAGE);
  const [row] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id::text AS id FROM customer_opening_balances
    WHERE id = ${found.id}::uuid AND organization_id = ${actor.organizationId}::uuid AND is_deleted = false
    FOR UPDATE`;
  if (!row) throw new RuleError('NOT_FOUND', CUSTOMER_OPENING_BALANCE_NOT_FOUND_MESSAGE);
  const balanceRow = await tx.customerOpeningBalance.findUniqueOrThrow({
    where: { id: row.id },
    select: { id: true, storeId: true, customerId: true, amount: true },
  });
  const balance = balanceRow.amount.minus(await collected(tx, { customerOpeningBalanceId: row.id }));
  const active = await tx.receivableWriteOff.findFirst({
    where: { customerOpeningBalanceId: row.id, ...ACTIVE_WRITE_OFF },
    select: { id: true, reason: true, markedAt: true },
  });
  return { row: balanceRow, balance, active };
}

export async function writeOffOpeningBalance(
  tx: Prisma.TransactionClient,
  actor: Actor,
  id: string,
  input: WriteOffInput,
): Promise<void> {
  assertOwner(actor);
  const reason = reasonOf(input);
  const { row, balance, active } = await lockedOpeningBalance(tx, actor, id);
  if (active) throw new RuleError('CONFLICT', OPENING_BALANCE_ALREADY_WRITTEN_OFF_MESSAGE);
  if (!balance.greaterThan(0)) throw new RuleError('CONFLICT', OPENING_BALANCE_PAID_WRITE_OFF_MESSAGE);

  await tx.receivableWriteOff.create({
    data: { organizationId: actor.organizationId, customerOpeningBalanceId: row.id, reason, markedById: actor.userId },
    select: { id: true },
  });
  await audit(tx, actor, 'customer_opening_balance.written_off', {
    targetType: 'customer_opening_balance',
    targetId: row.id,
    storeId: row.storeId,
    newValues: { customerId: row.customerId, amount: amountOf(balance), reason },
  });
}

export async function undoOpeningBalanceWriteOff(tx: Prisma.TransactionClient, actor: Actor, id: string): Promise<void> {
  assertOwner(actor);
  const { row, balance, active } = await lockedOpeningBalance(tx, actor, id);
  if (!active) throw new RuleError('CONFLICT', OPENING_BALANCE_NOT_WRITTEN_OFF_MESSAGE);

  await tx.receivableWriteOff.update({
    where: { id: active.id },
    data: { undoneAt: new Date(), undoneById: actor.userId },
  });
  await audit(tx, actor, 'customer_opening_balance.write_off_undone', {
    targetType: 'customer_opening_balance',
    targetId: row.id,
    storeId: row.storeId,
    oldValues: { reason: active.reason, markedAt: active.markedAt.toISOString() },
    newValues: { customerId: row.customerId, amount: amountOf(balance) },
  });
}
