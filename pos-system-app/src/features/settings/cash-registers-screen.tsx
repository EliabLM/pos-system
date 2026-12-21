import { ApiClientError } from '@pos/api-client';
import type { CashRegister } from '@pos/dto-types';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { announce, Notice } from '@/features/expenses/notice';
import { Sheet } from '@/features/products/sheet';
import { useKnownRole } from '@/features/session/app-session';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { stores } from './stores';
import { useCashRegisters, useCreateRegister, useUpdateRegister } from './use-cash-registers';
import { useCatalogItems } from './use-catalog';

const MAX_LENGTH = 255;
const NAME_REQUIRED = 'Escribe el nombre de la caja';

const messageOf = (error: Error) =>
  error instanceof ApiClientError && error.status === 409 ? error.message : failureOf(error);

interface Group {
  id: string;
  name: string;
  registers: CashRegister[];
}

function groupByStore(known: readonly { id: string; name: string }[], registers: readonly CashRegister[]) {
  const groups = new Map<string, Group>(known.map(({ id, name }) => [id, { id, name, registers: [] }]));
  for (const register of registers) {
    const group = groups.get(register.storeId) ?? { id: register.storeId, name: register.storeName, registers: [] };
    group.registers.push(register);
    groups.set(group.id, group);
  }
  return [...groups.values()];
}

export function CashRegistersScreen() {
  const colors = useColors();
  const owner = useKnownRole() === 'OWNER';
  const registers = useCashRegisters();
  const storeList = useCatalogItems(stores);
  const reads = owner ? [registers, storeList] : [registers];
  const failed = reads.find((read) => read.isError);
  const loading = !failed && reads.some((read) => read.isPending);
  const ready = reads.every((read) => read.data);
  const groups = ready ? groupByStore(owner ? (storeList.data ?? []) : [], registers.data ?? []) : [];
  const reread = () => reads.forEach((read) => void read.refetch());
  const [editing, setEditing] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const menuRegister = registers.data?.find((register) => register.id === menu);

  return (
    <View style={[styles.fill, { backgroundColor: colors.page }]}>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl refreshing={reads.some((read) => read.isRefetching)} onRefresh={reread} />
          }>
          <Text style={[styles.small, { color: colors.textMuted }]}>
            {owner
              ? 'Puntos de cobro de cada tienda. Toda tienda nace con su Caja principal.'
              : 'Cajas de tu tienda asignada.'}
          </Text>
          {failed?.error && (
            <View style={[styles.card, styles.failure, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.heading, { color: colors.text }]}>No se pudieron cargar las cajas</Text>
              <Text accessibilityRole="alert" style={[styles.centered, { color: colors.textMuted }]}>
                {failureOf(failed.error)}
              </Text>
              <Button
                title="Reintentar"
                variant="outline"
                loading={reads.some((read) => read.isFetching)}
                onPress={reread}
              />
            </View>
          )}
          {loading && <ActivityIndicator color={colors.primary} />}
          {ready && groups.length === 0 && (
            <Text style={{ color: colors.textMuted }}>Todavía no hay cajas para mostrar.</Text>
          )}
          {groups.map((group) => (
            <StoreCard
              key={group.id}
              group={group}
              owner={owner}
              editing={editing}
              onEdited={() => setEditing(null)}
              onMenu={setMenu}
            />
          ))}
        </ScrollView>
      </KeyboardAvoidingView>
      {menuRegister && (
        <Actions
          register={menuRegister}
          onClose={() => setMenu(null)}
          onRename={() => {
            setEditing(menuRegister.id);
            setMenu(null);
          }}
        />
      )}
      <Notice />
    </View>
  );
}

interface StoreCardProps {
  group: Group;
  owner: boolean;
  editing: string | null;
  onEdited: () => void;
  onMenu: (id: string) => void;
}

