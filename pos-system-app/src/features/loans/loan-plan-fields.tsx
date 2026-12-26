import { Pressable, StyleSheet, Text, View } from 'react-native';

import { TextField } from '@/features/purchases/form-sheet';
import { radius, useColors } from '@/ui/theme';
import { loanMoney } from './loan-draft';
import {
  checkPlan,
  differsFromRate,
  FREQUENCY_HINTS,
  PLAN_FREQUENCIES,
  planPreview,
  planSummary,
  rateHint,
  stamp,
  typedInstallment,
  withCount,
  withFrequency,
  withKind,
  withRate,
  withRateInstallment,
  type PlanDraft,
  type PlanErrors,
} from './loan-plan-draft';

export function Choice({
  checked,
  title,
  hint,
  disabled,
  onSelect,
}: {
  checked: boolean;
  title: string;
  hint: string;
  disabled: boolean;
  onSelect: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={title}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={onSelect}
      style={[
        styles.choice,
        { borderColor: checked ? colors.primary : colors.border, backgroundColor: checked ? colors.accentSoft : colors.card },
      ]}>
      <View style={[styles.dot, { borderColor: checked ? colors.primary : colors.textMuted }]}>
        {checked && <View style={[styles.dotFill, { backgroundColor: colors.primary }]} />}
      </View>
      <View style={styles.choiceText}>
        <Text style={[styles.choiceTitle, { color: colors.text }]}>{title}</Text>
        <Text style={[styles.hint, { color: colors.textMuted }]}>{hint}</Text>
      </View>
    </Pressable>
  );
}

interface Props {
  draft: PlanDraft;
  onChange: (draft: PlanDraft) => void;
  principal: number | null;
  loanDate: string | null;
  errors: PlanErrors;
  today: string;
  disabled: boolean;
  withNone: boolean;
  after?: 'full' | 'short';
}

