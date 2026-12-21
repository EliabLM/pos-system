import type { Product } from '@pos/dto-types';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { dayKey } from '@/features/audit/format';
import { OwnerOnly } from '@/features/audit/owner-only';
import { expenseMoney, typedDay } from '@/features/expenses/format';
import { announce, Notice } from '@/features/expenses/notice';
import { ProductPicker } from '@/features/inventory/product-picker';
import { InDoubt } from '@/features/session/in-doubt';
import { isOutcomeUnknown } from '@/features/session/idempotent-mutation';
import { useLeaveWarning } from '@/features/session/leave-warning';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { checkPurchase, lineFor, totalOf, type PurchaseDraft, type PurchaseLine } from './purchase-form';
import { PurchaseLineRow } from './purchase-line-row';
import { SupplierPicker } from './supplier-picker';
import { rereadPurchases, useCreatePurchase } from './use-change-purchases';
import { useReceivePurchase } from './use-receive-purchase';

const UNKNOWN_RECEIPT = 'La compra se guardó, pero no sabemos si se recibió. Revisa su estado antes de recibirla.';

const productFacts = (product: Product) =>
  [product.sku, `costo ${expenseMoney.format(product.costPrice ?? 0)}`].filter(Boolean).join(' · ');

export function NewPurchaseScreen() {
  return (
    <OwnerOnly>
      <NewPurchase />
    </OwnerOnly>
  );
}

