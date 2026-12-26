import type { Prisma } from '../../generated/prisma/client.js';
import type { Actor } from '../../domain/actor.js';
import type { LoanPlan } from '../../domain/loan-plan.js';
import { assertOwner } from '../../domain/owner-only.js';
import { audit } from './audit.js';
import {
  checkedPlan,
  lockLoan,
  loanSelect,
  planAuditValues,
  planData,
  planCapitalCents,
  planOfRow,
  toLoanView,
  type LoanPlanInput,
  type LoanView,
} from './loans.js';

const samePlan = (a: LoanPlan, b: LoanPlan): boolean =>
  (a.kind ?? 'EQUAL') === (b.kind ?? 'EQUAL') &&
  (a.finalDate ?? null) === (b.finalDate ?? null) &&
  a.frequency === b.frequency &&
  a.installments === b.installments &&
  a.installmentAmount === b.installmentAmount &&
  a.total === b.total &&
  a.firstDate === b.firstDate &&
  a.monthlyRate === b.monthlyRate;

export async function setLoanPlan(
  tx: Prisma.TransactionClient,
  actor: Actor,
  loanId: string,
  input: LoanPlanInput,
  now: Date = new Date(),
): Promise<LoanView> {
  assertOwner(actor);
  const loan = await lockLoan(tx, actor, loanId);
  const plan = checkedPlan(input, planCapitalCents(loan) / 100, loan.loanDate.toISOString().slice(0, 10));
  const previous = planOfRow(loan);
  if (previous && samePlan(previous, plan)) return toLoanView(loan, now);

  const row = await tx.loan.update({ where: { id: loan.id }, data: planData(plan), select: loanSelect });
  if (previous) {
    await audit(tx, actor, 'loan_plan.updated', {
      targetType: 'loan',
      targetId: loan.id,
      oldValues: planAuditValues(loan.lender, previous),
      newValues: planAuditValues(loan.lender, plan),
    });
  } else {
    await audit(tx, actor, 'loan_plan.created', {
      targetType: 'loan',
      targetId: loan.id,
      newValues: planAuditValues(loan.lender, plan),
    });
  }
  return toLoanView(row, now);
}

export async function removeLoanPlan(
  tx: Prisma.TransactionClient,
  actor: Actor,
  loanId: string,
  now: Date = new Date(),
): Promise<LoanView> {
  assertOwner(actor);
  const loan = await lockLoan(tx, actor, loanId);
  const previous = planOfRow(loan);
  if (!previous) return toLoanView(loan, now);
  const row = await tx.loan.update({ where: { id: loan.id }, data: planData(null), select: loanSelect });
  await audit(tx, actor, 'loan_plan.removed', {
    targetType: 'loan',
    targetId: loan.id,
    oldValues: planAuditValues(loan.lender, previous),
  });
  return toLoanView(row, now);
}
