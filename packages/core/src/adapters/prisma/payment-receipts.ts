import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { PaymentReceiptTarget } from '../../generated/prisma/enums.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { isOrgPaymentReceiptKey } from '../../domain/image-keys.js';
import { assertOwner } from '../../domain/owner-only.js';
import type { ImageStorage } from '../images/storage.js';
import { audit } from './audit.js';
import { PAYMENT_NOT_FOUND_MESSAGE } from './supplier-payments.js';

export const MAX_RECEIPTS_PER_PAYMENT = 3;
export const RECEIPT_LIMIT_MESSAGE = `Un pago lleva como máximo ${MAX_RECEIPTS_PER_PAYMENT} soportes`;
export const RECEIPT_KEY_MESSAGE = 'No encontramos esa foto. Súbela de nuevo';
export const RECEIPT_TAKEN_MESSAGE = 'Esa foto ya está en otro soporte. Súbela de nuevo';
export const RECEIPT_NOT_FOUND_MESSAGE = 'El soporte no existe';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TARGET = 'SUPPLIER_PAYMENT' as const;

export interface PaymentReceiptRef {
  id: string;
  createdAt: Date;
}

export interface PaymentReceiptsChange {
  receipts: PaymentReceiptRef[];
  added: boolean;
}

export interface PaymentReceiptRemoval {
  receipts: PaymentReceiptRef[];
  unusedKey: string | null;
}

type ReceiptReadDb = Pick<PrismaClient, 'paymentReceiptLink'> | Prisma.TransactionClient;

