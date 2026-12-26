import type { LoanDetail, LoanDiscount, LoanPayment } from '@pos/dto-types';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { dayKey } from '@/features/audit/format';
import { shortDay } from '@/features/expenses/format';
import { announce } from '@/features/expenses/notice';
import { FormSheet } from '@/features/purchases/form-sheet';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { loanMoney } from './loan-draft';
import { undoPlanDraft } from './loan-adjustments';
import { PlanFields } from './loan-plan-fields';
import { checkPlan, emptyPlanDraft, NO_PLAN_ERRORS, type PlanDraft } from './loan-plan-draft';
import { useDeleteLoanDiscount, useDeleteLoanPayment } from './use-loans';

export type UndoTarget = { kind: 'prepayment'; payment: LoanPayment } | { kind: 'discount'; discount: LoanDiscount };

export function UndoLoanAdjustment({ loan, target, onClose }: { loan: LoanDetail; target: UndoTarget; onClose: () => void }) {
  const colors = useColors();
  const today = dayKey(new Date());
  const removePayment = useDeleteLoanPayment(loan.id);
  const removeDiscount = useDeleteLoanDiscount(loan.id);
  const prepayment = target.kind === 'prepayment';
  const event = prepayment ? target.payment : target.discount;
  const day = prepayment ? target.payment.paymentDate : target.discount.discountDate;
  const pending = removePayment.isPending || removeDiscount.isPending;
  const failure = removePayment.error ?? removeDiscount.error;
  const capital = Math.round((loan.planCapital + event.amount) * 100) / 100;
  const needsPlan = event.deleteNeedsPlan;
  const what = prepayment ? 'abono' : 'rebaja';
  const [draft, setDraft] = useState<PlanDraft | null>(() => {
    if (!needsPlan) return null;
    return loan.plan ? undoPlanDraft(loan.plan, capital) : emptyPlanDraft(loan.loanDate, true);
  });
  const [submitted, setSubmitted] = useState(false);
  const check = draft ? checkPlan(draft, capital, loan.loanDate) : { errors: NO_PLAN_ERRORS, request: null };

  const description = needsPlan
    ? `El plan anterior ya no sirve: después de este ${what} hubo pagos u otros cambios. Escribe el plan que queda con ${loanMoney.format(capital)} de capital; los pagos se conservan.`
    : event.deleteRemovesPlan
      ? `Sus ${loanMoney.format(event.amount)} vuelven a deberse y se quita el plan que definiste después, porque antes no tenías plan.`
      : `Sus ${loanMoney.format(event.amount)} vuelven a deberse. Si cambió el plan, vuelve el anterior.`;

  function remove() {
    setSubmitted(true);
    if (pending || (draft && !check.request)) return;
    const plan = check.request;
    const done = ({ loan: after }: { loan: Pick<LoanDetail, 'outstanding'> }) => {
      announce(
        `${prepayment ? 'Abono' : 'Rebaja'} de ${loanMoney.format(event.amount)} borrad${prepayment ? 'o' : 'a'}. Capital que debes: ${loanMoney.format(after.outstanding)}.`,
      );
      onClose();
    };
    if (prepayment) removePayment.mutate({ paymentId: target.payment.id, plan }, { onSuccess: done });
    else removeDiscount.mutate({ discountId: target.discount.id, plan }, { onSuccess: done });
  }

  return (
    <FormSheet title={prepayment ? '¿Borrar este abono?' : '¿Borrar esta rebaja?'} locked={pending} onClose={onClose}>
      <View style={[styles.summary, { backgroundColor: colors.track }]}>
        <Text style={{ color: colors.textMuted, fontSize: 13, flex: 1 }}>{`${prepayment ? 'Abono a capital' : 'Rebaja'} · ${shortDay(day)}`}</Text>
        <Text style={[styles.amount, { color: colors.text }]}>{loanMoney.format(event.amount)}</Text>
      </View>
      <Text style={{ color: colors.textMuted, fontSize: 14 }}>{`${description} El borrado queda en la Bitácora.`}</Text>
      {draft && (
        <PlanFields
          draft={draft}
          onChange={(next) => {
            removePayment.reset();
            removeDiscount.reset();
            setDraft(next);
          }}
          principal={capital}
          loanDate={loan.loanDate}
          errors={submitted ? check.errors : NO_PLAN_ERRORS}
          today={today}
          disabled={pending}
          withNone={false}
          {...(loan.plan ? { after: 'full' as const } : {})}
        />
      )}
      {failure && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          {failureOf(failure)}
        </Text>
      )}
      <Button title="Borrar" variant="destructive" loading={pending} onPress={remove} />
      <Button title="No" variant="outline" disabled={pending} onPress={onClose} />
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  summary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderRadius: radius.control, padding: 12 },
  amount: { fontSize: 15, fontWeight: '600' },
});