function NewPurchase() {
  const colors = useColors();
  const today = dayKey(new Date());
  const [draft, setDraft] = useState<PurchaseDraft>(() => ({
    date: typedDay(today),
    supplier: null,
    lines: [],
    notes: '',
  }));
  const [submitted, setSubmitted] = useState(false);
  const [picking, setPicking] = useState<'supplier' | 'product' | null>(null);
  const receiving = useRef(false);
  const create = useCreatePurchase();
  const receive = useReceivePurchase();
  const locked = create.locked || create.isSuccess;
  useLeaveWarning(create.locked || receive.isPending);

  const { errors } = checkPurchase(draft, today);
  const shown = submitted ? errors : { date: null, supplier: null, lines: null };

  const created = create.data?.id;
  const sendReceive = receive.mutate;
  useEffect(() => {
    if (!created) return;
    if (receiving.current) return sendReceive(created);
    announce('Compra creada exitosamente');
    router.back();
  }, [created, sendReceive]);

  useEffect(() => {
    if (receive.isSuccess) {
      announce('Compra creada y recibida correctamente. Inventario actualizado.');
      router.back();
    }
    if (receive.isError && created) {
      const warning = isOutcomeUnknown(receive.error)
        ? UNKNOWN_RECEIPT
        : `La compra se guardó pendiente, pero no se pudo recibir: ${failureOf(receive.error)}`;
      router.replace({ pathname: '/purchases/[id]', params: { id: created, warning } });
    }
  }, [receive.isSuccess, receive.isError, receive.error, created]);

  function edit(change: Partial<PurchaseDraft>) {
    if (locked) return;
    create.reset();
    setDraft((current) => ({ ...current, ...change }));
  }
  const changeLine = (next: PurchaseLine) =>
    edit({ lines: draft.lines.map((line) => (line.productId === next.productId ? next : line)) });

  function save(andReceive: boolean) {
    setSubmitted(true);
    const { body } = checkPurchase(draft, today);
    if (!body) return;
    receiving.current = andReceive;
    create.mutate(body);
  }

  const label = (text: string) => (
    <Text style={[styles.label, { color: colors.text }]}>
      {text}
      <Text style={{ color: colors.destructive }}> *</Text>
    </Text>
  );
  const problem = (error: string | null) =>
    error && <Text style={[styles.hint, { color: colors.destructive }]}>{error}</Text>;
  const box = (error: string | null) => [
    styles.input,
    { borderColor: error ? colors.destructive : colors.border, backgroundColor: colors.card },
  ];
  const card = [styles.card, { backgroundColor: colors.card, borderColor: colors.border }];
  const count = draft.lines.length === 1 ? '1 producto' : `${draft.lines.length} productos`;
  const total = expenseMoney.format(totalOf(draft.lines));
  const busy = create.isPending || receive.isPending || create.isSuccess;

  return (
    <SafeAreaView edges={['bottom']} style={[styles.fill, { backgroundColor: colors.page }]}>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {create.error && (
            <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
              {create.inDoubt
                ? failureOf(create.error)
                : `No se pudo guardar la compra. ${failureOf(create.error)}. Lo que escribiste sigue aquí.`}
            </Text>
          )}
          {(shown.supplier || shown.lines) && (
            <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
              Para guardar, {[shown.supplier && 'escoge el proveedor', shown.lines && 'agrega al menos un producto']
                .filter(Boolean)
                .join(' y ')}.
            </Text>
          )}

          <View style={styles.field}>
            {label('Fecha de compra')}
            <TextInput
              accessibilityLabel="Fecha de compra"
              keyboardType="numbers-and-punctuation"
              placeholder="DD/MM/AAAA"
              placeholderTextColor={colors.textMuted}
              editable={!locked}
              value={draft.date}
              onChangeText={(date) => edit({ date })}
              style={[box(shown.date), { color: colors.text }]}
            />
            {problem(shown.date)}
          </View>

          <View style={styles.field}>
            {label('Proveedor')}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Proveedor: ${draft.supplier?.name ?? 'Buscar proveedor'}`}
              disabled={locked}
              onPress={() => setPicking('supplier')}
              style={[box(shown.supplier), styles.search]}>
              <Text style={[styles.value, { color: draft.supplier ? colors.text : colors.textMuted }]}>
                {draft.supplier?.name ?? 'Buscar proveedor'}
              </Text>
              <SymbolView name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }} tintColor={colors.textMuted} size={18} />
            </Pressable>
            {problem(shown.supplier)}
            <Text style={[styles.hint, { color: colors.textMuted }]}>Busca por nombre, email o NIT.</Text>
          </View>

          <View style={card}>
            <View style={styles.spread}>
              <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>
                Productos
              </Text>
              <Text style={[styles.hint, { color: colors.textMuted }]}>{count}</Text>
            </View>
            {draft.lines.length === 0 && (
              <View style={[styles.empty, { borderTopColor: colors.border }]}>
                <Text style={[styles.value, styles.centered, { color: colors.text }]}>No hay productos agregados</Text>
                <Text style={[styles.hint, styles.centered, { color: colors.textMuted }]}>
                  Busca y selecciona productos para agregar a la compra.
                </Text>
              </View>
            )}
            {draft.lines.map((line) => (
              <PurchaseLineRow
                key={line.productId}
                line={line}
                locked={locked}
                checked={submitted}
                onChange={changeLine}
                onRemove={() => edit({ lines: draft.lines.filter((item) => item.productId !== line.productId) })}
              />
            ))}
            <Button title="Agregar producto" variant="outline" disabled={locked} onPress={() => setPicking('product')} />
            {problem(shown.lines)}
          </View>

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.text }]}>Notas adicionales (opcional)</Text>
            <TextInput
              accessibilityLabel="Notas adicionales (opcional)"
              multiline
              maxLength={2000}
              placeholder="Agrega cualquier observación o nota sobre esta compra..."
              placeholderTextColor={colors.textMuted}
              editable={!locked}
              value={draft.notes}
              onChangeText={(notes) => edit({ notes })}
              style={[box(null), styles.notes, { color: colors.text }]}
            />
          </View>
        </ScrollView>

        <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.card }]}>
          <View style={styles.column}>
            <View style={styles.spread}>
              <Text style={[styles.value, { color: colors.textMuted }]}>Total</Text>
              <Text accessibilityLabel={`Total: ${total}`} style={[styles.heading, { color: colors.text }]}>
                {total}
              </Text>
            </View>
            {create.inDoubt ? (
              <InDoubt write={create} review="las compras" reread={rereadPurchases} onDiscarded={() => router.back()} />
            ) : (
              <View style={styles.actions}>
                <View style={styles.action}>
                  <Button title="Guardar pendiente" variant="outline" disabled={busy} onPress={() => save(false)} />
                </View>
                <View style={styles.action}>
                  <Button title="Guardar y recibir" loading={busy} onPress={() => save(true)} />
                </View>
              </View>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
      <Notice />

      {picking === 'supplier' && (
        <SupplierPicker
          onClose={() => setPicking(null)}
          onPick={(supplier) => {
            edit({ supplier });
            setPicking(null);
          }}
        />
      )}
      {picking === 'product' && (
        <ProductPicker
          title="Agregar producto"
          footnote=""
          facts={productFacts}
          added={new Set(draft.lines.map((line) => line.productId))}
          onClose={() => setPicking(null)}
          onPick={(product) => {
            edit({ lines: [...draft.lines, lineFor(product)] });
            setPicking(null);
          }}
          action={
            <Button
              title="Crear producto"
              variant="outline"
              onPress={() => {
                setPicking(null);
                router.push({ pathname: '/products/new', params: { from: 'purchase' } });
              }}
            />
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, gap: 16, width: '100%', maxWidth: 432, alignSelf: 'center' },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '500' },
  input: { minHeight: 48, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12, fontSize: 16 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  value: { flexShrink: 1, flexGrow: 1, fontSize: 15 },
  hint: { fontSize: 13 },
  card: { borderWidth: 1, borderRadius: radius.card, padding: 14, gap: 10 },
  spread: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  heading: { fontSize: 16, fontWeight: '600' },
  empty: { borderTopWidth: 1, paddingVertical: 12, gap: 4 },
  centered: { textAlign: 'center' },
  notes: { minHeight: 72, paddingVertical: 10, textAlignVertical: 'top' },
  footer: { borderTopWidth: 1, paddingHorizontal: 16, paddingVertical: 12 },
  column: { width: '100%', maxWidth: 400, alignSelf: 'center', gap: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  action: { flexGrow: 1 },
});
