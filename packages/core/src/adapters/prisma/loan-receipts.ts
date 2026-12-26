import type { Prisma } from '../../generated/prisma/client.js';
import type { PaymentReceiptTarget } from '../../generated/prisma/enums.js';
import type { Actor } from '../../domain/actor.js';
import { RuleError } from '../../domain/errors.js';
import { isOrgPaymentReceiptKey } from '../../domain/image-keys.js';
import { assertOwner } from '../../domain/owner-only.js';
import type { ImageStorage } from '../images/storage.js';
import { audit } from './audit.js';
import { lockLoan, NOT_FOUND_MESSAGE } from './loans.js';
import { PAYMENT_NOT_FOUND_MESSAGE } from './loan-payments.js';
import {
  RECEIPT_KEY_MESSAGE,
  RECEIPT_NOT_FOUND_MESSAGE,
  RECEIPT_TAKEN_MESSAGE,
  receiptsOfPayments,
  type PaymentReceiptRef,
  type PaymentReceiptRemoval,
  type PaymentReceiptsChange,
} from './payment-receipts.js';

export const MAX_RECEIPTS_PER_LOAN = 3;
export const LOAN_RECEIPT_LIMIT_MESSAGE = `Un préstamo lleva como máximo ${MAX_RECEIPTS_PER_LOAN} soportes`;
export const LOAN_PAYMENT_RECEIPT_LIMIT_MESSAGE = `Un pago lleva como máximo ${MAX_RECEIPTS_PER_LOAN} soportes`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Target {
  type: Extract<PaymentReceiptTarget, 'LOAN' | 'LOAN_PAYMENT'>;
  id: string;
  limitMessage: string;
  auditPrefix: 'loan' | 'loan_payment';
  values: (receipts: number) => Record<string, string | number>;
}

const dayOf = (date: Date) => date.toISOString().slice(0, 10);

async function liveLoan(tx: Prisma.TransactionClient, actor: Actor, loanId: string) {
  if (!UUID.test(loanId)) throw new RuleError('NOT_FOUND', NOT_FOUND_MESSAGE);
  const loan = await tx.loan.findFirst({
    where: { id: loanId, organizationId: actor.organizationId, isDeleted: false },
    select: { id: true },
  });
  if (!loan) throw new RuleError('NOT_FOUND', NOT_FOUND_MESSAGE);
}

async function loanTarget(tx: Prisma.TransactionClient, actor: Actor, loanId: string): Promise<Target> {
  const loan = await lockLoan(tx, actor, loanId);
  return {
    type: 'LOAN',
    id: loan.id,
    limitMessage: LOAN_RECEIPT_LIMIT_MESSAGE,
    auditPrefix: 'loan',
    values: (receipts) => ({
      lender: loan.lender,
      principal: loan.principal.toNumber(),
      loanDate: dayOf(loan.loanDate),
      receipts,
    }),
  };
}

async function paymentTarget(tx: Prisma.TransactionClient, actor: Actor, loanId: string, paymentId: string): Promise<Target> {
  const loan = await lockLoan(tx, actor, loanId);
  if (!UUID.test(paymentId)) throw new RuleError('NOT_FOUND', PAYMENT_NOT_FOUND_MESSAGE);
  const payment = await tx.loanPayment.findFirst({
    where: { id: paymentId, loanId: loan.id, organizationId: actor.organizationId, isDeleted: false },
    select: { id: true, paymentDate: true, amount: true },
  });
  if (!payment) throw new RuleError('NOT_FOUND', PAYMENT_NOT_FOUND_MESSAGE);
  return {
    type: 'LOAN_PAYMENT',
    id: payment.id,
    limitMessage: LOAN_PAYMENT_RECEIPT_LIMIT_MESSAGE,
    auditPrefix: 'loan_payment',
    values: (receipts) => ({
      loanId: loan.id,
      lender: loan.lender,
      paymentDate: dayOf(payment.paymentDate),
      amount: payment.amount.toNumber(),
      receipts,
    }),
  };
}

async function livePayment(tx: Prisma.TransactionClient, actor: Actor, loanId: string, paymentId: string) {
  await liveLoan(tx, actor, loanId);
  if (!UUID.test(paymentId)) throw new RuleError('NOT_FOUND', PAYMENT_NOT_FOUND_MESSAGE);
  const payment = await tx.loanPayment.findFirst({
    where: { id: paymentId, loanId, organizationId: actor.organizationId, isDeleted: false },
    select: { id: true },
  });
  if (!payment) throw new RuleError('NOT_FOUND', PAYMENT_NOT_FOUND_MESSAGE);
}

async function receiptsOf(tx: Prisma.TransactionClient, organizationId: string, target: Target): Promise<PaymentReceiptRef[]> {
  return (await receiptsOfPayments(tx, organizationId, [target.id], target.type)).get(target.id) ?? [];
}

