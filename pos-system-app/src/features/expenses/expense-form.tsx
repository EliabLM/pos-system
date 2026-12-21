import type { Expense, UpdateExpenseRequest } from '@pos/dto-types';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { dayKey } from '@/features/audit/format';
import { OwnerOnly } from '@/features/audit/owner-only';
import { usePaymentMethods } from '@/features/sell/use-sell';
import { InDoubt } from '@/features/session/in-doubt';
import { useLeaveWarning } from '@/features/session/leave-warning';
import { failureOf } from '@/features/shift/failure';
import { parseAmount } from '@/features/shift/format';
import { parseDay } from '@/features/shift/parse-day';
import { Button } from '@/ui/button';
import { SelectField, type SelectOption } from '@/ui/select';
import { radius, useColors } from '@/ui/theme';
import { DeleteExpense } from './delete-expense';
import { MissingExpense } from './expense-detail-screen';
import { typedAmount, typedDay, WHOLE_BUSINESS } from './format';
import { announce } from './notice';
import {
  rereadExpenses,
  useExpense,
  useExpenseCategories,
  useExpenseStores,
  useRecordExpense,
  useUpdateExpense,
} from './use-expenses';

const NO_STORE_VALUE = '';

export function NewExpenseScreen() {
  return (
    <OwnerOnly>
      <NewExpense />
    </OwnerOnly>
  );
}

export function EditExpenseScreen() {
  return (
    <OwnerOnly>
      <FoundExpense />
    </OwnerOnly>
  );
}

function FoundExpense() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const found = useExpense(id);
  const [expense] = useState(found);
  return expense ? <EditExpense expense={expense} /> : <MissingExpense />;
}

function useExpenseFields(expense: Expense | null) {
  const today = dayKey(new Date());
  const [date, setDate] = useState(typedDay(expense?.expenseDate ?? today));
  const [amount, setAmount] = useState(expense ? typedAmount.format(expense.amount) : '');
  const [categoryId, setCategoryId] = useState(expense?.category.id ?? '');
  const [paymentMethodId, setPaymentMethodId] = useState(expense?.paymentMethod.id ?? '');
  const [storeId, setStoreId] = useState(expense?.store?.id ?? NO_STORE_VALUE);
  const [notes, setNotes] = useState(expense?.notes ?? '');
  const [submitted, setSubmitted] = useState(false);

  const day = parseDay(date);
  const money = parseAmount(amount);
  const errors = {
    date: !day
      ? date.trim()
        ? 'Escribe la fecha como DD/MM/AAAA'
        : 'Escoge la fecha del gasto'
      : day > today
        ? 'La fecha del gasto no puede ser futura'
        : null,
    amount: money === null || money <= 0 ? 'Escribe un monto mayor a 0' : null,
    categoryId: categoryId ? null : 'Escoge una categoría',
    paymentMethodId: paymentMethodId ? null : 'Escoge el medio de pago',
  };

  return {
    date,
    setDate,
    amount,
    setAmount,
    categoryId,
    setCategoryId,
    paymentMethodId,
    setPaymentMethodId,
    storeId,
    setStoreId,
    notes,
    setNotes,
    submitted,
    errors: submitted ? errors : { date: null, amount: null, categoryId: null, paymentMethodId: null },
    check() {
      setSubmitted(true);
      if (Object.values(errors).some(Boolean) || !day || money === null) return null;
      return {
        expenseDate: day,
        amount: money,
        categoryId,
        paymentMethodId,
        storeId: storeId || null,
        notes: notes.trim() || null,
      };
    },
  };
}

type Fields = ReturnType<typeof useExpenseFields>;

function NewExpense() {
  const fields = useExpenseFields(null);
  const record = useRecordExpense();
  useLeaveWarning(record.locked);

  useEffect(() => {
    if (!record.isSuccess) return;
    announce('Gasto registrado');
    router.back();
  }, [record.isSuccess]);

  function save() {
    const body = fields.check();
    if (body) record.mutate(body);
  }

  return (
    <Form
      intro="Lo que pagaste por operar tu negocio. No sale de la caja."
      expense={null}
      fields={fields}
      locked={record.locked}
      failure={record.error && `No se pudo registrar el gasto. ${failureOf(record.error)}.`}
      onEdit={() => record.reset()}>
      {record.inDoubt ? (
        <InDoubt
          write={record}
          review="los gastos"
          reread={rereadExpenses}
          onDiscarded={() => router.back()}
        />
      ) : (
        <Button
          title={record.isPending ? 'Guardando...' : 'Registrar gasto'}
          loading={record.isPending}
          onPress={save}
        />
      )}
    </Form>
  );
}

