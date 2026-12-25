import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { PurchaseKind } from '../../generated/prisma/enums.js';
import type { Actor } from '../../domain/actor.js';
import { businessDayKey } from '../../domain/business-day.js';
import { RuleError } from '../../domain/errors.js';
import { amountInCents } from '../../domain/money-amount.js';
import { assertOwner } from '../../domain/owner-only.js';
import {
  allocatePayment,
  payableTotal,
  sameAllocation,
  installmentEffect,
  type AllocatableDebt,
  type AllocationLine,
  type InstallmentEffect,
} from '../../domain/payment-allocation.js';
import { purchasePayable } from '../../domain/purchase-payable.js';
import { audit } from './audit.js';
import { SUPPLIER_NOT_FOUND_MESSAGE } from './suppliers.js';
import { assertPayableMethod, paymentDay, supplierPaymentSelect, toSupplierPaymentView, type SupplierPaymentView } from './supplier-payments.js';

export const NOTHING_OWED_MESSAGE = 'No le debes nada a este proveedor';
export const ALLOCATION_CHANGED_MESSAGE =
  'El reparto cambió: alguien registró otro pago mientras tanto. No se guardó nada: revisa cómo queda y confirma';
export const ALLOCATION_MISMATCH_MESSAGE = 'El reparto no suma el monto del pago';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const pesos = (cents: number) => `$ ${(cents / 100).toLocaleString('es-CO')}`;
export const overSupplierBalanceMessage = (cents: number) => `El pago supera el saldo con el proveedor: ${pesos(cents)}`;
const dateOf = (day: string) => new Date(`${day}T00:00:00.000Z`);

const debtSelect = {
  id: true,
  purchaseNumber: true,
  kind: true,
  purchaseDate: true,
  status: true,
  total: true,
  paymentsTracked: true,
  planFrequency: true,
  planInstallment: true,
  planFirstDate: true,
  payments: { where: { isDeleted: false }, select: { amount: true, paymentDate: true } },
  discounts: { where: { isDeleted: false }, select: { amount: true } },
} satisfies Prisma.PurchaseSelect;

export interface AllocationPreviewLine extends AllocationLine, InstallmentEffect {
  purchaseNumber: string;
  kind: PurchaseKind;
  balanceDate: string | null;
  purchaseDate: Date;
}

export interface PaymentAllocationPreview {
  supplierId: string;
  amount: number;
  paymentDate: string;
  balance: number;
  lines: AllocationPreviewLine[];
}

export interface SplitSupplierPayment {
  amount: number;
  paymentDate?: string | undefined;
  paymentMethodId: string;
  notes?: string | null | undefined;
  allocation: { purchaseId: string; amount: number }[];
}

export interface RecordedSplitPayment {
  allocationId: string | null;
  supplierId: string;
  amount: number;
  balance: number;
  payments: (SupplierPaymentView & { purchaseId: string; purchaseNumber: string; kind: PurchaseKind; balanceDate: string | null })[];
}

type Db = Pick<PrismaClient, 'purchase' | 'supplier'>;

async function findSupplier(db: Db, organizationId: string, supplierId: string): Promise<string> {
  const supplier = UUID.test(supplierId)
    ? await db.supplier.findFirst({ where: { id: supplierId, organizationId, isDeleted: false }, select: { id: true } })
    : null;
  if (!supplier) throw new RuleError('NOT_FOUND', SUPPLIER_NOT_FOUND_MESSAGE);
  return supplier.id;
}

async function loadDebts(db: Db, organizationId: string, supplierId: string, now: Date) {
  const purchases = await db.purchase.findMany({
    where: { organizationId, supplierId, isDeleted: false, status: 'RECEIVED', paymentsTracked: true },
    select: debtSelect,
  });
  const rows = new Map(purchases.map((purchase) => [purchase.id, purchase]));
  const debts: AllocatableDebt[] = purchases.map((purchase) => ({
    id: purchase.id,
    date: businessDayKey(purchase.purchaseDate),
    payable: purchasePayable(purchase, now),
  }));
  return { debts, rows };
}

