import type { LoanDetail } from '@pos/dto-types';
import { useState } from 'react';
import { Text } from 'react-native';

import { dayKey } from '@/features/audit/format';
import { announce } from '@/features/expenses/notice';
import { Aside, FormSheet } from '@/features/purchases/form-sheet';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { useColors } from '@/ui/theme';
import { PlanFields } from './loan-plan-fields';
import { checkPlan, emptyPlanDraft, NO_PLAN_ERRORS, planDraftOf, type PlanDraft } from './loan-plan-draft';
import { useRemoveLoanPlan, useSetLoanPlan } from './use-loans';

export function LoanPlanSheet({ loan, onClose }: { loan: LoanDetail; onClose: () => void }) {
  const colors = useColors();
  const today = dayKey(new Date());
  const editing = loan.plan !== null;
  const set = useSetLoanPlan(loan.id);
  const remove = useRemoveLoanPlan(loan.id);
  const locked = set.isPending || remove.isPending;
  const [draft, setDraft] = useState<PlanDraft>(() => (loan.plan ? planDraftOf(loan.plan) : emptyPlanDraft(loan.loanDate, true)));
  const [submitted, setSubmitted] = useState(false);
  const { errors, request } = checkPlan(draft, loan.planCapital, loan.loanDate);
  const failure = set.error ?? remove.error;

  function save() {
    setSubmitted(true);
    if (!request || locked) return;
    set.mutate(request, {
      onSuccess: () => {
        announce(editing ? 'Plan corregido. Tus pagos siguen ahí.' : 'Plan de cuotas guardado');
        onClose();
      },
    });
  }

  function drop() {
    if (locked) return;
    remove.mutate(undefined, {
      onSuccess: () => {
        announce('Plan quitado. Tus pagos siguen ahí y el préstamo nunca sale vencido.');
        onClose();
      },
    });
  }

  return (
    <FormSheet title={editing ? 'Corregir plan' : 'Definir plan de cuotas'} locked={locked} onClose={onClose}>
      <Text style={{ color: colors.textMuted }}>
        {editing
          ? `${loan.lender} · corrige lo que anotaste mal. Los pagos se conservan.`
          : `${loan.lender} · los pagos que ya hiciste cubren las primeras cuotas.`}
      </Text>
      <PlanFields
        draft={draft}
        onChange={(next) => {
          set.reset();
          remove.reset();
          setDraft(next);
        }}
        principal={loan.planCapital}
        loanDate={loan.loanDate}
        errors={submitted ? errors : NO_PLAN_ERRORS}
        today={today}
        disabled={locked}
        withNone={false}
      />
      <Aside>El cambio queda en la Bitácora con el plan anterior y el nuevo.</Aside>
      {failure && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          {failureOf(failure)}
        </Text>
      )}
      <Button title={set.isPending ? 'Guardando...' : 'Guardar plan'} loading={set.isPending} onPress={save} />
      {editing && <Button title="Quitar plan" variant="danger" disabled={locked} onPress={drop} />}
    </FormSheet>
  );
}
