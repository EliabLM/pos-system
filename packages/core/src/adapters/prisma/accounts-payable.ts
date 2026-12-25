import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import {
  accountsPayableOf,
  type AccountsPayableSummary,
  type NextDue,
  type PayableDebt,
  type SupplierBalance,
} from '../../domain/payable-figures.js';
import { businessDayKey } from '../../domain/business-day.js';
import { RuleError } from '../../domain/errors.js';
import { assertOwner } from '../../domain/owner-only.js';
import { decodeCursor, encodeCursor, InvalidCursorError, type Page, type PageRequest } from '../../domain/pagination.js';
import { purchasePayable, type PurchasePayable } from '../../domain/purchase-payable.js';
import { SUPPLIER_NOT_FOUND_MESSAGE } from './suppliers.js';

const SUPPLIER_SELECT = { id: true, name: true, taxId: true, isActive: true } satisfies Prisma.SupplierSelect;

const PAYABLE_SELECT = {
  status: true,
  total: true,
  paymentsTracked: true,
  planFrequency: true,
  planInstallment: true,
  planFirstDate: true,
  payments: { where: { isDeleted: false }, select: { amount: true, paymentDate: true } },
  discounts: { where: { isDeleted: false }, select: { amount: true } },
} satisfies Prisma.PurchaseSelect;

const debtSelect = {
  supplier: { select: SUPPLIER_SELECT },
  purchaseNumber: true,
  kind: true,
  notes: true,
  purchaseDate: true,
  ...PAYABLE_SELECT,
} satisfies Prisma.PurchaseSelect;

type Db = Pick<PrismaClient, 'purchase' | 'supplier'>;

export interface PayableDebtRow {
  supplier: PayableDebt['supplier'];
  purchaseNumber: string;
  kind: 'PURCHASE' | 'OPENING_BALANCE';
  notes: string | null;
  date: string;
  total: number;
  paid: number;
  discounted: number;
  balance: number;
  overdue: number;
  nextDueDate: string | null;
}

export interface AccountsPayable {
  summary: AccountsPayableSummary;
  suppliers: SupplierBalance[];
  rows: PayableDebtRow[];
}

export async function loadPayableDebts(db: Pick<PrismaClient, 'purchase'>, organizationId: string, now: Date, supplierId?: string) {
  const purchases = await db.purchase.findMany({
    where: {
      organizationId,
      isDeleted: false,
      status: 'RECEIVED',
      paymentsTracked: true,
      ...(supplierId ? { supplierId } : {}),
    },
    select: debtSelect,
  });
  return purchases.map((purchase) => ({ purchase, debt: { supplier: purchase.supplier, payable: purchasePayable(purchase, now) } }));
}

async function loadAccountsPayable(db: Db, actor: Actor, now: Date, supplierId?: string): Promise<AccountsPayable> {
  assertOwner(actor);
  const loaded = await loadPayableDebts(db, actor.organizationId, now, supplierId);
  const purchases = loaded.map(({ purchase }) => purchase);
  const debts: PayableDebt[] = loaded.map(({ debt }) => debt);
  const figures = accountsPayableOf(debts, now);
  const order = new Map(figures.suppliers.map((row, index) => [row.supplier.id, index]));
  const rows = purchases
    .flatMap((purchase, index): PayableDebtRow[] => {
      const { payable } = debts[index]!;
      if (payable.paymentStatus !== 'OWING' || payable.balance <= 0) return [];
      return [
        {
          supplier: purchase.supplier,
          purchaseNumber: purchase.purchaseNumber,
          kind: purchase.kind,
          notes: purchase.notes,
          date: businessDayKey(purchase.purchaseDate),
          total: Number(purchase.total),
          paid: payable.paid,
          discounted: payable.discounted,
          balance: payable.balance,
          overdue: payable.overdue,
          nextDueDate: payable.nextInstallment?.dueDate ?? null,
        },
      ];
    })
    .sort(
      (a, b) =>
        order.get(a.supplier.id)! - order.get(b.supplier.id)! ||
        Number(b.overdue > 0) - Number(a.overdue > 0) ||
        a.date.localeCompare(b.date) ||
        a.purchaseNumber.localeCompare(b.purchaseNumber),
    );
  return { ...figures, rows };
}

export async function getPayableDebtRows(
  db: Db,
  actor: Actor,
  now: Date = new Date(),
): Promise<{ summary: AccountsPayableSummary; rows: PayableDebtRow[] }> {
  const { summary, rows } = await loadAccountsPayable(db, actor, now);
  return { summary, rows };
}

