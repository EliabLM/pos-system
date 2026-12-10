import { ApiClientError } from '@pos/api-client';
import type { CreateSaleRequest, Customer, PaymentMethod, Sale, Seller } from '@pos/dto-types';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useSettled } from '@/features/products/use-products';
import { isOutcomeUnknown } from '@/features/session/idempotent-mutation';
import { failureOf } from '@/features/shift/failure';
import { money, parseAmount } from '@/features/shift/format';
import { parseDay } from '@/features/shift/parse-day';
import { Row } from '@/features/shift/row';
import { useCurrentShift } from '@/features/shift/use-shift';
import { Button } from '@/ui/button';
import { Card, Screen } from '@/ui/screen';
import { radius, useColors } from '@/ui/theme';
import { addOne, changeQuantity, checkPayments, totalOf, type Cart, type SaleMode } from './cart';
import { useCreateSale, useCustomerSearch, usePaymentMethods, useProductSearch, useSellers } from './use-sell';

/** The Vender tab: a cart sold in the open shift of the person signed in. */
export function SellScreen() {
  const colors = useColors();
  const router = useRouter();
  const current = useCurrentShift();

  let content;
  if (current.isPending) {
    content = <ActivityIndicator color={colors.primary} />;
  } else if (current.data === undefined) {
    // With a shift already on screen a failed refresh keeps the cart, and its Idempotency-Key.
    content = (
      <Card>
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          {failureOf(current.error)}
        </Text>
        <Button title="Reintentar" loading={current.isFetching} onPress={() => void current.refetch()} />
      </Card>
    );
  } else if (current.data === null) {
    content = (
      <Card>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          Abre un turno para vender
        </Text>
        <Text style={{ color: colors.textMuted }}>Toda venta pertenece a un turno abierto.</Text>
        <Button title="Ir a Turno" onPress={() => router.navigate('/shift')} />
      </Card>
    );
  } else if (current.data.status === 'CLOSING') {
    content = (
      <Card>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          Este turno está en cierre
        </Text>
        <Text style={{ color: colors.textMuted }}>Ya se contó su efectivo: termina el cierre en la pestaña Turno.</Text>
      </Card>
    );
  } else {
    content = <SaleForm key={current.data.id} />;
  }

  return <Screen>{content}</Screen>;
}

interface PaymentRow {
  /** Stable key of the row on screen. */
  id: number;
  /** `null`: the default method (cash if there is one). */
  paymentMethodId: string | null;
  amountText: string;
}

const firstPayment = (): PaymentRow[] => [{ id: 0, paymentMethodId: null, amountText: '' }];