function StoreCard({ group, owner, editing, onEdited, onMenu }: StoreCardProps) {
  const colors = useColors();
  const count = group.registers.length;

  return (
    <View
      accessibilityLabel={`Cajas de ${group.name}`}
      style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.title}>
        <SymbolView name={{ ios: 'banknote', android: 'payments', web: 'payments' }} tintColor={colors.textMuted} size={18} />
        <Text accessibilityRole="header" style={[styles.heading, styles.grow, { color: colors.text }]}>
          {group.name}
        </Text>
        <Text style={[styles.small, { color: colors.textMuted }]}>{count === 1 ? '1 caja' : `${count} cajas`}</Text>
      </View>
      {count === 0 && (
        <Text style={[styles.row, styles.empty, { borderTopColor: colors.border, color: colors.textMuted }]}>
          Esta tienda no tiene cajas.
        </Text>
      )}
      {group.registers.map((register) =>
        editing === register.id ? (
          <Rename key={register.id} register={register} onDone={onEdited} />
        ) : (
          <Row key={register.id} register={register} owner={owner} onMenu={onMenu} />
        ),
      )}
      {owner && <NewRegister store={group} />}
    </View>
  );
}

function Row({ register, owner, onMenu }: { register: CashRegister; owner: boolean; onMenu: (id: string) => void }) {
  const colors = useColors();
  const state = register.isActive ? 'Activa' : 'Inactiva';

  return (
    <View style={[styles.row, { borderTopColor: colors.border }]}>
      <View accessible accessibilityLabel={`${register.name}, ${state}`} style={styles.details}>
        <Text style={[styles.name, { color: register.isActive ? colors.text : colors.textMuted }]}>{register.name}</Text>
        <Text
          style={[
            styles.badge,
            register.isActive
              ? { color: colors.successText, backgroundColor: colors.accentSoft }
              : { color: colors.text, backgroundColor: colors.page },
          ]}>
          {state}
        </Text>
      </View>
      {owner && (
        <IconButton
          label={`Acciones de ${register.name}`}
          name={{ ios: 'ellipsis', android: 'more_horiz', web: 'more_horiz' }}
          color={colors.textMuted}
          onPress={() => onMenu(register.id)}
        />
      )}
    </View>
  );
}

function IconButton(props: {
  label: string;
  name: SymbolViewProps['name'];
  color: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: props.disabled ?? false }}
      disabled={props.disabled}
      onPress={props.onPress}
      style={styles.icon}>
      <SymbolView name={props.name} tintColor={props.color} size={20} />
    </Pressable>
  );
}

function Rename({ register, onDone }: { register: CashRegister; onDone: () => void }) {
  const colors = useColors();
  const update = useUpdateRegister(register.id);
  const field = useName(register.name, update);

  function save() {
    const name = field.check();
    if (!name || update.isPending) return;
    update.mutate(
      { name },
      {
        onSuccess: () => {
          announce('Caja renombrada');
          onDone();
        },
      },
    );
  }

  return (
    <View style={[styles.block, { borderTopColor: colors.border }]}>
      <View style={styles.inline}>
        <NameInput label={`Nuevo nombre para ${register.name}`} field={field} pending={update.isPending} onSubmit={save} autoFocus />
        <IconButton
          label="Guardar nombre"
          name={{ ios: 'checkmark', android: 'check', web: 'check' }}
          color={colors.successText}
          disabled={update.isPending}
          onPress={save}
        />
        <IconButton
          label="Cancelar"
          name={{ ios: 'xmark', android: 'close', web: 'close' }}
          color={colors.textMuted}
          disabled={update.isPending}
          onPress={onDone}
        />
      </View>
      <Problem text={field.problem} />
    </View>
  );
}