function allocationOf(
  debts: AllocatableDebt[],
  rows: Map<string, Prisma.PurchaseGetPayload<{ select: typeof debtSelect }>>,
  cents: number,
  paymentDate: string,
  now: Date,
): { balanceCents: number; lines: AllocationPreviewLine[] } {
  const balanceCents = Math.round(payableTotal(debts) * 100);
  const lines = allocatePayment(debts, Math.min(cents, balanceCents) / 100).map((line) => {
    const row = rows.get(line.purchaseId);
    if (!row) throw new RuleError('NOT_FOUND', SUPPLIER_NOT_FOUND_MESSAGE);
    return {
      ...line,
      ...installmentEffect(row, line.amount, paymentDate, now),
      purchaseNumber: row.purchaseNumber,
      kind: row.kind,
      balanceDate: row.kind === 'OPENING_BALANCE' ? businessDayKey(row.purchaseDate) : null,
      purchaseDate: row.purchaseDate,
    };
  });
  return { balanceCents, lines };
}

function assertWithinBalance(cents: number, balanceCents: number): void {
  if (balanceCents === 0) throw new RuleError('INVALID', NOTHING_OWED_MESSAGE);
  if (cents > balanceCents) throw new RuleError('INVALID', overSupplierBalanceMessage(balanceCents));
}

export async function previewSupplierPayment(
  db: Db,
  actor: Actor,
  supplierId: string,
  amount: number,
  date?: string | undefined,
  now: Date = new Date(),
): Promise<PaymentAllocationPreview> {
  assertOwner(actor);
  const id = await findSupplier(db, actor.organizationId, supplierId);
  const paymentDate = paymentDay(date, now);
  const cents = amountInCents(amount);
  const { debts, rows } = await loadDebts(db, actor.organizationId, id, now);
  const { balanceCents, lines } = allocationOf(debts, rows, cents, paymentDate, now);
  assertWithinBalance(cents, balanceCents);
  return { supplierId: id, amount: cents / 100, paymentDate, balance: balanceCents / 100, lines };
}

export async function recordSupplierPayment(
  tx: Prisma.TransactionClient,
  actor: Actor,
  supplierId: string,
  input: SplitSupplierPayment,
  now: Date = new Date(),
): Promise<RecordedSplitPayment> {
  assertOwner(actor);
  const { organizationId } = actor;
  const id = await findSupplier(tx, organizationId, supplierId);
  const paymentDate = paymentDay(input.paymentDate, now);
  const cents = amountInCents(input.amount);
  const expectedCents = input.allocation.reduce((sum, line) => sum + Math.round(line.amount * 100), 0);
  if (expectedCents !== cents) throw new RuleError('INVALID', ALLOCATION_MISMATCH_MESSAGE);
  await assertPayableMethod(tx, organizationId, input.paymentMethodId);

  await tx.$queryRaw`
    SELECT id FROM purchases
    WHERE organization_id = ${organizationId}::uuid AND supplier_id = ${id}::uuid AND status = 'RECEIVED' AND is_deleted = false
    ORDER BY id
    FOR UPDATE`;
  const { debts, rows } = await loadDebts(tx, organizationId, id, now);
  const { balanceCents, lines } = allocationOf(debts, rows, cents, paymentDate, now);
  assertWithinBalance(cents, balanceCents);
  if (!sameAllocation(lines, input.allocation)) throw new RuleError('CONFLICT', ALLOCATION_CHANGED_MESSAGE);

  const allocationId = lines.length > 1 ? randomUUID() : null;
  const notes = input.notes?.trim() || null;
  const payments: RecordedSplitPayment['payments'] = [];
  for (const line of lines) {
    const row = await tx.supplierPayment.create({
      data: {
        organizationId,
        supplierId: id,
        purchaseId: line.purchaseId,
        paymentDate: dateOf(paymentDate),
        amount: line.amount,
        paymentMethodId: input.paymentMethodId,
        notes,
        allocationId,
        createdById: actor.userId,
      },
      select: supplierPaymentSelect,
    });
    await audit(tx, actor, 'supplier_payment.created', {
      targetType: 'supplier_payment',
      targetId: row.id,
      newValues: {
        purchaseId: line.purchaseId,
        purchaseNumber: line.purchaseNumber,
        supplierId: id,
        paymentDate,
        amount: line.amount,
        paymentMethodId: input.paymentMethodId,
        notes,
        ...(allocationId ? { allocationId } : {}),
      },
    });
    payments.push({
      ...toSupplierPaymentView(row),
      purchaseId: line.purchaseId,
      purchaseNumber: line.purchaseNumber,
      kind: line.kind,
      balanceDate: line.balanceDate,
    });
  }
  return { allocationId, supplierId: id, amount: cents / 100, balance: (balanceCents - cents) / 100, payments };
}