function SaleForm() {
  const colors = useColors();
  const create = useCreateSale();
  const sellers = useSellers();
  const methods = usePaymentMethods();
  const [cart, setCart] = useState<Cart>([]);
  const [sellerId, setSellerId] = useState<string | null>(null);
  const [buyer, setBuyer] = useState<{ id: string; name: string } | null>(null);
  const [mode, setMode] = useState<SaleMode>('PAID');
  const [payments, setPayments] = useState<PaymentRow[]>(firstPayment);
  const [dueText, setDueText] = useState('');
  const [invalid, setInvalid] = useState<string | null>(null);

  /** Other data is another attempt: what happened to the last one no longer applies. */
  function edit(change: () => void) {
    if (create.isPending) return;
    change();
    setInvalid(null);
    create.reset();
  }

  function startOver() {
    setCart([]);
    setSellerId(null);
    setBuyer(null);
    setMode('PAID');
    setPayments(firstPayment());
    setDueText('');
    setInvalid(null);
    create.reset();
  }

  if (create.isSuccess) return <SaleDone sale={create.data} onNext={startOver} />;

  const defaultMethod = methods.data?.find((method) => method.type === 'CASH') ?? methods.data?.[0];
  const methodOf = (row: PaymentRow) => row.paymentMethodId ?? defaultMethod?.id ?? null;
  const total = totalOf(cart);

  function submit() {
    if (cart.length === 0) return setInvalid('Agrega al menos un producto');
    if (!sellerId) return setInvalid('Elige el vendedor');
    const dueDate = mode === 'CREDIT' ? parseDay(dueText) : null;
    if (mode === 'CREDIT' && !dueDate) return setInvalid('Escribe la fecha de vencimiento (DD/MM/AAAA)');
    const drafts = payments.map((row) => ({
      paymentMethodId: methodOf(row) ?? '',
      amount: parseAmount(row.amountText),
      empty: row.amountText.trim() === '',
    }));
    if (drafts.some((draft) => !draft.paymentMethodId)) return setInvalid('Elige el medio de cada pago');
    const checked = checkPayments(mode, total, drafts, (amount) => money.format(amount));
    if (!checked.ok) return setInvalid(checked.message);
    setInvalid(null);
    const body: CreateSaleRequest = {
      sellerId,
      ...(buyer ? { customerId: buyer.id } : {}),
      status: mode,
      ...(dueDate ? { dueDate } : {}),
      items: cart.map((line) => ({ productId: line.productId, quantity: line.quantity, unitPrice: line.unitPrice })),
      payments: checked.payments,
    };
    create.mutate(body);
  }

  const failure = invalid ?? (create.isError ? failureOf(create.error) : null);
  const shortages = !invalid && create.error instanceof ApiClientError ? (create.error.problem.shortages ?? []) : [];
  const retry = !invalid && create.isError && isOutcomeUnknown(create.error);
  const inputStyle = [styles.input, { borderColor: colors.border, color: colors.text }];

  return (
    <>
      <Card>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          Nueva venta
        </Text>
        <ProductPicker onAdd={(product) => edit(() => setCart((items) => addOne(items, product)))} />
        {cart.length === 0 ? (
          <Text style={{ color: colors.textMuted }}>Busca un producto por nombre, SKU o código y agrégalo.</Text>
        ) : (
          <View style={styles.list}>
            {cart.map((line) => (
              <View key={line.productId} style={styles.line}>
                <View style={styles.lineText}>
                  <Text style={[styles.name, { color: colors.text }]}>{line.name}</Text>
                  <Text style={{ color: colors.textMuted }}>
                    {money.format(line.unitPrice)} c/u · {money.format(line.unitPrice * line.quantity)}
                  </Text>
                </View>
                <Stepper
                  label={`uno de ${line.name}`}
                  onPress={(delta) => edit(() => setCart((items) => changeQuantity(items, line.productId, delta)))}>
                  <Text
                    accessible
                    accessibilityLabel={`Cantidad de ${line.name}: ${line.quantity}`}
                    style={[styles.quantity, { color: colors.text }]}>
                    {line.quantity}
                  </Text>
                </Stepper>
              </View>
            ))}
            <Row label="Total" value={money.format(total)} />
          </View>
        )}
      </Card>

      <Card>
        <Text accessibilityRole="header" style={[styles.subtitle, { color: colors.text }]}>
          Vendedor y cliente
        </Text>
        <Choices<Seller>
          label="Vendedor"
          query={sellers}
          empty="No hay vendedores activos"
          selected={sellerId}
          name={(item) => item.name}
          onSelect={(id) => edit(() => setSellerId(id))}
        />
        {buyer ? (
          <View style={styles.line}>
            <Text style={{ color: colors.text }}>Cliente: {buyer.name}</Text>
            <Button title="Quitar cliente" variant="outline" onPress={() => edit(() => setBuyer(null))} />
          </View>
        ) : (
          <CustomerPicker onSelect={(customer) => edit(() => setBuyer(customer))} />
        )}
      </Card>

      <Card>
        <Text accessibilityRole="header" style={[styles.subtitle, { color: colors.text }]}>
          Cobro
        </Text>
        <View accessibilityRole="radiogroup" accessibilityLabel="Forma de pago" style={styles.choices}>
          {(['PAID', 'CREDIT'] as const).map((option) => (
            <Choice
              key={option}
              label={option === 'PAID' ? 'Pagada' : 'A crédito'}
              checked={mode === option}
              onPress={() => edit(() => setMode(option))}
            />
          ))}
        </View>
        {mode === 'CREDIT' && (
          <>
            <Text style={{ color: colors.textMuted }}>
              Lo que no se pague ahora queda como saldo por cobrar. Registra solo el pago inicial, si lo hay.
            </Text>
            <View style={styles.field}>
              <Text style={[styles.label, { color: colors.text }]}>Vencimiento</Text>
              <TextInput
                accessibilityLabel="Vencimiento"
                placeholder="DD/MM/AAAA"
                placeholderTextColor={colors.textMuted}
                keyboardType="numbers-and-punctuation"
                value={dueText}
                onChangeText={(text) => edit(() => setDueText(text))}
                style={inputStyle}
              />
            </View>
          </>
        )}
        {methods.isError && <Text style={{ color: colors.destructive }}>{failureOf(methods.error)}</Text>}
        {payments.map((row, index) => (
          <PaymentFields
            key={row.id}
            number={index + 1}
            methods={methods.data ?? []}
            selected={methodOf(row)}
            amountText={row.amountText}
            placeholder={mode === 'PAID' && payments.length === 1 ? money.format(total) : '$ 0'}
            removable={payments.length > 1 || mode === 'CREDIT'}
            onChange={(change) =>
              edit(() => setPayments((rows) => rows.map((item) => (item.id === row.id ? { ...item, ...change } : item))))
            }
            onRemove={() => edit(() => setPayments((rows) => rows.filter((item) => item.id !== row.id)))}
          />
        ))}
        <Button
          title="Agregar medio de pago"
          variant="outline"
          onPress={() =>
            edit(() =>
              setPayments((rows) => [
                ...rows,
                { id: (rows.at(-1)?.id ?? -1) + 1, paymentMethodId: null, amountText: '' },
              ]),
            )
          }
        />

        {failure && (
          <Text accessibilityRole="alert" style={[styles.error, { color: colors.destructive }]}>
            {failure}
          </Text>
        )}
        {shortages.map((shortage) => (
          <Text key={shortage.productId} style={{ color: colors.destructive }}>
            {shortage.productName}: pides {shortage.requested}, quedan {shortage.available}
          </Text>
        ))}
        <Button
          title={retry ? 'Reintentar' : mode === 'PAID' ? 'Cobrar' : 'Dejar a crédito'}
          loading={create.isPending}
          onPress={submit}
        />
      </Card>
    </>
  );
}