export async function receiptsOfPayments(
  db: ReceiptReadDb,
  organizationId: string,
  paymentIds: readonly string[],
  targetType: PaymentReceiptTarget = TARGET,
): Promise<Map<string, PaymentReceiptRef[]>> {
  const byPayment = new Map<string, PaymentReceiptRef[]>(paymentIds.map((id) => [id, []]));
  if (paymentIds.length === 0) return byPayment;
  const links = await db.paymentReceiptLink.findMany({
    where: { organizationId, targetType, targetId: { in: [...paymentIds] } },
    select: { targetId: true, receiptId: true, createdAt: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  for (const link of links) byPayment.get(link.targetId)?.push({ id: link.receiptId, createdAt: link.createdAt });
  return byPayment;
}

const paymentSelect = {
  id: true,
  purchaseId: true,
  supplierId: true,
  paymentDate: true,
  amount: true,
  allocationId: true,
  purchase: { select: { purchaseNumber: true } },
} satisfies Prisma.SupplierPaymentSelect;

type LockedPayment = Prisma.SupplierPaymentGetPayload<{ select: typeof paymentSelect }>;

const valuesOf = (payment: LockedPayment, receipts: number) => ({
  purchaseId: payment.purchaseId,
  purchaseNumber: payment.purchase?.purchaseNumber ?? null,
  supplierId: payment.supplierId,
  paymentDate: payment.paymentDate.toISOString().slice(0, 10),
  amount: payment.amount.toNumber(),
  receipts,
});

async function livePayment(tx: Prisma.TransactionClient, organizationId: string, purchaseId: string, paymentId: string) {
  if (!UUID.test(purchaseId) || !UUID.test(paymentId)) throw new RuleError('NOT_FOUND', PAYMENT_NOT_FOUND_MESSAGE);
  const payment = await tx.supplierPayment.findFirst({
    where: { id: paymentId, purchaseId, organizationId, isDeleted: false },
    select: paymentSelect,
  });
  if (!payment) throw new RuleError('NOT_FOUND', PAYMENT_NOT_FOUND_MESSAGE);
  return payment;
}

async function lockPurchasesOf(tx: Prisma.TransactionClient, organizationId: string, payments: readonly LockedPayment[]) {
  const ids = [...new Set(payments.flatMap((payment) => (payment.purchaseId ? [payment.purchaseId] : [])))];
  await tx.$queryRaw`
    SELECT id FROM purchases
    WHERE organization_id = ${organizationId}::uuid AND id = ANY(${ids}::uuid[])
    ORDER BY id
    FOR UPDATE`;
}

async function linkCounts(tx: Prisma.TransactionClient, organizationId: string, paymentIds: readonly string[]) {
  const groups = await tx.paymentReceiptLink.groupBy({
    by: ['targetId'],
    where: { organizationId, targetType: TARGET, targetId: { in: [...paymentIds] } },
    _count: { _all: true },
  });
  return new Map(groups.map((group) => [group.targetId, group._count._all]));
}

const siblingsOf = (tx: Prisma.TransactionClient, organizationId: string, allocationId: string | null) =>
  allocationId
    ? tx.supplierPayment.findMany({
        where: { organizationId, allocationId, isDeleted: false },
        select: paymentSelect,
        orderBy: { id: 'asc' },
      })
    : Promise.resolve([]);

async function lockPaymentParts(
  tx: Prisma.TransactionClient,
  organizationId: string,
  requested: LockedPayment,
  purchaseId: string,
  paymentId: string,
) {
  await lockPurchasesOf(tx, organizationId, [requested, ...(await siblingsOf(tx, organizationId, requested.allocationId))]);
  const payment = await livePayment(tx, organizationId, purchaseId, paymentId);
  const targets = payment.allocationId ? await siblingsOf(tx, organizationId, payment.allocationId) : [payment];
  return { payment, targets };
}

const receiptsOf = async (tx: Prisma.TransactionClient, organizationId: string, paymentId: string) =>
  (await receiptsOfPayments(tx, organizationId, [paymentId])).get(paymentId) ?? [];

export async function addPaymentReceipt(
  tx: Prisma.TransactionClient,
  actor: Actor,
  purchaseId: string,
  paymentId: string,
  key: string,
  storage: Pick<ImageStorage, 'exists'>,
): Promise<PaymentReceiptsChange> {
  assertOwner(actor);
  const { organizationId } = actor;
  const requested = await livePayment(tx, organizationId, purchaseId, paymentId);
  if (!isOrgPaymentReceiptKey(key, organizationId) || !(await storage.exists(key))) {
    throw new RuleError('INVALID', RECEIPT_KEY_MESSAGE);
  }
  const { payment, targets } = await lockPaymentParts(tx, organizationId, requested, purchaseId, paymentId);

  const existing = await tx.paymentReceipt.findUnique({ where: { storageKey: key }, select: { id: true } });
  if (existing) {
    const elsewhere = await tx.paymentReceiptLink.count({
      where: {
        receiptId: existing.id,
        NOT: { targetType: TARGET, targetId: { in: targets.map((target) => target.id) } },
      },
    });
    if (elsewhere > 0) throw new RuleError('INVALID', RECEIPT_TAKEN_MESSAGE);
  }
  const linked = new Set(
    existing
      ? (
          await tx.paymentReceiptLink.findMany({
            where: { receiptId: existing.id, targetType: TARGET, targetId: { in: targets.map((target) => target.id) } },
            select: { targetId: true },
          })
        ).map((link) => link.targetId)
      : [],
  );
  const pending = targets.filter((target) => !linked.has(target.id));
  if (pending.length === 0) return { receipts: await receiptsOf(tx, organizationId, payment.id), added: false };

  const counts = await linkCounts(tx, organizationId, pending.map((target) => target.id));
  if (pending.some((target) => (counts.get(target.id) ?? 0) >= MAX_RECEIPTS_PER_PAYMENT)) {
    throw new RuleError('CONFLICT', RECEIPT_LIMIT_MESSAGE);
  }

  const receipt =
    existing ??
    (await tx.paymentReceipt.upsert({
      where: { storageKey: key },
      create: { organizationId, storageKey: key, createdById: actor.userId },
      update: {},
      select: { id: true },
    }));
  await tx.paymentReceiptLink.createMany({
    data: pending.map((target) => ({
      organizationId,
      receiptId: receipt.id,
      targetType: TARGET,
      targetId: target.id,
      createdById: actor.userId,
    })),
  });
  for (const target of pending) {
    await audit(tx, actor, 'supplier_payment.receipt_added', {
      targetType: 'supplier_payment',
      targetId: target.id,
      newValues: valuesOf(target, (counts.get(target.id) ?? 0) + 1),
    });
  }
  return { receipts: await receiptsOf(tx, organizationId, payment.id), added: true };
}

export async function removePaymentReceipt(
  tx: Prisma.TransactionClient,
  actor: Actor,
  purchaseId: string,
  paymentId: string,
  receiptId: string,
): Promise<PaymentReceiptRemoval> {
  assertOwner(actor);
  const { organizationId } = actor;
  const requested = await livePayment(tx, organizationId, purchaseId, paymentId);
  const { payment, targets } = await lockPaymentParts(tx, organizationId, requested, purchaseId, paymentId);
  if (!UUID.test(receiptId)) throw new RuleError('NOT_FOUND', RECEIPT_NOT_FOUND_MESSAGE);
  const links = await tx.paymentReceiptLink.findMany({
    where: { organizationId, receiptId, targetType: TARGET, targetId: { in: targets.map((target) => target.id) } },
    select: { id: true, targetId: true, receipt: { select: { storageKey: true } } },
  });
  const own = links.find((link) => link.targetId === payment.id);
  if (!own) throw new RuleError('NOT_FOUND', RECEIPT_NOT_FOUND_MESSAGE);

  await tx.paymentReceiptLink.deleteMany({ where: { id: { in: links.map((link) => link.id) } } });
  const stillLinked = await tx.paymentReceiptLink.count({ where: { organizationId, receiptId } });
  if (stillLinked === 0) await tx.paymentReceipt.delete({ where: { id: receiptId } });

  const unlinked = new Set(links.map((link) => link.targetId));
  const remaining = await receiptsOfPayments(tx, organizationId, [...unlinked]);
  for (const target of targets.filter((part) => unlinked.has(part.id))) {
    await audit(tx, actor, 'supplier_payment.receipt_removed', {
      targetType: 'supplier_payment',
      targetId: target.id,
      oldValues: valuesOf(target, remaining.get(target.id)?.length ?? 0),
    });
  }
  return { receipts: remaining.get(payment.id) ?? [], unusedKey: stillLinked === 0 ? own.receipt.storageKey : null };
}

export async function findVisiblePaymentReceiptKey(
  db: Pick<PrismaClient, 'paymentReceipt' | 'supplierPayment' | 'loan' | 'loanPayment'> | Prisma.TransactionClient,
  actor: Actor,
  receiptId: string,
): Promise<string | null> {
  assertOwner(actor);
  if (!UUID.test(receiptId)) return null;
  const { organizationId } = actor;
  const receipt = await db.paymentReceipt.findFirst({
    where: { id: receiptId, organizationId },
    select: { storageKey: true, links: { select: { targetType: true, targetId: true } } },
  });
  if (!receipt) return null;
  const idsOf = (type: PaymentReceiptTarget) =>
    receipt.links.filter((link) => link.targetType === type).map((link) => link.targetId);
  const live = { organizationId, isDeleted: false };
  const [payments, loans, loanPayments] = await Promise.all([
    db.supplierPayment.count({ where: { ...live, id: { in: idsOf('SUPPLIER_PAYMENT') } } }),
    db.loan.count({ where: { ...live, id: { in: idsOf('LOAN') } } }),
    db.loanPayment.count({ where: { ...live, id: { in: idsOf('LOAN_PAYMENT') }, loan: { isDeleted: false } } }),
  ]);
  return payments + loans + loanPayments > 0 ? receipt.storageKey : null;
}