async function addReceipt(
  tx: Prisma.TransactionClient,
  actor: Actor,
  target: Target,
  key: string,
): Promise<PaymentReceiptsChange> {
  const { organizationId } = actor;
  const existing = await tx.paymentReceipt.findUnique({ where: { storageKey: key }, select: { id: true } });
  const elsewhere = existing
    ? await tx.paymentReceiptLink.count({
        where: { receiptId: existing.id, NOT: { targetType: target.type, targetId: target.id } },
      })
    : 0;
  if (elsewhere > 0) throw new RuleError('INVALID', RECEIPT_TAKEN_MESSAGE);
  const alreadyThere = existing
    ? await tx.paymentReceiptLink.count({ where: { receiptId: existing.id, targetType: target.type, targetId: target.id } })
    : 0;
  if (alreadyThere > 0) return { receipts: await receiptsOf(tx, organizationId, target), added: false };

  const count = await tx.paymentReceiptLink.count({
    where: { organizationId, targetType: target.type, targetId: target.id },
  });
  if (count >= MAX_RECEIPTS_PER_LOAN) throw new RuleError('CONFLICT', target.limitMessage);

  const receipt =
    existing ??
    (await tx.paymentReceipt.upsert({
      where: { storageKey: key },
      create: { organizationId, storageKey: key, createdById: actor.userId },
      update: {},
      select: { id: true },
    }));
  await tx.paymentReceiptLink.create({
    data: { organizationId, receiptId: receipt.id, targetType: target.type, targetId: target.id, createdById: actor.userId },
  });
  await audit(tx, actor, `${target.auditPrefix}.receipt_added`, {
    targetType: target.auditPrefix,
    targetId: target.id,
    newValues: target.values(count + 1),
  });
  return { receipts: await receiptsOf(tx, organizationId, target), added: true };
}

async function removeReceipt(
  tx: Prisma.TransactionClient,
  actor: Actor,
  target: Target,
  receiptId: string,
): Promise<PaymentReceiptRemoval> {
  const { organizationId } = actor;
  if (!UUID.test(receiptId)) throw new RuleError('NOT_FOUND', RECEIPT_NOT_FOUND_MESSAGE);
  const link = await tx.paymentReceiptLink.findFirst({
    where: { organizationId, receiptId, targetType: target.type, targetId: target.id },
    select: { id: true, receipt: { select: { storageKey: true } } },
  });
  if (!link) throw new RuleError('NOT_FOUND', RECEIPT_NOT_FOUND_MESSAGE);

  await tx.paymentReceiptLink.delete({ where: { id: link.id } });
  const stillLinked = await tx.paymentReceiptLink.count({ where: { organizationId, receiptId } });
  if (stillLinked === 0) await tx.paymentReceipt.delete({ where: { id: receiptId } });

  const receipts = await receiptsOf(tx, organizationId, target);
  await audit(tx, actor, `${target.auditPrefix}.receipt_removed`, {
    targetType: target.auditPrefix,
    targetId: target.id,
    oldValues: target.values(receipts.length),
  });
  return { receipts, unusedKey: stillLinked === 0 ? link.receipt.storageKey : null };
}

export async function addLoanReceipt(
  tx: Prisma.TransactionClient,
  actor: Actor,
  loanId: string,
  key: string,
  storage: Pick<ImageStorage, 'exists'>,
): Promise<PaymentReceiptsChange> {
  assertOwner(actor);
  await liveLoan(tx, actor, loanId);
  if (!isOrgPaymentReceiptKey(key, actor.organizationId) || !(await storage.exists(key))) throw new RuleError('INVALID', RECEIPT_KEY_MESSAGE);
  return addReceipt(tx, actor, await loanTarget(tx, actor, loanId), key);
}

export async function removeLoanReceipt(
  tx: Prisma.TransactionClient,
  actor: Actor,
  loanId: string,
  receiptId: string,
): Promise<PaymentReceiptRemoval> {
  assertOwner(actor);
  return removeReceipt(tx, actor, await loanTarget(tx, actor, loanId), receiptId);
}

export async function addLoanPaymentReceipt(
  tx: Prisma.TransactionClient,
  actor: Actor,
  loanId: string,
  paymentId: string,
  key: string,
  storage: Pick<ImageStorage, 'exists'>,
): Promise<PaymentReceiptsChange> {
  assertOwner(actor);
  await livePayment(tx, actor, loanId, paymentId);
  if (!isOrgPaymentReceiptKey(key, actor.organizationId) || !(await storage.exists(key))) throw new RuleError('INVALID', RECEIPT_KEY_MESSAGE);
  return addReceipt(tx, actor, await paymentTarget(tx, actor, loanId, paymentId), key);
}

export async function removeLoanPaymentReceipt(
  tx: Prisma.TransactionClient,
  actor: Actor,
  loanId: string,
  paymentId: string,
  receiptId: string,
): Promise<PaymentReceiptRemoval> {
  assertOwner(actor);
  return removeReceipt(tx, actor, await paymentTarget(tx, actor, loanId, paymentId), receiptId);
}