function SaleDone({ sale, onNext }: { sale: Sale; onNext: () => void }) {
  const colors = useColors();
  return (
    <Card>
      <Text style={{ color: colors.primary }}>Venta registrada</Text>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        Venta {sale.saleNumber}
      </Text>
      <Row label="Total" value={money.format(sale.total)} />
      {sale.status === 'CREDIT' && <Row label="Saldo por cobrar" value={money.format(sale.balance)} />}
      <Button title="Nueva venta" onPress={onNext} />
    </Card>
  );
}

function ProductPicker({ onAdd }: { onAdd: (product: Parameters<typeof addOne>[1]) => void }) {
  const colors = useColors();
  const [text, setText] = useState('');
  const search = useSettled(text.trim());
  const found = useProductSearch(search);

  return (
    <View style={styles.field}>
      <TextInput
        accessibilityLabel="Buscar producto"
        placeholder="Nombre, SKU o código"
        placeholderTextColor={colors.textMuted}
        autoCorrect={false}
        value={text}
        onChangeText={setText}
        style={[styles.input, { borderColor: colors.border, color: colors.text }]}
      />
      {search.length > 0 && found.isError && <Text style={{ color: colors.destructive }}>{failureOf(found.error)}</Text>}
      {search.length > 0 &&
        found.data?.map((product) => {
          const out = product.currentStock <= 0;
          return (
            <Pressable
              key={product.id}
              accessibilityRole="button"
              accessibilityLabel={`Agregar ${product.name}`}
              accessibilityState={{ disabled: out }}
              disabled={out}
              onPress={() => onAdd(product)}
              style={[styles.result, { borderColor: colors.border }, out && styles.disabled]}>
              <View style={styles.lineText}>
                <Text style={[styles.name, { color: colors.text }]}>{product.name}</Text>
                <Text style={{ color: colors.textMuted }}>
                  {money.format(product.salePrice)}
                  {out ? '' : ` · ${product.currentStock} disponibles`}
                </Text>
              </View>
              {out ? (
                <Text style={[styles.badge, { backgroundColor: colors.warning, color: colors.warningText }]}>Sin stock</Text>
              ) : (
                <Text style={[styles.add, { color: colors.primary }]}>+</Text>
              )}
            </Pressable>
          );
        })}
      {search.length > 0 && found.data?.length === 0 && (
        <Text style={{ color: colors.textMuted }}>Ningún producto coincide con la búsqueda</Text>
      )}
    </View>
  );
}

function CustomerPicker({ onSelect }: { onSelect: (customer: { id: string; name: string }) => void }) {
  const colors = useColors();
  const [text, setText] = useState('');
  const search = useSettled(text.trim());
  const found = useCustomerSearch(search);
  const nameOf = (customer: Customer) => `${customer.firstName} ${customer.lastName}`.trim();

  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.text }]}>Cliente (opcional)</Text>
      <TextInput
        accessibilityLabel="Buscar cliente"
        placeholder="Nombre, documento o teléfono"
        placeholderTextColor={colors.textMuted}
        autoCorrect={false}
        value={text}
        onChangeText={setText}
        style={[styles.input, { borderColor: colors.border, color: colors.text }]}
      />
      {search.length > 0 &&
        found.data?.map((customer) => (
          <Pressable
            key={customer.id}
            accessibilityRole="button"
            accessibilityLabel={`Elegir ${nameOf(customer)}`}
            onPress={() => onSelect({ id: customer.id, name: nameOf(customer) })}
            style={[styles.result, { borderColor: colors.border }]}>
            <Text style={{ color: colors.text }}>{nameOf(customer)}</Text>
          </Pressable>
        ))}
    </View>
  );
}

