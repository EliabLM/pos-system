import type { Purchase } from '@pos/dto-types';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { announce } from '@/features/expenses/notice';
import { typedAmount, typedDay } from '@/features/expenses/format';
import { failureOf } from '@/features/shift/failure';
import { parseAmount } from '@/features/shift/format';
import { parseDay } from '@/features/shift/parse-day';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { FormSheet, TextField } from './form-sheet';
import { FREQUENCIES, planErrors, planPreview, type PaymentPlanFrequency } from './payment-plan';
import { purchaseName } from './opening-balance';
import { purchaseMoney } from './purchase-payments';
import { purchaseDayOf } from './status';
import { useRemovePlan, useSetPlan } from './use-purchase-payables';

export function PlanSheet({ purchase, onClose }: { purchase: Purchase; onClose: () => void }) {
  const colors = useColors();
  const save = useSetPlan(purchase.id);
  const remove = useRemovePlan(purchase.id);
  const { plan } = purchase;
  const [frequency, setFrequency] = useState<PaymentPlanFrequency>(plan?.frequency ?? 'WEEKLY');
  const [installmentText, setInstallmentText] = useState(plan?.installmentAmount ? typedAmount.format(plan.installmentAmount) : '');
  const [dateText, setDateText] = useState(plan ? typedDay(plan.firstDate) : '');
  const [submitted, setSubmitted] = useState(false);

  const once = frequency === 'ONCE';
  const busy = save.isPending || remove.isPending;
  const installment = parseAmount(installmentText) ?? NaN;
  const firstDate = parseDay(dateText) ?? '';
  const draft = { frequency, installmentAmount: once ? null : installment, firstDate };
  const errors = planErrors(draft, purchase.balance);
  if (!firstDate && dateText.trim()) errors.firstDate = 'Escribe la fecha como DD/MM/AAAA.';
  const shown = (field: keyof typeof errors) => (submitted ? errors[field] : null);
  const preview = planPreview(draft, purchase.balance);

  function submit() {
    setSubmitted(true);
    if (Object.values(errors).some(Boolean) || busy) return;
    save.mutate(
      { frequency, firstDate, ...(once ? {} : { installmentAmount: installment }) },
      {
        onSuccess: () => {
          announce(plan ? 'Plan de pagos cambiado.' : 'Plan de pagos guardado.');
          onClose();
        },
      },
    );
  }

  const failure = save.error ?? remove.error;

  return (
    <FormSheet title="Plan de pagos" locked={busy} onClose={onClose}>
      <Text style={{ color: colors.textMuted, fontSize: 13 }}>
        Cubre el saldo de hoy: {purchaseMoney(purchase.balance)}
      </Text>
      {!once && (
        <TextField
          label="Valor de la cuota"
          required
          keyboardType="decimal-pad"
          placeholder="$ 0"
          editable={!busy}
          value={installmentText}
          onChangeText={setInstallmentText}
          error={shown('installmentAmount')}
        />
      )}
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.text }]}>Frecuencia</Text>
        <View accessibilityRole="radiogroup" accessibilityLabel="Frecuencia" style={[styles.segments, { backgroundColor: colors.track }]}>
          {FREQUENCIES.map((option) => {
            const selected = option.value === frequency;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="radio"
                accessibilityLabel={option.label}
                accessibilityState={{ checked: selected }}
                disabled={busy}
                onPress={() => setFrequency(option.value)}
                style={[styles.segment, selected && { backgroundColor: colors.card }]}>
                <Text style={[styles.segmentText, { color: selected ? colors.text : colors.textMuted }]}>{option.label}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={[styles.hint, { color: colors.textMuted }]}>
          {once
            ? 'Todo el saldo en una fecha.'
            : 'Quincenal son 15 días. Mensual conserva el día; si el mes no lo tiene, usa el último.'}
        </Text>
      </View>
      <TextField
        label={once ? 'Fecha de pago' : 'Primera fecha'}
        required
        keyboardType="numbers-and-punctuation"
        placeholder="DD/MM/AAAA"
        editable={!busy}
        value={dateText}
        onChangeText={setDateText}
        error={shown('firstDate')}
        hint={once ? undefined : 'Puede ser pasada, si el acuerdo ya empezó.'}
      />
      {preview.length > 0 && (
        <View testID="plan-preview" style={[styles.preview, { backgroundColor: colors.track }]}>
          <Text style={[styles.previewTitle, { color: colors.text }]}>
            {preview.length} {preview.length === 1 ? 'cuota' : 'cuotas'} · cubren {purchaseMoney(purchase.balance)}
          </Text>
          <Text style={{ color: colors.textMuted, fontSize: 13 }}>
            La última es lo que reste. Los pagos cubren las cuotas en orden.
          </Text>
          {preview.map((installmentRow, index) => (
            <View key={index} style={[styles.previewRow, { borderTopColor: colors.border }]}>
              <Text style={{ color: colors.text }}>{purchaseDayOf(installmentRow.dueDate)}</Text>
              <Text style={[styles.previewAmount, { color: colors.text }]}>{purchaseMoney(installmentRow.amount)}</Text>
            </View>
          ))}
        </View>
      )}
      {failure && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          {failureOf(failure)}
        </Text>
      )}
      <Button title={save.isPending ? 'Guardando...' : 'Guardar plan'} loading={save.isPending} disabled={busy} onPress={submit} />
      {plan && (
        <Button
          title="Quitar plan"
          variant="danger"
          loading={remove.isPending}
          disabled={busy}
          onPress={() =>
            remove.mutate(undefined, {
              onSuccess: () => {
                announce(`Plan de pagos quitado. ${purchase.kind === 'OPENING_BALANCE' ? purchaseName(purchase).subject : purchase.purchaseNumber} sigue sumando a lo que debes, sin vencer.`);
                onClose();
              },
            })
          }
        />
      )}
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '500' },
  segments: { flexDirection: 'row', borderRadius: radius.control, padding: 3 },
  segment: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radius.control },
  segmentText: { fontSize: 13, fontWeight: '500' },
  hint: { fontSize: 13 },
  preview: { borderRadius: radius.card, padding: 12, gap: 4 },
  previewTitle: { fontSize: 15, fontWeight: '600' },
  previewRow: { flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, paddingVertical: 8 },
  previewAmount: { fontWeight: '600' },
});
