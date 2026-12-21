import { ApiClientError } from '@pos/api-client';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ReadFailure } from '@/features/customers/read-failure';
import { announce } from '@/features/expenses/notice';
import { Sheet } from '@/features/products/sheet';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { SelectField } from '@/ui/select';
import { radius, useColors } from '@/ui/theme';
import type { Catalog, CatalogField, CatalogItem, CatalogValues } from './catalog';
import { CatalogRoute } from './catalog-route';
import { useCatalogItems, useCreateItem, useDeactivateItem, useDeleteItem, useUpdateItem, type Draft } from './use-catalog';

const MAX_LENGTH = 255;

const statusOf = (error: Error | null) => (error instanceof ApiClientError ? error.status : undefined);

const trimmed = (values: CatalogValues) =>
  Object.fromEntries(Object.entries(values).map(([name, value]) => [name, value.trim()]));

function backTo(catalog: Catalog) {
  if (router.canGoBack()) router.back();
  else router.replace({ pathname: '/settings/[section]', params: { section: catalog.slug } });
}

export function CatalogNewScreen() {
  return <CatalogRoute>{(catalog) => <NewItem catalog={catalog} />}</CatalogRoute>;
}

export function CatalogEditScreen() {
  return <CatalogRoute>{(catalog) => <ExistingItem catalog={catalog} />}</CatalogRoute>;
}

function NewItem({ catalog }: { catalog: Catalog }) {
  const create = useCreateItem(catalog);
  const empty = Object.fromEntries(catalog.fields.map((field) => [field.name, '']));
  const form = useDraft(catalog, { values: empty, isActive: true }, create);

  function save() {
    const draft = form.check();
    if (!draft) return;
    create.mutate(draft, {
      onSuccess: () => {
        announce(catalog.texts.created);
        backTo(catalog);
      },
    });
  }

  return (
    <Form
      title={catalog.texts.newTitle}
      footer={<Button title={catalog.texts.createButton} loading={create.isPending} onPress={save} />}>
      <Fields catalog={catalog} form={form} write={create} />
    </Form>
  );
}

function ExistingItem({ catalog }: { catalog: Catalog }) {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const read = useCatalogItems(catalog);
  const item = read.data?.find((candidate) => candidate.id === id);

  if (item) return <EditItem catalog={catalog} item={item} />;
  return (
    <View style={[styles.fill, styles.content, { backgroundColor: colors.page }]}>
      <Stack.Screen options={{ title: catalog.texts.editTitle }} />
      {read.isPending && <ActivityIndicator color={colors.primary} />}
      {read.isError && <ReadFailure read={read} />}
      {read.isSuccess && <Text style={{ color: colors.textMuted }}>{catalog.texts.notFound}</Text>}
    </View>
  );
}

function EditItem({ catalog, item }: { catalog: Catalog; item: CatalogItem }) {
  const colors = useColors();
  const update = useUpdateItem(catalog, item.id);
  const deactivate = useDeactivateItem(catalog, item.id);
  const remove = useDeleteItem(catalog, item.id);
  const form = useDraft(catalog, { values: catalog.values(item), isActive: item.isActive }, update);
  const [confirming, setConfirming] = useState(false);
  const busy = update.isPending || remove.isPending || deactivate.isPending;
  const inUse = statusOf(remove.error) === 409;

  function save() {
    const draft = form.check();
    if (!draft) return;
    update.mutate(draft, {
      onSuccess: () => {
        announce(catalog.texts.updated);
        backTo(catalog);
      },
    });
  }

  function confirmDelete() {
    remove.mutate(undefined, {
      onSuccess: () => {
        setConfirming(false);
        announce(catalog.texts.deleted);
        backTo(catalog);
      },
    });
  }

  function deactivateInstead() {
    deactivate.mutate(undefined, {
      onSuccess: () => {
        setConfirming(false);
        announce(catalog.texts.updated);
        backTo(catalog);
      },
    });
  }

  const close = () => {
    if (!remove.isPending && !deactivate.isPending) setConfirming(false);
  };

  return (
    <Form
      title={catalog.texts.editTitle}
      footer={<Button title="Guardar cambios" loading={update.isPending} disabled={busy} onPress={save} />}>
      <Fields catalog={catalog} form={form} write={update} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={catalog.texts.deleteButton}
        disabled={busy}
        onPress={() => {
          remove.reset();
          deactivate.reset();
          setConfirming(true);
        }}
        style={[styles.delete, { borderColor: colors.destructive }]}>
        <SymbolView name={{ ios: 'trash', android: 'delete', web: 'delete' }} tintColor={colors.destructive} size={18} />
        <Text style={[styles.strong, { color: colors.destructive }]}>{catalog.texts.deleteButton}</Text>
      </Pressable>

      {confirming && (
        <Sheet title={inUse ? 'No se puede eliminar' : catalog.texts.deleteTitle} onClose={close}>
          <Text style={{ color: colors.text }}>
            {inUse ? remove.error?.message : confirmation(catalog, item.name)}
          </Text>
          {!inUse && remove.error && <Failure error={remove.error} />}
          {deactivate.error && <Failure error={deactivate.error} />}
          {inUse ? (
            <>
              {item.isActive && (
                <Button title="Desactivar en su lugar" loading={deactivate.isPending} onPress={deactivateInstead} />
              )}
              <Button title="Entendido" variant="outline" onPress={close} />
            </>
          ) : (
            <>
              <Button title="Sí, eliminar" variant="destructive" loading={remove.isPending} onPress={confirmDelete} />
              <Button title="Cancelar" variant="outline" onPress={close} />
            </>
          )}
        </Sheet>
      )}
    </Form>
  );
}