function PaymentFields({
  number,
  methods,
  selected,
  amountText,
  placeholder,
  removable,
  onChange,
  onRemove,
}: {
  number: number;
  methods: PaymentMethod[];
  selected: string | null;
  amountText: string;
  placeholder: string;
  removable: boolean;
  onChange: (change: Partial<Pick<PaymentRow, 'paymentMethodId' | 'amountText'>>) => void;
  onRemove: () => void;
}) {
  const colors = useColors();
  return (
    <View style={[styles.payment, { borderColor: colors.border }]}>
      <View accessibilityRole="radiogroup" accessibilityLabel={`Medio del pago ${number}`} style={styles.choices}>
        {methods.map((method) => (
          <Choice
            key={method.id}
            label={method.name}
            accessibilityLabel={`${method.name}, pago ${number}`}
            checked={selected === method.id}
            onPress={() => onChange({ paymentMethodId: method.id })}
          />
        ))}
      </View>
      <TextInput
        accessibilityLabel={`Monto del pago ${number}`}
        keyboardType="decimal-pad"
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        value={amountText}
        onChangeText={(text) => onChange({ amountText: text })}
        style={[styles.input, { borderColor: colors.border, color: colors.text }]}
      />
      {removable && (
        <Button title="Quitar pago" accessibilityLabel={`Quitar pago ${number}`} variant="outline" onPress={onRemove} />
      )}
    </View>
  );
}

/** One radio of a group of choices. */
function Choice({
  label,
  accessibilityLabel,
  checked,
  onPress,
}: {
  label: string;
  accessibilityLabel?: string;
  checked: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ checked }}
      onPress={onPress}
      style={[styles.choice, { borderColor: checked ? colors.primary : colors.border }]}>
      <Text style={{ color: colors.text }}>{label}</Text>
    </Pressable>
  );
}

/** A group of radios over a catalogue the API lists. */
function Choices<Item extends { id: string }>({
  label,
  query,
  empty,
  selected,
  name,
  onSelect,
}: {
  label: string;
  query: { data?: Item[] | undefined; isError: boolean; error: Error | null; refetch: () => unknown };
  empty: string;
  selected: string | null;
  name: (item: Item) => string;
  onSelect: (id: string) => void;
}) {
  const colors = useColors();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
      {query.error && !query.data ? (
        <>
          <Text style={{ color: colors.destructive }}>{failureOf(query.error)}</Text>
          <Button title="Reintentar" variant="outline" onPress={() => void query.refetch()} />
        </>
      ) : !query.data ? (
        <ActivityIndicator color={colors.primary} />
      ) : query.data.length === 0 ? (
        <Text style={{ color: colors.textMuted }}>{empty}</Text>
      ) : (
        <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.choices}>
          {query.data.map((item) => (
            <Choice key={item.id} label={name(item)} checked={selected === item.id} onPress={() => onSelect(item.id)} />
          ))}
        </View>
      )}
    </View>
  );
}

/** − and + around a quantity. */
function Stepper({
  label,
  onPress,
  children,
}: {
  label: string;
  onPress: (delta: 1 | -1) => void;
  children: React.ReactNode;
}) {
  const colors = useColors();
  const step = (delta: 1 | -1, sign: string, verb: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${verb} ${label}`}
      onPress={() => onPress(delta)}
      style={[styles.step, { borderColor: colors.border }]}>
      <Text style={[styles.name, { color: colors.text }]}>{sign}</Text>
    </Pressable>
  );
  return (
    <View style={styles.stepper}>
      {step(-1, '−', 'Quitar')}
      {children}
      {step(1, '+', 'Sumar')}
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 20, fontWeight: '600' },
  subtitle: { fontSize: 17, fontWeight: '600' },
  list: { gap: 12 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  lineText: { flex: 1, gap: 2 },
  name: { fontSize: 15, fontWeight: '500' },
  quantity: { minWidth: 28, textAlign: 'center', fontSize: 16, fontWeight: '600' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  step: { width: 40, height: 40, borderWidth: 1, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center' },
  field: { gap: 8 },
  label: { fontSize: 14, fontWeight: '500' },
  input: { borderWidth: 1, borderRadius: radius.control, minHeight: 44, paddingHorizontal: 12, fontSize: 16 },
  result: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: radius.control, padding: 12, gap: 8 },
  add: { fontSize: 22, fontWeight: '600' },
  badge: { fontSize: 12, fontWeight: '500', borderRadius: radius.control, paddingHorizontal: 8, paddingVertical: 2 },
  disabled: { opacity: 0.5 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { borderWidth: 1, borderRadius: radius.control, paddingHorizontal: 12, paddingVertical: 10 },
  payment: { borderWidth: 1, borderRadius: radius.control, padding: 12, gap: 8 },
  error: { fontSize: 14 },
});
