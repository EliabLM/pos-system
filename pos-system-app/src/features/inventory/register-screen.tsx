import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, type TextInputProps, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OwnerOnly } from '@/features/audit/owner-only';
import { announce } from '@/features/expenses/notice';
import { useProduct } from '@/features/products/use-product';
import { InDoubt } from '@/features/session/in-doubt';
import { useLeaveWarning } from '@/features/session/leave-warning';
import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { KINDS, units, type MovementType } from './format';
import { ProductPicker } from './product-picker';
import { rereadStock, useRecordStock } from './use-record-stock';

export function RegisterScreen() {
  return (
    <OwnerOnly>
      <RegisterForm />
    </OwnerOnly>
  );
}

function quantityError(type: MovementType, text: string): string | null {
  const typed = text.trim();
  if (type === 'ADJUSTMENT' && !typed) return 'Escribe la cantidad contada';
  if (typed && !/^\d+$/.test(typed)) return 'Escribe un número entero';
  return type !== 'ADJUSTMENT' && Number(typed) < 1 ? 'La cantidad debe ser mayor a 0' : null;
}

function leave() {
  if (router.canGoBack()) router.back();
  else router.replace('/inventory');
}

function RegisterForm() {
  const colors = useColors();
  const params = useLocalSearchParams<{ type?: string; productId?: string }>();
  const [type, setType] = useState<MovementType>(() => KINDS.find((kind) => kind.type === params.type)?.type ?? 'IN');
  const [picked, setPicked] = useState<{ id: string; name?: string } | null>(
    params.productId ? { id: params.productId } : null,
  );
  const [picking, setPicking] = useState(false);
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('');
  const [reference, setReference] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const write = useRecordStock();
  useLeaveWarning(write.locked && !write.data);

  useEffect(() => {
    if (leaving && !write.locked) leave();
  }, [leaving, write.locked]);

  const kind = KINDS.find((option) => option.type === type) ?? KINDS[0];
  const closed = write.locked || leaving;
  const errors = {
    product: picked ? null : 'El producto es requerido',
    quantity: quantityError(type, quantity),
    reason: type === 'OUT' && !reason.trim() ? 'Escribe el motivo de la salida' : null,
  };
  const shown = submitted ? errors : { product: null, quantity: null, reason: null };

  function edit(change: () => void) {
    if (closed) return;
    write.reset();
    change();
  }

  const finish = () => {
    announce(kind.saved);
    setLeaving(true);
  };

  function save() {
    setSubmitted(true);
    if (!picked || errors.quantity || errors.reason) return;
    write.mutate(
      { type, productId: picked.id, quantity: Number(quantity), reason: reason.trim(), reference: reference.trim() },
      { onSuccess: finish },
    );
  }

  const field = (
    label: string,
    value: string,
    onChange: (text: string) => void,
    error: string | null,
    props: TextInputProps = {},
    required = false,
  ) => (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.text }]}>
        {label}
        {required && <Text style={{ color: colors.destructive }}> *</Text>}
      </Text>
      <TextInput
        accessibilityLabel={label}
        editable={!closed}
        value={value}
        onChangeText={(text) => edit(() => onChange(text))}
        placeholderTextColor={colors.textMuted}
        style={[
          styles.input,
          props.multiline && styles.area,
          { borderColor: error ? colors.destructive : colors.border, backgroundColor: colors.card, color: colors.text },
        ]}
        {...props}
      />
      {error && <Text style={[styles.hint, { color: colors.destructive }]}>{error}</Text>}
    </View>
  );

  return (
    <SafeAreaView edges={['bottom']} style={[styles.fill, { backgroundColor: colors.page }]}>
      <Stack.Screen options={{ title: `Registrar ${kind.label.toLowerCase()}` }} />
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View accessibilityRole="radiogroup" accessibilityLabel="Tipo de movimiento" style={styles.kinds}>
            {KINDS.map((option) => {
              const checked = option.type === type;
              return (
                <Pressable
                  key={option.type}
                  accessibilityRole="radio"
                  accessibilityLabel={option.label}
                  accessibilityState={{ checked, disabled: closed }}
                  disabled={closed}
                  onPress={() => edit(() => setType(option.type))}
                  style={[
                    styles.kind,
                    checked
                      ? { borderColor: colors.primary, backgroundColor: colors.accentSoft }
                      : { borderColor: colors.border, backgroundColor: colors.card },
                  ]}>
                  <Text style={[styles.kindLabel, { color: checked ? colors.successText : colors.text }]}>
                    {option.label}
                  </Text>
                  <Text style={[styles.caption, { color: colors.textMuted }]}>{option.caption}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={[styles.hint, { color: colors.textMuted }]}>{kind.help}</Text>

          <ProductSection
            picked={picked}
            type={type}
            quantity={quantity}
            error={shown.product}
            disabled={closed}
            warn={!closed}
            onPress={() => setPicking(true)}>
            {field(
              kind.quantityLabel,
              quantity,
              setQuantity,
              shown.quantity,
              { keyboardType: 'number-pad', placeholder: '0' },
              true,
            )}
          </ProductSection>

          {field(type === 'OUT' ? 'Motivo' : 'Nota (opcional)', reason, setReason, shown.reason, {
            multiline: true,
            maxLength: 255,
            placeholder: type === 'OUT' ? 'Por ejemplo, producto dañado o vencido' : 'Opcional',
          })}
          {field('Referencia (opcional)', reference, setReference, null, { maxLength: 255, placeholder: 'Opcional' })}
          <Text style={[styles.hint, { color: colors.textMuted }]}>Número de factura, orden, etc.</Text>
        </ScrollView>
        <SaveBar
          title={`Guardar ${kind.label.toLowerCase()}`}
          write={write}
          productId={picked?.id}
          type={type}
          quantity={quantity}
          leaving={leaving}
          onSave={save}
          onRetried={finish}
          onDiscarded={() => setLeaving(true)}
        />
      </KeyboardAvoidingView>
      {picking && (
        <ProductPicker
          onClose={() => setPicking(false)}
          onPick={({ id, name }) => {
            setPicking(false);
            edit(() => setPicked({ id, name }));
          }}
        />
      )}
    </SafeAreaView>
  );
}

const unitsOf = (count: number) => `${count} ${units(count)}`;

function projectedStock(type: MovementType, current: number, text: string): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const quantity = Number(text);
  if (type === 'ADJUSTMENT') return quantity;
  return type === 'IN' ? current + quantity : current - quantity;
}

function ProductSection({
  picked,
  type,
  quantity,
  error,
  disabled,
  warn,
  onPress,
  children,
}: {
  picked: { id: string; name?: string } | null;
  type: MovementType;
  quantity: string;
  error: string | null;
  disabled: boolean;
  warn: boolean;
  onPress: () => void;
  children: React.ReactNode;
}) {
  const colors = useColors();
  const product = useProduct(picked?.id ?? '', picked !== null);
  const name = product.data?.name ?? picked?.name ?? (picked ? 'Cargando...' : 'Buscar producto...');
  const current = product.data?.currentStock;
  const next = current === undefined ? null : projectedStock(type, current, quantity);
  const sum = type === 'ADJUSTMENT' ? '' : ` · ${current} ${type === 'IN' ? '+' : '−'} ${Number(quantity)} =`;

  return (
    <>
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.text }]}>
          Producto<Text style={{ color: colors.destructive }}> *</Text>
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Producto: ${name}`}
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={onPress}
          style={[
            styles.input,
            styles.picker,
            { borderColor: error ? colors.destructive : colors.border, backgroundColor: colors.card },
          ]}>
          <Text style={[styles.pickerText, { color: picked ? colors.text : colors.textMuted }]}>{name}</Text>
          <Text style={{ color: colors.textMuted }}>⌄</Text>
        </Pressable>
        {error && <Text style={[styles.hint, { color: colors.destructive }]}>{error}</Text>}
      </View>

      {product.error && !product.data && (
        <>
          <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
            {failureOf(product.error)}
          </Text>
          <Button title="Reintentar" variant="outline" onPress={() => void product.refetch()} />
        </>
      )}

      {product.data && (
        <View
          accessible
          accessibilityLabel={`Stock actual ${unitsOf(product.data.currentStock)}, mínimo ${product.data.minStock}`}
          style={[styles.summary, { borderColor: colors.border }]}>
          <Text style={{ color: colors.textMuted }}>Stock actual</Text>
          <Text style={{ color: colors.textMuted }}>
            <Text style={[styles.strong, { color: colors.text }]}>{unitsOf(product.data.currentStock)}</Text> · mínimo{' '}
            {product.data.minStock}
          </Text>
        </View>
      )}

      {children}

      {next !== null && (
        <View
          accessible
          accessibilityLabel={`Stock proyectado${sum} ${unitsOf(next)}`}
          style={[styles.summary, { borderColor: colors.border }]}>
          <Text style={{ color: colors.textMuted }}>Stock proyectado{sum}</Text>
          <Text style={[styles.strong, { color: next < 0 ? colors.destructive : colors.text }]}>{unitsOf(next)}</Text>
        </View>
      )}

      {warn && next !== null && next < 0 && (
        <Text
          accessibilityRole="alert"
          style={[styles.banner, { borderColor: colors.destructive, color: colors.destructive }]}>
          {`Stock insuficiente para ${name}. Disponible: ${current}, Requerido: ${Number(quantity)}. Revisa la cantidad.`}
        </Text>
      )}
    </>
  );
}

function SaveBar({
  title,
  write,
  productId,
  type,
  quantity,
  leaving,
  onSave,
  onRetried,
  onDiscarded,
}: {
  title: string;
  write: ReturnType<typeof useRecordStock>;
  productId: string | undefined;
  type: MovementType;
  quantity: string;
  leaving: boolean;
  onSave: () => void;
  onRetried: () => void;
  onDiscarded: () => void;
}) {
  const colors = useColors();
  const product = useProduct(productId ?? '', productId !== undefined);
  const short =
    type === 'OUT' && !!product.data && (projectedStock(type, product.data.currentStock, quantity) ?? 0) < 0;

  return (
    <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.card }]}>
      <View style={styles.column}>
        {write.error && !short && (
          <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
            {failureOf(write.error)}
          </Text>
        )}
        {write.inDoubt && productId ? (
          <InDoubt
            write={write}
            review="el stock"
            reread={() => rereadStock(productId)}
            onRetry={() => write.retry({ onSuccess: onRetried })}
            onDiscarded={onDiscarded}
          />
        ) : (
          <Button
            title={title}
            loading={write.isPending}
            disabled={short || leaving || write.isSuccess}
            onPress={onSave}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, gap: 14, width: '100%', maxWidth: 480, alignSelf: 'center' },
  kinds: { flexDirection: 'row', gap: 8 },
  kind: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: radius.control, padding: 6 },
  kindLabel: { fontSize: 15, fontWeight: '500' },
  caption: { fontSize: 12 },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '500' },
  input: { minHeight: 48, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12, fontSize: 16 },
  area: { minHeight: 76, paddingVertical: 10, textAlignVertical: 'top' },
  picker: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pickerText: { flex: 1, fontSize: 16 },
  summary: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 8,
    borderWidth: 1,
    borderRadius: radius.control,
    padding: 14,
  },
  strong: { fontWeight: '600' },
  hint: { fontSize: 13 },
  banner: { borderWidth: 1, borderRadius: radius.control, padding: 12, fontSize: 14, overflow: 'hidden' },
  footer: { borderTopWidth: 1, padding: 16 },
  column: { width: '100%', maxWidth: 448, alignSelf: 'center', gap: 10 },
});