export function PlanFields({ draft, onChange, principal, loanDate, errors, today, disabled, withNone, after }: Props) {
  const adjusting = after !== undefined;
  const short = after === 'short';
  const colors = useColors();
  const interestOnly = draft.kind === 'INTEREST_ONLY';
  const preview = planPreview(draft, principal);
  const summary = planSummary(draft, principal, today);
  const below = !!checkPlan(draft, principal, loanDate).errors.installments?.startsWith('Con estas cuotas devuelves menos');
  const hint = rateHint(draft, principal);
  const manual = differsFromRate(draft, principal);
  const owed = principal !== null && principal > 0 ? principal : 0;

  return (
    <View style={styles.group}>
      {!adjusting && (
      <View style={styles.group} accessibilityRole="radiogroup" accessibilityLabel="Plan de cuotas">
        <Choice
          checked={draft.enabled && !interestOnly}
          title="Cuotas iguales"
          hint="Mismo valor cada vez."
          disabled={disabled}
          onSelect={() => onChange(withKind({ ...draft, enabled: true }, 'EQUAL', principal))}
        />
        <Choice
          checked={draft.enabled && interestOnly}
          title="Solo intereses"
          hint="El capital completo al final."
          disabled={disabled}
          onSelect={() => onChange(withKind({ ...draft, enabled: true }, 'INTEREST_ONLY', principal))}
        />
        {withNone && (
          <Choice
            checked={!draft.enabled}
            title="Sin plan"
            hint="Pagas cuando puedas. Nunca sale vencido."
            disabled={disabled}
            onSelect={() => onChange({ ...draft, enabled: false })}
          />
        )}
      </View>
      )}

      {!draft.enabled ? (
        <View style={[styles.box, { borderColor: colors.border, backgroundColor: colors.card }]}>
          <Text style={[styles.boxTitle, { color: colors.text }]}>{`Debes ${loanMoney.format(owed)}`}</Text>
          <Text style={[styles.hint, { color: colors.textMuted }]}>
            Sin intereses y sin fechas. Puedes ponerle un plan después.
          </Text>
        </View>
      ) : (
        <>
          {!short && (
          <View style={styles.group}>
            <Text style={[styles.label, { color: colors.text }]}>Frecuencia</Text>
            <View accessibilityRole="radiogroup" accessibilityLabel="Frecuencia" style={[styles.segments, { backgroundColor: colors.track }]}>
              {PLAN_FREQUENCIES.map((option) => {
                const active = draft.frequency === option.value;
                return (
                  <Pressable
                    key={option.value}
                    accessibilityRole="radio"
                    accessibilityLabel={option.label}
                    accessibilityState={{ checked: active, disabled }}
                    disabled={disabled}
                    onPress={() => onChange(withFrequency(draft, option.value, loanDate, principal))}
                    style={[styles.segment, active && { backgroundColor: colors.card }]}>
                    <Text style={{ color: active ? colors.text : colors.textMuted, fontWeight: active ? '600' : '400' }}>
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={[styles.hint, { color: colors.textMuted }]}>{FREQUENCY_HINTS[draft.frequency]}</Text>
          </View>
          )}

          {interestOnly ? (
            <>
              <TextField
                label="Intereses por cuota"
                required
                keyboardType="decimal-pad"
                placeholder="$ 0"
                editable={!disabled}
                value={draft.installmentAmount}
                onChangeText={(text) => onChange(typedInstallment(draft, text))}
                error={errors.installmentAmount}
                hint={adjusting ? undefined : (hint ?? undefined)}
              />
              {manual && !adjusting && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Usar la tasa"
                  disabled={disabled}
                  onPress={() => onChange(withRateInstallment(draft, principal))}
                  style={styles.link}>
                  <Text style={{ color: colors.primary }}>Usar la calculada con la tasa</Text>
                </Pressable>
              )}
              <View style={styles.pair}>
                {!short && (
                  <View style={styles.half}>
                    <TextField
                      label="Primera fecha"
                      required
                      keyboardType="numbers-and-punctuation"
                      placeholder="DD/MM/AAAA"
                      editable={!disabled}
                      value={draft.firstDate}
                      onChangeText={(firstDate) => onChange({ ...draft, firstDate })}
                      error={errors.firstDate}
                    />
                  </View>
                )}
                <View style={styles.half}>
                  <TextField
                    label="Fecha final"
                    required
                    keyboardType="numbers-and-punctuation"
                    placeholder="DD/MM/AAAA"
                    editable={!disabled}
                    value={draft.finalDate}
                    onChangeText={(finalDate) => onChange({ ...draft, finalDate })}
                    error={errors.finalDate}
                    hint="Ese día pagas también el capital."
                  />
                </View>
              </View>
              {!adjusting && (
                <TextField
                  label="Tasa mensual (opcional)"
                  keyboardType="decimal-pad"
                  placeholder="—"
                  editable={!disabled}
                  value={draft.monthlyRate}
                  onChangeText={(text) => onChange(withRate(draft, text, principal))}
                  error={errors.monthlyRate}
                  hint="Calcula los intereses. Es solo un dato."
                />
              )}
            </>
          ) : (
            <>
              <View style={styles.pair}>
                <View style={styles.half}>
                  <TextField
                    label="Cuotas"
                    required
                    keyboardType="numbers-and-punctuation"
                    placeholder="12"
                    editable={!disabled}
                    value={draft.installments}
                    onChangeText={(text) => onChange(withCount(draft, text, principal))}
                    error={errors.installments}
                  />
                </View>
                <View style={styles.half}>
                  {adjusting ? (
                    <TextField
                      label="Valor"
                      required
                      keyboardType="decimal-pad"
                      placeholder="$ 0"
                      editable={!disabled}
                      value={draft.installmentAmount}
                      onChangeText={(text) => onChange(typedInstallment(draft, text))}
                      error={errors.installmentAmount}
                    />
                  ) : (
                    <TextField
                      label="Tasa mensual"
                      keyboardType="decimal-pad"
                      placeholder="—"
                      editable={!disabled}
                      value={draft.monthlyRate}
                      onChangeText={(text) => onChange(withRate(draft, text, principal))}
                      error={errors.monthlyRate}
                      hint="Opcional. Calcula la cuota."
                    />
                  )}
                </View>
              </View>
              {!adjusting && (
                <>
                  <TextField
                    label="Valor de la cuota"
                    required
                    keyboardType="decimal-pad"
                    placeholder="$ 0"
                    editable={!disabled}
                    value={draft.installmentAmount}
                    onChangeText={(text) => onChange(typedInstallment(draft, text))}
                    error={errors.installmentAmount}
                    hint={hint ?? undefined}
                  />
                  {manual && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Usar la tasa"
                      disabled={disabled}
                      onPress={() => onChange(withRateInstallment(draft, principal))}
                      style={styles.link}>
                      <Text style={{ color: colors.primary }}>Usar la calculada con la tasa</Text>
                    </Pressable>
                  )}
                </>
              )}
              {!short && (
                <TextField
                  label="Primera fecha"
                  required
                  keyboardType="numbers-and-punctuation"
                  placeholder="DD/MM/AAAA"
                  editable={!disabled}
                  value={draft.firstDate}
                  onChangeText={(firstDate) => onChange({ ...draft, firstDate })}
                  error={errors.firstDate}
                />
              )}
            </>
          )}

          {preview && (
            <View
              accessibilityLabel="Total del plan"
              style={[
                styles.box,
                {
                  borderColor: below ? colors.destructive : colors.border,
                  backgroundColor: below ? colors.destructiveSoft : colors.card,
                },
              ]}>
              <Text style={[styles.boxTitle, { color: below ? colors.destructive : colors.text }]}>
                {`Devuelves ${loanMoney.format(preview.total)}${adjusting ? ' más' : ''}`}
              </Text>
              <Text style={[styles.hint, { color: colors.textMuted }]}>
                {below
                  ? `Es menos que el capital de ${loanMoney.format(owed)}. Revisa el número de cuotas o el valor.`
                  : adjusting
                    ? `Hasta el ${stamp(preview.lastDate, today)} · ${loanMoney.format(preview.interest)} de intereses.`
                    : summary}
              </Text>
            </View>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 10 },
  label: { fontSize: 14, fontWeight: '500' },
  hint: { fontSize: 13 },
  pair: { flexDirection: 'row', gap: 12 },
  half: { flex: 1 },
  link: { minHeight: 44, justifyContent: 'center' },
  box: { borderWidth: 1, borderRadius: radius.card, padding: 14, gap: 2 },
  boxTitle: { fontSize: 18, fontWeight: '700' },
  segments: { flexDirection: 'row', borderRadius: radius.control, padding: 3 },
  segment: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radius.control },
  choice: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, borderWidth: 1, borderRadius: radius.card, padding: 12 },
  choiceText: { flex: 1, gap: 2 },
  choiceTitle: { fontSize: 15, fontWeight: '600' },
  dot: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  dotFill: { width: 10, height: 10, borderRadius: 5 },
});
