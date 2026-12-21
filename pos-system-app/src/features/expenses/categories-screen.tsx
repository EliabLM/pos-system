import type { ExpenseCategory } from '@pos/dto-types';
import { SymbolView } from 'expo-symbols';
import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ScrollViewInstance,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OwnerOnly } from '@/features/audit/owner-only';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { CategoryActions } from './category-actions';
import { announce, Notice } from './notice';
import {
  useCreateExpenseCategory,
  useDeleteExpenseCategory,
  useExpenseCategories,
  useUpdateExpenseCategory,
} from './use-expenses';

const MAX_NAME = 100;

interface Warning {
  message: string;
  deactivate: ExpenseCategory | null;
}

export function CategoriesScreen() {
  return (
    <OwnerOnly>
      <Categories />
    </OwnerOnly>
  );
}

function Categories() {
  const colors = useColors();
  const scroll = useRef<ScrollViewInstance>(null);
  const categories = useExpenseCategories();
  const create = useCreateExpenseCategory();
  const rename = useUpdateExpenseCategory();
  const toggle = useUpdateExpenseCategory();
  const remove = useDeleteExpenseCategory();
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<{ id: string; draft: string } | null>(null);
  const [chosen, setChosen] = useState<ExpenseCategory | null>(null);
  const [warning, setWarning] = useState<Warning | null>(null);
  const busy = create.isPending || rename.isPending || toggle.isPending || remove.isPending;

  const warn = (next: Warning) => {
    setWarning(next);
    scroll.current?.scrollTo({ y: 0, animated: true });
  };

  function add() {
    if (busy || !name.trim()) return;
    create.mutate(name, {
      onSuccess: () => {
        setName('');
        announce('Categoría agregada');
      },
    });
  }

  function saveName() {
    if (busy || !editing?.draft.trim()) return;
    rename.mutate(
      { id: editing.id, changes: { name: editing.draft } },
      {
        onSuccess: () => {
          setEditing(null);
          announce('Categoría renombrada');
        },
      },
    );
  }

  function setActive(category: ExpenseCategory, isActive: boolean) {
    setChosen(null);
    setWarning(null);
    toggle.mutate(
      { id: category.id, changes: { isActive } },
      {
        onSuccess: () => announce(isActive ? 'Categoría activada' : 'Categoría desactivada'),
        onError: (error) => warn({ message: failureOf(error), deactivate: null }),
      },
    );
  }

  function destroy(category: ExpenseCategory) {
    setChosen(null);
    setWarning(null);
    remove.mutate(category.id, {
      onSuccess: () => announce('Categoría borrada'),
      onError: (error) => warn({ message: failureOf(error), deactivate: category.isActive ? category : null }),
    });
  }

  function startRename(category: ExpenseCategory) {
    setChosen(null);
    setWarning(null);
    rename.reset();
    setEditing({ id: category.id, draft: category.name });
  }

  const inputStyle = (failed: boolean) => [
    styles.input,
    { borderColor: failed ? colors.destructive : colors.border, backgroundColor: colors.card, color: colors.text },
  ];
  const card = [styles.card, { borderColor: colors.border, backgroundColor: colors.card }];
  const problem = (error: Error | null) =>
    error && (
      <Text accessibilityRole="alert" style={[styles.small, { color: colors.destructive }]}>
        {failureOf(error)}
      </Text>
    );

  return (
    <SafeAreaView edges={['bottom']} style={[styles.fill, { backgroundColor: colors.page }]}>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={[card, styles.add]}>
            <Text style={[styles.label, { color: colors.text }]}>Nueva categoría</Text>
            <View style={styles.line}>
              <TextInput
                accessibilityLabel="Nueva categoría"
                placeholder="Por ejemplo, Empaques"
                placeholderTextColor={colors.textMuted}
                maxLength={MAX_NAME}
                editable={!create.isPending}
                value={name}
                onChangeText={(next) => {
                  create.reset();
                  setName(next);
                }}
                onSubmitEditing={add}
                style={[inputStyle(!!create.error), styles.grow]}
              />
              <Button title="Agregar" loading={create.isPending} disabled={busy || !name.trim()} onPress={add} />
            </View>
            {problem(create.error)}
          </View>

          {warning && (
            <View style={[styles.warning, { backgroundColor: colors.warning }]}>
              <View style={styles.message}>
                <SymbolView
                  name={{ ios: 'info.circle', android: 'info', web: 'info' }}
                  tintColor={colors.warningText}
                  size={18}
                />
                <Text accessibilityRole="alert" style={[styles.grow, { color: colors.warningText }]}>
                  {warning.message}
                </Text>
              </View>
              {warning.deactivate && (
                <Button
                  title={`Desactivar ${warning.deactivate.name}`}
                  variant="outline"
                  disabled={busy}
                  onPress={() => warning.deactivate && setActive(warning.deactivate, false)}
                />
              )}
            </View>
          )}

          {categories.error && (
            <>
              <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
                No se pudieron cargar las categorías. {failureOf(categories.error)}
              </Text>
              <Button title="Reintentar" loading={categories.isFetching} onPress={() => void categories.refetch()} />
            </>
          )}
          {categories.isPending && <ActivityIndicator color={colors.primary} />}
          {categories.data?.length === 0 && (
            <Text style={{ color: colors.textMuted }}>Aún no tienes categorías de gasto.</Text>
          )}
          {!!categories.data?.length && (
            <View style={card}>
              {categories.data.map((category, index) => (
                <View
                  key={category.id}
                  style={[styles.row, index > 0 && { borderTopWidth: 1, borderTopColor: colors.border }]}>
                  {editing?.id === category.id ? (
                    <View style={styles.rename}>
                      <Text style={[styles.label, { color: colors.text }]}>Renombrar «{category.name}»</Text>
                      <TextInput
                        accessibilityLabel={`Nuevo nombre de ${category.name}`}
                        autoFocus
                        maxLength={MAX_NAME}
                        editable={!rename.isPending}
                        value={editing.draft}
                        onChangeText={(draft) => {
                          rename.reset();
                          setEditing({ id: category.id, draft });
                        }}
                        onSubmitEditing={saveName}
                        style={inputStyle(!!rename.error)}
                      />
                      {problem(rename.error)}
                      <View style={styles.line}>
                        <View style={styles.grow}>
                          <Button
                            title="Cancelar"
                            variant="outline"
                            disabled={rename.isPending}
                            onPress={() => setEditing(null)}
                          />
                        </View>
                        <View style={styles.grow}>
                          <Button
                            title="Guardar"
                            loading={rename.isPending}
                            disabled={busy || !editing.draft.trim()}
                            onPress={saveName}
                          />
                        </View>
                      </View>
                    </View>
                  ) : (
                    <View style={styles.item}>
                      <View style={styles.name}>
                        <Text style={[styles.nameText, { color: category.isActive ? colors.text : colors.textMuted }]}>
                          {category.name}
                        </Text>
                        {!category.isActive && (
                          <Text style={[styles.badge, { backgroundColor: colors.page, color: colors.text }]}>
                            Desactivada
                          </Text>
                        )}
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Acciones de ${category.name}`}
                        accessibilityState={{ disabled: busy }}
                        disabled={busy}
                        onPress={() => setChosen(category)}
                        style={styles.dots}>
                        <SymbolView
                          name={{ ios: 'ellipsis', android: 'more_horiz', web: 'more_horiz' }}
                          tintColor={colors.textMuted}
                          size={22}
                        />
                      </Pressable>
                    </View>
                  )}
                </View>
              ))}
            </View>
          )}
          <Text style={[styles.small, { color: colors.textMuted }]}>
            Una categoría desactivada no sale al registrar un gasto; los gastos que ya la tienen la conservan. Solo se
            borra la que no tiene gastos.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
      <Notice />
      {chosen && (
        <CategoryActions
          category={chosen}
          onRename={() => startRename(chosen)}
          onToggle={() => setActive(chosen, !chosen.isActive)}
          onDelete={() => destroy(chosen)}
          onClose={() => setChosen(null)}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, gap: 12, width: '100%', maxWidth: 480, alignSelf: 'center' },
  card: { borderWidth: 1, borderRadius: radius.card },
  add: { padding: 14, gap: 8 },
  label: { fontSize: 14, fontWeight: '500' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { minHeight: 48, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12, fontSize: 16 },
  grow: { flex: 1 },
  small: { fontSize: 13 },
  warning: { borderRadius: radius.card, padding: 14, gap: 10 },
  message: { flexDirection: 'row', gap: 10 },
  row: { minHeight: 56, justifyContent: 'center', paddingHorizontal: 14 },
  rename: { paddingVertical: 14, gap: 8 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, alignItems: 'flex-start', gap: 4, paddingVertical: 8 },
  nameText: { fontSize: 15 },
  badge: { fontSize: 12, borderRadius: radius.control, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden' },
  dots: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