function changesOf(expense: Expense, next: NonNullable<ReturnType<Fields['check']>>): UpdateExpenseRequest {
  return {
    ...(next.expenseDate !== expense.expenseDate ? { expenseDate: next.expenseDate } : {}),
    ...(next.amount !== expense.amount ? { amount: next.amount } : {}),
    ...(next.categoryId !== expense.category.id ? { categoryId: next.categoryId } : {}),
    ...(next.paymentMethodId !== expense.paymentMethod.id ? { paymentMethodId: next.paymentMethodId } : {}),
    ...(next.storeId !== (expense.store?.id ?? null) ? { storeId: next.storeId } : {}),
    ...(next.notes !== expense.notes ? { notes: next.notes } : {}),
  };
}

function EditExpense({ expense }: { expense: Expense }) {
  const colors = useColors();
  const fields = useExpenseFields(expense);
  const update = useUpdateExpense(expense.id);
  const [deleting, setDeleting] = useState(false);

  function save() {
    const next = fields.check();
    if (!next) return;
    const changes = changesOf(expense, next);
    if (Object.keys(changes).length === 0) return router.back();
    update.mutate(changes, {
      onSuccess: () => {
        announce('Gasto actualizado');
        router.back();
      },
    });
  }

  return (
    <Form
      intro="Corrige lo que anotaste mal. El cambio queda en la Bitácora."
      expense={expense}
      fields={fields}
      locked={update.isPending}
      failure={update.error && `No se pudo guardar el gasto. ${failureOf(update.error)}.`}
      onEdit={() => update.reset()}>
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Borrar gasto"
          disabled={update.isPending}
          onPress={() => setDeleting(true)}
          style={[styles.trash, { borderColor: colors.destructive }]}>
          <SymbolView name={{ ios: 'trash', android: 'delete', web: 'delete' }} tintColor={colors.destructive} size={20} />
        </Pressable>
        <View style={styles.grow}>
          <Button
            title={update.isPending ? 'Guardando...' : 'Guardar cambios'}
            loading={update.isPending}
            onPress={save}
          />
        </View>
      </View>
      {deleting && <DeleteExpense expense={expense} onClose={() => setDeleting(false)} />}
    </Form>
  );
}

function withKept(options: SelectOption[], kept: SelectOption | null) {
  return !kept || options.some((option) => option.value === kept.value) ? options : [kept, ...options];
}