const confirmation = (catalog: Catalog, name: string) =>
  `¿Estás seguro de eliminar «${name}»? Deja de aparecer en las listas${catalog.deleteNote ? `; ${catalog.deleteNote}` : ''}.`;

interface Write {
  isPending: boolean;
  error: Error | null;
  reset: () => void;
}

function useDraft(catalog: Catalog, saved: Draft, write: Write) {
  const [typed, setTyped] = useState<Draft | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const draft = typed ?? saved;
  const problemOf = (field: CatalogField) => field.validate?.((draft.values[field.name] ?? '').trim());
  const invalid = submitted && catalog.fields.some(problemOf);

  function change(changes: Partial<Draft>) {
    write.reset();
    setTyped({ ...draft, ...changes });
  }

  return {
    draft,
    invalid,
    change,
    problem: (field: CatalogField) => (submitted ? problemOf(field) : undefined),
    check: () => {
      setSubmitted(true);
      if (catalog.fields.some(problemOf)) return null;
      return { values: trimmed(draft.values), isActive: draft.isActive };
    },
  };
}

function Fields({ catalog, form, write }: { catalog: Catalog; form: ReturnType<typeof useDraft>; write: Write }) {
  const colors = useColors();
  const duplicate = statusOf(write.error) === 409;
  const { values, isActive } = form.draft;
  const conflict = duplicate ? write.error?.message : undefined;
  const claimant = conflict ? (catalog.fields.find((field) => field.claimsConflict?.(conflict))?.name ?? 'name') : null;

  return (
    <>
      {form.invalid && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          Revisa los campos marcados.
        </Text>
      )}
      {write.error && !duplicate && <Failure error={write.error} />}
      {catalog.fields.map((field) => {
        const problem = form.problem(field) ?? (field.name === claimant ? conflict : undefined);
        const change = (next: string) => form.change({ values: { ...values, [field.name]: next } });
        return (
          <View key={field.name} style={styles.field}>
            {field.options ? (
              <SelectField
                label={field.label}
                placeholder={field.placeholder}
                options={field.options}
                value={values[field.name] ?? ''}
                disabled={write.isPending}
                invalid={Boolean(problem)}
                required={field.required}
                onChange={change}
              />
            ) : (
              <>
                <Text style={[styles.label, { color: colors.text }]}>
                  {field.label}
                  {field.required && <Text style={{ color: colors.destructive }}> *</Text>}
                </Text>
                <TextInput
                  accessibilityLabel={field.label}
                  placeholder={field.placeholder ?? field.label}
                  placeholderTextColor={colors.textMuted}
                  maxLength={field.maxLength ?? MAX_LENGTH}
                  multiline={field.multiline}
                  keyboardType={field.keyboard}
                  editable={!write.isPending}
                  value={values[field.name] ?? ''}
                  onChangeText={change}
                  style={[
                    styles.input,
                    field.multiline && styles.multiline,
                    {
                      borderColor: problem ? colors.destructive : colors.border,
                      backgroundColor: colors.card,
                      color: colors.text,
                    },
                  ]}
                />
              </>
            )}
            {problem && (
              <Text accessibilityRole="alert" style={[styles.small, { color: colors.destructive }]}>
                {problem}
              </Text>
            )}
            {field.hint && <Text style={[styles.small, { color: colors.textMuted }]}>{field.hint}</Text>}
          </View>
        );
      })}
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.grow}>
          <Text style={[styles.strong, { color: colors.text }]}>Activo</Text>
          <Text style={[styles.small, { color: colors.textMuted }]}>{catalog.activeHint ?? 'Disponible para usar'}</Text>
        </View>
        <Switch
          accessibilityRole="switch"
          accessibilityLabel="Activo"
          value={isActive}
          disabled={write.isPending}
          onValueChange={(next) => form.change({ isActive: next })}
          trackColor={{ true: colors.primary, false: colors.border }}
          thumbColor="#ffffff"
        />
      </View>
    </>
  );
}

function Failure({ error }: { error: Error }) {
  const colors = useColors();
  return (
    <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
      {failureOf(error)}
    </Text>
  );
}

function Form({ title, footer, children }: { title: string; footer: ReactNode; children: ReactNode }) {
  const colors = useColors();
  return (
    <SafeAreaView edges={['bottom']} style={[styles.fill, { backgroundColor: colors.page }]}>
      <Stack.Screen options={{ title }} />
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
        <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.card }]}>
          <View style={styles.column}>{footer}</View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, gap: 14, width: '100%', maxWidth: 480, alignSelf: 'center' },
  grow: { flex: 1 },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '500' },
  input: { minHeight: 48, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12, fontSize: 16 },
  multiline: { minHeight: 64, paddingVertical: 12, textAlignVertical: 'top' },
  small: { fontSize: 13 },
  strong: { fontSize: 15, fontWeight: '500' },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: radius.card, padding: 14 },
  delete: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: radius.control,
  },
  footer: { borderTopWidth: 1, padding: 16 },
  column: { width: '100%', maxWidth: 448, alignSelf: 'center' },
});