export async function getAccountsPayableSummary(
  db: Db,
  actor: Actor,
  now: Date = new Date(),
): Promise<AccountsPayableSummary> {
  return (await loadAccountsPayable(db, actor, now)).summary;
}

function pageOfSuppliers(suppliers: SupplierBalance[], page: PageRequest): Page<SupplierBalance> {
  let offset = 0;
  if (page.cursor) {
    const [value = ''] = decodeCursor(page.cursor, 1);
    offset = /^\d{1,9}$/.test(value) ? Number(value) : -1;
    if (offset < 0) throw new InvalidCursorError();
  }
  const data = suppliers.slice(offset, offset + page.limit);
  const nextOffset = offset + page.limit;
  return { data, nextCursor: suppliers.length > nextOffset ? encodeCursor([String(nextOffset)]) : null };
}

export async function listSuppliersWithBalance(
  db: Db,
  actor: Actor,
  page: PageRequest,
  now: Date = new Date(),
): Promise<Page<SupplierBalance>> {
  const { suppliers } = await loadAccountsPayable(db, actor, now);
  return pageOfSuppliers(suppliers, page);
}

export interface AccountsPayableView {
  summary: AccountsPayableSummary;
  suppliers: Page<SupplierBalance>;
  rows: PayableDebtRow[];
}

export async function getAccountsPayableView(
  db: Db,
  actor: Actor,
  { supplierId, page }: { supplierId?: string | undefined; page: PageRequest },
  now: Date = new Date(),
): Promise<AccountsPayableView> {
  const { summary, suppliers, rows } = await loadAccountsPayable(db, actor, now, supplierId);
  return { summary, suppliers: pageOfSuppliers(suppliers, page), rows };
}