function NewRegister({ store }: { store: Group }) {
  const colors = useColors();
  const create = useCreateRegister(store.id);
  const field = useName('', create);

  function add() {
    const name = field.check();
    if (!name || create.isPending) return;
    create.mutate(name, {
      onSuccess: () => {
        field.clear();
        announce('Caja creada');
      },
    });
  }

  return (
    <View style={[styles.block, { borderTopColor: colors.border }]}>
      <View style={styles.inline}>
        <NameInput label={`Nueva caja para ${store.name}`} field={field} pending={create.isPending} onSubmit={add} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Agregar caja en ${store.name}`}
          accessibilityState={{ disabled: create.isPending, busy: create.isPending }}
          disabled={create.isPending}
          onPress={add}
          style={[styles.add, { borderColor: colors.border }]}>
          {create.isPending ? (
            <ActivityIndicator color={colors.text} />
          ) : (
            <SymbolView name={{ ios: 'plus', android: 'add', web: 'add' }} tintColor={colors.text} size={18} />
          )}
          <Text style={[styles.addText, { color: colors.text }]}>Agregar</Text>
        </Pressable>
      </View>
      <Problem text={field.problem} />
    </View>
  );
}

function useName(initial: string, write: { error: Error | null; reset: () => void }) {
  const [value, setValue] = useState(initial);
  const [missing, setMissing] = useState(false);
  return {
    value,
    problem: missing ? NAME_REQUIRED : write.error ? messageOf(write.error) : undefined,
    change: (next: string) => {
      setValue(next);
      setMissing(false);
      write.reset();
    },
    check: () => {
      const name = value.trim();
      setMissing(!name);
      return name;
    },
    clear: () => setValue(''),
  };
}

function NameInput(props: {
  label: string;
  field: ReturnType<typeof useName>;
  pending: boolean;
  onSubmit: () => void;
  autoFocus?: boolean;
}) {
  const colors = useColors();
  return (
    <TextInput
      accessibilityLabel={props.label}
      autoFocus={props.autoFocus}
      placeholder="Nombre de la caja"
      placeholderTextColor={colors.textMuted}
      maxLength={MAX_LENGTH}
      returnKeyType="done"
      editable={!props.pending}
      value={props.field.value}
      onChangeText={props.field.change}
      onSubmitEditing={props.onSubmit}
      style={[
        styles.input,
        { borderColor: props.field.problem ? colors.destructive : colors.border, color: colors.text },
      ]}
    />
  );
}

function Problem({ text }: { text: string | undefined }) {
  const colors = useColors();
  if (!text) return null;
  return (
    <Text accessibilityRole="alert" style={[styles.small, { color: colors.destructive }]}>
      {text}
    </Text>
  );
}

function Actions({ register, onClose, onRename }: { register: CashRegister; onClose: () => void; onRename: () => void }) {
  const colors = useColors();
  const update = useUpdateRegister(register.id);
  const toggle = register.isActive ? 'Desactivar' : 'Activar';
  const close = () => {
    if (!update.isPending) onClose();
  };

  return (
    <Sheet title={register.name} onClose={close}>
      <Action label="Renombrar" name={{ ios: 'pencil', android: 'edit', web: 'edit' }} disabled={update.isPending} onPress={onRename} />
      <Action
        label={toggle}
        name={{ ios: 'power', android: 'power_settings_new', web: 'power_settings_new' }}
        disabled={update.isPending}
        onPress={() =>
          update.mutate(
            { isActive: !register.isActive },
            {
              onSuccess: () => {
                announce(register.isActive ? 'Caja desactivada' : 'Caja activada');
                onClose();
              },
            },
          )
        }
      />
      {update.isPending && <ActivityIndicator color={colors.primary} />}
      <Problem text={update.error ? messageOf(update.error) : undefined} />
      <Button title="Cancelar" variant="outline" disabled={update.isPending} onPress={close} />
    </Sheet>
  );
}

function Action(props: { label: string; name: SymbolViewProps['name']; disabled: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: props.disabled }}
      disabled={props.disabled}
      onPress={props.onPress}
      style={[styles.action, { borderTopColor: colors.border }]}>
      <SymbolView name={props.name} tintColor={colors.text} size={20} />
      <Text style={[styles.name, { color: colors.text }]}>{props.label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, gap: 16, width: '100%', maxWidth: 480, alignSelf: 'center' },
  card: { borderWidth: 1, borderRadius: radius.card, paddingHorizontal: 14, paddingVertical: 6 },
  failure: { alignItems: 'center', gap: 10, paddingVertical: 20 },
  centered: { textAlign: 'center' },
  title: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 8 },
  grow: { flex: 1 },
  heading: { fontSize: 16, fontWeight: '600' },
  small: { fontSize: 13 },
  row: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1 },
  empty: { minHeight: 0, paddingVertical: 14 },
  details: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontSize: 15 },
  badge: { fontSize: 12, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden' },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  block: { gap: 6, borderTopWidth: 1, paddingVertical: 10 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { flex: 1, minWidth: 0, minHeight: 48, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 10, fontSize: 15 },
  add: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: radius.control,
    paddingHorizontal: 10,
  },
  addText: { fontSize: 15, fontWeight: '500' },
  action: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: 1 },
});
