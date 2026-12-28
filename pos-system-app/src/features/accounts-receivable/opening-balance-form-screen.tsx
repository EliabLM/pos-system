import type { CustomerOpeningBalance } from '@pos/dto-types';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { dayKey } from '@/features/audit/format';
import { announce } from '@/features/expenses/notice';
import { typedAmount, typedDay } from '@/features/expenses/format';
import { useSettled } from '@/features/products/use-products';
import { Aside, TextField } from '@/features/purchases/form-sheet';
import { useKnownRole } from '@/features/session/app-session';
import { useLeaveWarning } from '@/features/session/leave-warning';
import { failureOf } from '@/features/shift/failure';
import { parseAmount } from '@/features/shift/format';
import { parseDay } from '@/features/shift/parse-day';
import { useStores } from '@/features/sales/use-sales';
import { Button } from '@/ui/button';
import { SelectField } from '@/ui/select';
import { radius, useColors } from '@/ui/theme';
import { customerName } from './figures';
import {
  changedBalance,
  createdText,
  dueDateHint,
  hasErrors,
  newCustomerBody,
  openingBalanceErrors,
  OPENING_BALANCE_NOTICE,
  type NewCustomerDraft,
} from './opening-balance';
import { useOpeningBalance } from './use-accounts-receivable';
import { useCreateOpeningBalance, useCustomerLookup, useUpdateOpeningBalance } from './use-opening-balance';

const NO_ANSWER = 'No sabemos si quedó guardado. Se cortó la conexión. Reintenta: si ya estaba, no se anota dos veces.';

interface Picked {
  id: string;
  name: string;
}

export function NewOpeningBalanceScreen() {
  return <Form />;
}

export function EditOpeningBalanceScreen() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const balance = useOpeningBalance(id);
  if (!balance.data) {
    return (
      <View style={[styles.fill, styles.center, { backgroundColor: colors.page }]}>
        {balance.isError ? (
          <View style={styles.message}>
            <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
              {failureOf(balance.error)}
            </Text>
            <Button title="Reintentar" loading={balance.isFetching} onPress={() => void balance.refetch()} />
          </View>
        ) : (
          <ActivityIndicator accessibilityLabel="Cargando el saldo inicial" color={colors.primary} />
        )}
      </View>
    );
  }
  return <Form balance={balance.data} />;
}

const close = () => (router.canGoBack() ? router.back() : router.replace('/accounts-receivable'));