function Form({
  intro,
  expense,
  fields,
  locked,
  failure,
  onEdit,
  children,
}: {
  intro: string;
  expense: Expense | null;
  fields: Fields;
  locked: boolean;
  failure: string | null;
  onEdit: () => void;
  children: ReactNode;
}) {
  const colors = useColors();
  const categories = useExpenseCategories();
  const methods = usePaymentMethods();
  const stores = useExpenseStores();
  const { errors } = fields;
  const invalid = Object.values(errors).some(Boolean);

  const activeCategories = (categories.data ?? [])
    .filter((category) => category.isActive)
    .map((category) => ({ value: category.id, label: category.name }));
  const activeMethods = (methods.data ?? []).map((method) => ({ value: method.id, label: method.name }));
  const activeStores = (stores.data ?? [])
    .filter((store) => store.isActive)
    .map((store) => ({ value: store.id, label: store.name }));
  const keptInactive =
    categories.data !== undefined &&
    expense !== null &&
    fields.categoryId === expense.category.id &&
    !activeCategories.some((category) => category.value === expense.category.id);

  const edit =
    <Value,>(set: (value: Value) => void) =>
    (value: Value) => {
      onEdit();
      set(value);
    };

  const loadError = [categories, methods, stores].find((query) => query.error && !query.data);
  const inputStyle = (error: string | null) => [
    styles.input,
    { borderColor: error ? colors.destructive : colors.border, backgroundColor: colors.card, color: colors.text },
  ];
  const problem = (error: string | null) =>
    error && <Text style={[styles.hint, { color: colors.destructive }]}>{error}</Text>;
  const label = (text: string) => <Text style={[styles.label, { color: colors.text }]}>{text}</Text>;

  return (
    <SafeAreaView edges={['bottom']} style={[styles.fill, { backgroundColor: colors.page }]}>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={{ color: colors.textMuted }}>{intro}</Text>
          {failure && (
            <Text
              accessibilityRole="alert"
              style={[styles.banner, { borderColor: colors.destructive, color: colors.destructive }]}>
              {failure} Lo que escribiste sigue aquí.
            </Text>
          )}
          {invalid && (
            <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
              Revisa los campos marcados.
            </Text>
          )}
          {loadError?.error && (
            <>
              <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
                {failureOf(loadError.error)}
              </Text>
              <Button title="Reintentar" variant="outline" onPress={() => void loadError.refetch()} />
            </>
          )}

          <View style={styles.field}>
            {label('Fecha')}
            <TextInput
              accessibilityLabel="Fecha"
              keyboardType="numbers-and-punctuation"
              placeholder="DD/MM/AAAA"
              placeholderTextColor={colors.textMuted}
              editable={!locked}
              value={fields.date}
              onChangeText={edit(fields.setDate)}
              style={inputStyle(errors.date)}
            />
            {problem(errors.date)}
          </View>

          <View style={styles.field}>
            {label('Monto')}
            <TextInput
              accessibilityLabel="Monto"
              keyboardType="decimal-pad"
              placeholder="$ 0"
              placeholderTextColor={colors.textMuted}
              editable={!locked}
              value={fields.amount}
              onChangeText={edit(fields.setAmount)}
              style={inputStyle(errors.amount)}
            />
            {problem(errors.amount)}
            <Text style={[styles.hint, { color: colors.textMuted }]}>En pesos, con punto de miles: 65.000</Text>
          </View>

          <View style={styles.field}>
            <SelectField
              label="Categoría"
              placeholder="Escoge la categoría"
              footnote="Solo salen las categorías activas."
              value={fields.categoryId}
              onChange={edit(fields.setCategoryId)}
              disabled={locked}
              invalid={!!errors.categoryId}
              options={withKept(
                activeCategories,
                expense && { value: expense.category.id, label: expense.category.name },
              )}
            />
            {problem(errors.categoryId)}
            {keptInactive && (
              <Text style={[styles.banner, { borderColor: colors.warning, backgroundColor: colors.warning, color: colors.warningText }]}>
                Esta categoría está desactivada. El gasto la conserva mientras no la cambies.
              </Text>
            )}
          </View>

          <View style={styles.field}>
            <SelectField
              label="Medio de pago"
              placeholder="Escoge el medio de pago"
              value={fields.paymentMethodId}
              onChange={edit(fields.setPaymentMethodId)}
              disabled={locked}
              invalid={!!errors.paymentMethodId}
              options={withKept(
                activeMethods,
                expense && { value: expense.paymentMethod.id, label: expense.paymentMethod.name },
              )}
            />
            {problem(errors.paymentMethodId)}
          </View>

          <View style={styles.field}>
            <SelectField
              label="Tienda"
              value={fields.storeId}
              onChange={edit(fields.setStoreId)}
              disabled={locked}
              options={withKept(
                [{ value: NO_STORE_VALUE, label: WHOLE_BUSINESS }, ...activeStores],
                expense?.store ? { value: expense.store.id, label: expense.store.name } : null,
              )}
            />
            <Text style={[styles.hint, { color: colors.textMuted }]}>
              Déjalo en «Todo el negocio» si el gasto no es de una tienda.
            </Text>
          </View>

          <View style={styles.field}>
            {label('Nota (opcional)')}
            <TextInput
              accessibilityLabel="Nota (opcional)"
              multiline
              maxLength={500}
              placeholder="Por ejemplo, arriendo de diciembre"
              placeholderTextColor={colors.textMuted}
              editable={!locked}
              value={fields.notes}
              onChangeText={edit(fields.setNotes)}
              style={[inputStyle(null), styles.notes]}
            />
          </View>
        </ScrollView>
        <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.card }]}>
          <View style={styles.column}>{children}</View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, gap: 14, width: '100%', maxWidth: 480, alignSelf: 'center' },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '500' },
  input: { minHeight: 48, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12, fontSize: 16 },
  notes: { minHeight: 80, paddingVertical: 12, textAlignVertical: 'top' },
  hint: { fontSize: 13 },
  banner: { borderWidth: 1, borderRadius: radius.control, padding: 12, fontSize: 14, overflow: 'hidden' },
  footer: { borderTopWidth: 1, padding: 16 },
  column: { width: '100%', maxWidth: 448, alignSelf: 'center', gap: 8 },
  actions: { flexDirection: 'row', gap: 12 },
  trash: { width: 48, minHeight: 48, borderWidth: 1, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center' },
  grow: { flex: 1 },
});