const ficheSelect = {
  id: true,
  purchaseNumber: true,
  kind: true,
  notes: true,
  owedMarkedAt: true,
  purchaseDate: true,
  receivedDate: true,
  createdAt: true,
  ...PAYABLE_SELECT,
  payments: {
    where: { isDeleted: false },
    select: {
      id: true,
      paymentDate: true,
      amount: true,
      notes: true,
      allocationId: true,
      createdAt: true,
      paymentMethod: { select: { id: true, name: true } },
    },
    orderBy: [{ paymentDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  },
  discounts: {
    where: { isDeleted: false },
    select: { id: true, discountDate: true, amount: true, reason: true },
    orderBy: [{ discountDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  },
} satisfies Prisma.PurchaseSelect;

type FichePurchase = Prisma.PurchaseGetPayload<{ select: typeof ficheSelect }>;

export interface SupplierDebtLine {
  id: string;
  purchaseNumber: string;
  kind: FichePurchase['kind'];
  stillOwed: boolean;
  balanceDate: string | null;
  notes: string | null;
  purchaseDate: Date;
  total: number;
  paid: number;
  discounted: number;
  balance: number;
  overdue: number;
  plan: PurchasePayable['plan'];
  nextInstallment: PurchasePayable['nextInstallment'];
}

export interface SupplierOtherLine {
  id: string;
  purchaseNumber: string;
  kind: FichePurchase['kind'];
  stillOwed: boolean;
  balanceDate: string | null;
  notes: string | null;
  status: FichePurchase['status'];
  paymentStatus: PurchasePayable['paymentStatus'];
  purchaseDate: Date;
  total: number;
  paid: number;
}

export interface SupplierPaymentLine {
  id: string;
  purchaseId: string;
  purchaseNumber: string;
  kind: FichePurchase['kind'];
  balanceDate: string | null;
  advance: boolean;
  split: boolean;
  paymentDate: string;
  amount: number;
  paymentMethod: { id: string; name: string };
  notes: string | null;
}

export interface SupplierDiscountLine {
  id: string;
  purchaseId: string;
  purchaseNumber: string;
  kind: FichePurchase['kind'];
  balanceDate: string | null;
  discountDate: string;
  amount: number;
  reason: string;
}

export interface SupplierAccount {
  supplier: { id: string; name: string; contactName: string | null; taxId: string | null; isActive: boolean };
  balance: number;
  overdue: number;
  next: NextDue | null;
  debts: SupplierDebtLine[];
  others: SupplierOtherLine[];
  payments: SupplierPaymentLine[];
  discounts: SupplierDiscountLine[];
}

export const SUPPLIER_ACCOUNT_RECENT = 100;

const dayOf = (date: Date) => date.toISOString().slice(0, 10);

export async function getSupplierAccount(
  db: Db,
  actor: Actor,
  supplierId: string,
  now: Date = new Date(),
): Promise<SupplierAccount> {
  assertOwner(actor);
  const supplier = /^[0-9a-f-]{36}$/i.test(supplierId)
    ? await db.supplier.findFirst({
        where: { id: supplierId, organizationId: actor.organizationId, isDeleted: false },
        select: { ...SUPPLIER_SELECT, contactName: true },
      })
    : null;
  if (!supplier) throw new RuleError('NOT_FOUND', SUPPLIER_NOT_FOUND_MESSAGE);

  const purchases = await db.purchase.findMany({
    where: { organizationId: actor.organizationId, supplierId, isDeleted: false, status: { not: 'CANCELLED' } },
    select: ficheSelect,
    orderBy: [{ purchaseDate: 'desc' }, { id: 'desc' }],
  });

  const debts: SupplierDebtLine[] = [];
  const others: SupplierOtherLine[] = [];
  const payments: SupplierPaymentLine[] = [];
  const discounts: SupplierDiscountLine[] = [];
  const payables: PayableDebt[] = [];

  for (const purchase of purchases) {
    const payable = purchasePayable(purchase, now);
    const identity = {
      id: purchase.id,
      purchaseNumber: purchase.purchaseNumber,
      kind: purchase.kind,
      stillOwed: purchase.owedMarkedAt !== null,
      notes: purchase.notes,
      balanceDate: purchase.kind === 'OPENING_BALANCE' ? businessDayKey(purchase.purchaseDate) : null,
    };
    payables.push({ supplier, payable });
    if (payable.paymentStatus === 'OWING') {
      debts.push({
        ...identity,
        purchaseDate: purchase.purchaseDate,
        total: Number(purchase.total),
        paid: payable.paid,
        discounted: payable.discounted,
        balance: payable.balance,
        overdue: payable.overdue,
        plan: payable.plan,
        nextInstallment: payable.nextInstallment,
      });
    } else {
      others.push({
        ...identity,
        status: purchase.status,
        paymentStatus: payable.paymentStatus,
        purchaseDate: purchase.purchaseDate,
        total: Number(purchase.total),
        paid: payable.paid,
      });
    }
    for (const payment of purchase.payments) {
      payments.push({
        id: payment.id,
        purchaseId: purchase.id,
        purchaseNumber: purchase.purchaseNumber,
        kind: purchase.kind,
        balanceDate: identity.balanceDate,
        advance: purchase.status === 'PENDING',
        split: payment.allocationId !== null,
        paymentDate: dayOf(payment.paymentDate),
        amount: Number(payment.amount),
        paymentMethod: payment.paymentMethod,
        notes: payment.notes,
      });
    }
    for (const discount of purchase.discounts) {
      discounts.push({
        id: discount.id,
        purchaseId: purchase.id,
        purchaseNumber: purchase.purchaseNumber,
        kind: purchase.kind,
        balanceDate: identity.balanceDate,
        discountDate: dayOf(discount.discountDate),
        amount: Number(discount.amount),
        reason: discount.reason,
      });
    }
  }

  const { suppliers } = accountsPayableOf(payables, now);
  const own = suppliers[0];
  payments.sort((a, b) => b.paymentDate.localeCompare(a.paymentDate) || b.id.localeCompare(a.id));
  discounts.sort((a, b) => b.discountDate.localeCompare(a.discountDate) || b.id.localeCompare(a.id));

  return {
    supplier: {
      id: supplier.id,
      name: supplier.name,
      contactName: supplier.contactName,
      taxId: supplier.taxId,
      isActive: supplier.isActive,
    },
    balance: own?.balance ?? 0,
    overdue: own?.overdue ?? 0,
    next: own?.next ?? null,
    debts: debts.sort((a, b) => Number(b.overdue > 0) - Number(a.overdue > 0) || a.purchaseDate.getTime() - b.purchaseDate.getTime()),
    others: others.slice(0, SUPPLIER_ACCOUNT_RECENT),
    payments: payments.slice(0, SUPPLIER_ACCOUNT_RECENT),
    discounts: discounts.slice(0, SUPPLIER_ACCOUNT_RECENT),
  };
}