function Form({ balance: live }: { balance?: CustomerOpeningBalance }) {
  const [balance] = useState(live);
  const colors = useColors();
  const owner = useKnownRole() === 'OWNER';
  const today = dayKey(new Date());
  const create = useCreateOpeningBalance();
  const update = useUpdateOpeningBalance(balance?.id ?? '');
  const stores = useStores(owner);
  const locked = create.locked || update.isPending;
  const allowLeaving = useLeaveWarning(create.locked || update.isPending);

  const [picked, setPicked] = useState<Picked | null>(balance ? { id: balance.customer.id, name: customerName(balance.customer) } : null);
  const [newCustomer, setNewCustomer] = useState<NewCustomerDraft | null>(null);
  const [storeChoice, setStoreChoice] = useState(balance?.store.id ?? '');
  const [amountText, setAmountText] = useState(balance ? typedAmount.format(balance.amount) : '');
  const [dateText, setDateText] = useState(balance ? typedDay(balance.dueDate) : '');
  const [notes, setNotes] = useState(balance?.notes ?? '');
  const [submitted, setSubmitted] = useState(false);

  const onlyStore = stores.data?.length === 1 ? stores.data[0]?.id : undefined;
  const storeId = storeChoice || onlyStore || '';
  const amount = parseAmount(amountText) ?? NaN;
  const dueDate = parseDay(dateText) ?? '';
  const errors = openingBalanceErrors({ customerId: picked?.id ?? null, newCustomer, storeId, amount, dueDate });
  if (!dueDate && dateText.trim()) errors.dueDate = 'Escribe la fecha como DD/MM/AAAA.';
  const shown = (error: string | null) => (submitted ? error : null);
  const write = balance ? update : create;

  const edit =
    <Value,>(set: (value: Value) => void) =>
    (value: Value) => {
      if (locked) return;
      write.reset();
      set(value);
    };

  const saved = (created: CustomerOpeningBalance) => {
    announce(createdText(created));
    router.replace({ pathname: '/accounts-receivable/[target]', params: { target: created.customer.id } });
  };

  function submit() {
    setSubmitted(true);
    if (locked || hasErrors(errors)) return;
    const notesValue = notes.trim() || null;
    if (balance) {
      const changes = changedBalance(balance, { customerId: picked?.id ?? '', storeId, amount, dueDate, notes });
      if (Object.keys(changes).length === 0) return close();
      update.mutate(changes, {
        onSuccess: () => {
          announce('Saldo inicial actualizado.');
          allowLeaving();
          close();
        },
      });
      return;
    }
    const customer = newCustomer ? newCustomerBody(newCustomer) : null;
    create.mutate({ ...(customer ? { customer } : { customerId: picked?.id ?? '' }), storeId, amount, dueDate, notes: notesValue }, { onSuccess: saved });
  }

  const failure = write.isError ? (create.inDoubt ? NO_ANSWER : failureOf(write.error)) : null;
  const title = balance ? 'Editar saldo inicial' : 'Anotar saldo inicial';
  const action = balance ? 'Guardar cambios' : newCustomer ? 'Crear cliente y guardar' : 'Guardar';
  const pending = write.isPending;

  return (
    <SafeAreaView edges={['bottom']} style={[styles.fill, { backgroundColor: colors.page }]}>
      <Stack.Screen
        options={{
          title,
          headerBackVisible: false,
          headerLeft: () => (
            <Pressable accessibilityRole="button" accessibilityLabel="Cancelar" disabled={pending} hitSlop={8} onPress={close}>
              <Text style={{ color: colors.primary, fontSize: 16 }}>Cancelar</Text>
            </Pressable>
          ),
        }}
      />
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={{ color: colors.textMuted }}>Lo que un cliente ya debía antes de usar POS Ágil.</Text>
          {failure && (
            <View style={[styles.banner, { backgroundColor: create.inDoubt ? colors.warning : colors.destructiveWash, borderColor: create.inDoubt ? colors.warning : colors.destructive }]}>
              <Text accessibilityRole="alert" style={[styles.bannerText, { color: create.inDoubt ? colors.warningText : colors.down }]}>
                {failure}
              </Text>
            </View>
          )}

          {newCustomer ? (
            <NewCustomerFields
              draft={newCustomer}
              locked={locked}
              error={shown(errors.name)}
              onChange={edit(setNewCustomer)}
              onCancel={() => edit(setNewCustomer)(null)}
            />
          ) : (
            <CustomerField
              picked={picked}
              locked={locked}
              error={shown(errors.customer)}
              onPick={edit(setPicked)}
              onCreate={(name) => {
                edit(setPicked)(null);
                setNewCustomer({ name, document: '', phone: '' });
              }}
              canCreate={!balance}
            />
          )}

          {stores.isError && (
            <View style={styles.message}>
              <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
                {failureOf(stores.error)}
              </Text>
              <Button title="Reintentar" variant="outline" loading={stores.isFetching} onPress={() => void stores.refetch()} />
            </View>
          )}
          <SelectField
            label="Tienda"
            required
            placeholder="Escoge una tienda"
            disabled={locked}
            invalid={shown(errors.store) !== null}
            options={(stores.data ?? []).map((store) => ({ value: store.id, label: store.name }))}
            value={storeId}
            onChange={edit(setStoreChoice)}
          />
          {shown(errors.store) && (
            <Text accessibilityRole="alert" style={[styles.hint, { color: colors.destructive }]}>
              {errors.store}
            </Text>
          )}
          <TextField
            label="Monto"
            required
            keyboardType="decimal-pad"
            placeholder="$ 0"
            editable={!locked}
            value={amountText}
            onChangeText={edit(setAmountText)}
            error={shown(errors.amount)}
            hint="Lo que debe hoy."
          />
          <TextField
            label="Vence"
            required
            keyboardType="numbers-and-punctuation"
            placeholder="DD/MM/AAAA"
            editable={!locked}
            value={dateText}
            onChangeText={edit(setDateText)}
            error={shown(errors.dueDate)}
            hint={dueDateHint(dueDate, today)}
          />
          <TextField label="Nota (opcional)" maxLength={500} editable={!locked} value={notes} onChangeText={edit(setNotes)} error={null} />
          <Aside>{OPENING_BALANCE_NOTICE}</Aside>
        </ScrollView>
        <View style={[styles.footer, { backgroundColor: colors.card, borderTopColor: colors.border }]}>
          {!balance && create.inDoubt ? (
            <Button title="Reintentar" loading={pending} onPress={() => create.retry({ onSuccess: saved })} />
          ) : (
            <Button title={pending ? 'Guardando...' : action} accessibilityLabel={action} loading={pending} onPress={submit} />
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function CustomerField({
  picked,
  locked,
  error,
  canCreate,
  onPick,
  onCreate,
}: {
  picked: Picked | null;
  locked: boolean;
  error: string | null;
  canCreate: boolean;
  onPick: (customer: Picked | null) => void;
  onCreate: (name: string) => void;
}) {
  const colors = useColors();
  const [text, setText] = useState(picked?.name ?? '');
  const search = useSettled(text.trim());
  const searching = search !== '' && search !== picked?.name && text.trim() === search;
  const found = useCustomerLookup(searching ? search : '');

  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.text }]}>
        Cliente<Text style={{ color: colors.destructive }}> *</Text>
      </Text>
      <View>
        <TextInput
          accessibilityLabel="Cliente"
          autoCorrect={false}
          editable={!locked}
          maxLength={100}
          placeholder="Busca por nombre, documento o teléfono"
          placeholderTextColor={colors.textMuted}
          value={text}
          onChangeText={(next) => {
            setText(next);
            if (picked) onPick(null);
          }}
          style={[styles.input, { borderColor: error ? colors.destructive : colors.border, backgroundColor: colors.card, color: colors.text }]}
        />
        <View style={styles.glass} pointerEvents="none">
          <SymbolView name={{ ios: 'magnifyingglass', android: 'search' }} tintColor={colors.textMuted} size={16} />
        </View>
      </View>
      {error && (
        <Text accessibilityRole="alert" style={[styles.hint, { color: colors.destructive }]}>
          {error}
        </Text>
      )}
      {searching && found.isError && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          No pude buscar clientes. Revisa tu conexión.
        </Text>
      )}
      {searching && found.data && (
        <View style={[styles.results, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {found.data.length === 0 && <Text style={[styles.empty, { color: colors.textMuted }]}>Ningún cliente se llama así.</Text>}
          {found.data.map((customer) => {
            const name = customerName(customer);
            const detail = [customer.document ? [customer.documentType, customer.document].filter(Boolean).join(' ') : null, customer.phone].filter(Boolean).join(' · ');
            return (
              <Pressable
                key={customer.id}
                accessibilityRole="button"
                accessibilityLabel={`Elegir ${name}`}
                onPress={() => {
                  onPick({ id: customer.id, name });
                  setText(name);
                }}
                style={[styles.option, { borderTopColor: colors.border }]}>
                <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }}>
                  {name}
                  {!customer.isActive && <Text style={{ color: colors.textMuted, fontWeight: '400' }}> · Desactivado</Text>}
                </Text>
                {detail !== '' && <Text style={{ color: colors.textMuted, fontSize: 13 }}>{detail}</Text>}
              </Pressable>
            );
          })}
          {canCreate && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Crear cliente «${text.trim()}»`}
              onPress={() => onCreate(text.trim())}
              style={[styles.option, styles.create, { borderTopColor: colors.border }]}>
              <Text style={{ color: colors.text, fontSize: 18 }}>+</Text>
              <Text style={{ color: colors.text, fontSize: 15 }}>Crear cliente «{text.trim()}»</Text>
            </Pressable>
          )}
        </View>
      )}
      {searching && found.isPending && <ActivityIndicator accessibilityLabel="Buscando clientes" color={colors.primary} />}
    </View>
  );
}

function NewCustomerFields({
  draft,
  locked,
  error,
  onChange,
  onCancel,
}: {
  draft: NewCustomerDraft;
  locked: boolean;
  error: string | null;
  onChange: (draft: NewCustomerDraft) => void;
  onCancel: () => void;
}) {
  const colors = useColors();
  return (
    <View style={[styles.newCustomer, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.newHeader}>
        <Text accessibilityRole="header" style={[styles.newTitle, { color: colors.text }]}>
          Cliente nuevo
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Buscar otro" disabled={locked} hitSlop={8} onPress={onCancel}>
          <Text style={{ color: colors.primary }}>Buscar otro</Text>
        </Pressable>
      </View>
      <TextField label="Nombre" required maxLength={255} editable={!locked} value={draft.name} onChangeText={(name) => onChange({ ...draft, name })} error={error} />
      <TextField
        label="Documento (opcional)"
        maxLength={60}
        placeholder="CC 1.143.880.214"
        editable={!locked}
        value={draft.document}
        onChangeText={(document) => onChange({ ...draft, document })}
        error={null}
      />
      <TextField
        label="Celular (opcional)"
        maxLength={30}
        editable={!locked}
        value={draft.phone}
        onChangeText={(phone) => onChange({ ...draft, phone })}
        error={null}
        hint="Para cobrarle por WhatsApp."
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  message: { padding: 16, gap: 12 },
  content: { padding: 16, gap: 14, width: '100%', maxWidth: 432, alignSelf: 'center' },
  banner: { borderWidth: 1, borderRadius: radius.card, padding: 14 },
  bannerText: { fontSize: 15 },
  footer: { borderTopWidth: 1, padding: 16 },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '500' },
  input: { minHeight: 48, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12, paddingRight: 40, fontSize: 16 },
  glass: { position: 'absolute', right: 14, top: 0, bottom: 0, justifyContent: 'center' },
  hint: { fontSize: 13 },
  results: { borderWidth: 1, borderRadius: radius.card, overflow: 'hidden' },
  empty: { padding: 12, fontSize: 14 },
  option: { borderTopWidth: 1, padding: 12, gap: 2 },
  create: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  newCustomer: { borderWidth: 1, borderRadius: radius.card, padding: 14, gap: 12 },
  newHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  newTitle: { fontSize: 17, fontWeight: '700' },
});
