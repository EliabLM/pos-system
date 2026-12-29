import { ApiClientError } from '@pos/api-client';
import type { CreateSaleRequest, PendingSale, Sale, Seller } from '@pos/dto-types';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Text, TextInput, View } from 'react-native';

import { missingText, pendingStatusLabel } from '@/features/pending-sales/format';
import { rereadPendingSales, useRequestApproval, useSalesToApproveCount } from '@/features/pending-sales/use-pending-sales';
import { useMe } from '@/features/session/app-session';
import { InDoubt } from '@/features/session/in-doubt';
import { useLeaveWarning } from '@/features/session/leave-warning';
import { failureOf } from '@/features/shift/failure';
import { money, parseAmount } from '@/features/shift/format';
import { parseDay } from '@/features/shift/parse-day';
import { Row } from '@/features/shift/row';
import { useCurrentShift } from '@/features/shift/use-shift';
import { Button } from '@/ui/button';
import { Card, Screen } from '@/ui/screen';
import { useColors } from '@/ui/theme';
import { addOne, changeQuantity, checkPayments, totalOf, type Cart, type SaleMode } from './cart';
import { Choice, Choices, PaymentFields, Stepper } from './controls';
import { CreditWarningNotice } from './credit-warning-notice';
import { CustomerPicker, ProductPicker } from './pickers';
import { StockApprovalModal } from './stock-approval-modal';
import { styles } from './styles';
import { rereadAfterSale, useCreateSale, usePaymentMethods, useSellers } from './use-sell';

export function SellScreen() {
  const colors = useColors();
  const router = useRouter();
  const current = useCurrentShift();

  let content;
  if (current.isPending) {
    content = <ActivityIndicator color={colors.primary} />;
  } else if (current.data === undefined) {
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

  return (
    <Screen>
      <SalesToApproveButton />
      <Button title="Ver ventas" variant="outline" onPress={() => router.push('/sales')} />
      {content}
    </Screen>
  );
}

function SalesToApproveButton() {
  const router = useRouter();
  const { data: me } = useMe();
  const owner = me?.role === 'OWNER';
  const waiting = useSalesToApproveCount(owner).data;

  if (!owner) return null;
  return (
    <Button
      title={waiting ? `Ventas por aprobar (${waiting})` : 'Ventas por aprobar'}
      variant={waiting ? 'primary' : 'outline'}
      onPress={() => router.push('/pending-sales')}
    />
  );
}

interface PaymentRow {
  id: number;
  paymentMethodId: string | null;
  amountText: string;
}

const firstPayment = (): PaymentRow[] => [{ id: 0, paymentMethodId: null, amountText: '' }];

function SaleForm() {
  const colors = useColors();
  const create = useCreateSale();
  const request = useRequestApproval();
  const { data: me } = useMe();
  const mayAsk = me?.role === 'ADMIN';
  const sellers = useSellers();
  const methods = usePaymentMethods();
  const [cart, setCart] = useState<Cart>([]);
  const [sellerId, setSellerId] = useState<string | null>(null);
  const [buyer, setBuyer] = useState<{ id: string; name: string } | null>(null);
  const [mode, setMode] = useState<SaleMode>('PAID');
  const [payments, setPayments] = useState<PaymentRow[]>(firstPayment);
  const [dueText, setDueText] = useState('');
  const [invalid, setInvalid] = useState<string | null>(null);

  const locked = create.locked || request.locked;
  useLeaveWarning(locked);

  function edit(change: () => void) {
    if (locked) return;
    change();
    setInvalid(null);
    create.reset();
    request.reset();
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
    request.reset();
  }

  if (request.isSuccess) return <PendingDone pending={request.data} onNext={startOver} />;
  if (create.isSuccess) return <SaleDone sale={create.data} onNext={startOver} />;

  const defaultMethod = methods.data?.find((method) => method.type === 'CASH') ?? methods.data?.[0];
  const methodOf = (row: PaymentRow) => {
    if (row.paymentMethodId === null) return defaultMethod?.id ?? null;
    return methods.data?.some((method) => method.id === row.paymentMethodId) ? row.paymentMethodId : null;
  };
  const total = totalOf(cart);
  const shortages = !invalid && create.error instanceof ApiClientError ? (create.error.problem.shortages ?? []) : [];
  const leftOf = new Map(shortages.map((shortage) => [shortage.productId, shortage.available]));
  const availableOf = (line: Cart[number]) => leftOf.get(line.productId) ?? line.available;
  const short = mayAsk && cart.some((line) => line.quantity > availableOf(line));
  const toApprove = me?.role === 'OWNER' && !create.variables?.approveWithoutStock ? shortages : [];

  function body(): CreateSaleRequest | null {
    const fail = (message: string) => {
      setInvalid(message);
      return null;
    };
    if (cart.length === 0) return fail('Agrega al menos un producto');
    if (!sellerId) return fail('Elige el vendedor');
    if (mode === 'CREDIT' && !buyer) return fail('Elige el cliente: una venta a crédito necesita saber a quién cobrarle');
    const dueDate = mode === 'CREDIT' ? parseDay(dueText) : null;
    if (mode === 'CREDIT' && !dueDate) return fail('Escribe la fecha de vencimiento (DD/MM/AAAA)');
    const drafts = payments.map((row) => ({
      paymentMethodId: methodOf(row) ?? '',
      amount: parseAmount(row.amountText),
      empty: row.amountText.trim() === '',
    }));
    if (drafts.some((draft) => !draft.paymentMethodId)) return fail('Elige el medio de cada pago');
    const checked = checkPayments(mode, total, drafts, (amount) => money.format(amount));
    if (!checked.ok) return fail(checked.message);
    setInvalid(null);
    return {
      sellerId,
      ...(buyer ? { customerId: buyer.id } : {}),
      status: mode,
      ...(dueDate ? { dueDate } : {}),
      items: cart.map((line) => ({ productId: line.productId, quantity: line.quantity, unitPrice: line.unitPrice })),
      payments: checked.payments,
    };
  }

  function approve() {
    if (create.variables) create.mutate({ ...create.variables, approveWithoutStock: true });
  }

  function reject() {
    edit(() =>
      setCart((items) => items.map((line) => ({ ...line, available: availableOf(line) }))),
    );
  }

  function submit() {
    const sale = body();
    if (!sale) return;
    if (short) {
      request.mutate(sale);
    } else {
      create.mutate(sale);
    }
  }

  const doubtful = create.inDoubt ? create : request.inDoubt ? request : null;
  const attempt = doubtful ?? (short ? request : create);
  const failure = invalid ?? (attempt.isError ? failureOf(attempt.error) : null);
  const inputStyle = [styles.input, { borderColor: colors.border, color: colors.text }];

  return (
    <>
      <Card>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          Nueva venta
        </Text>
        <ProductPicker disabled={locked} onAdd={(product) => edit(() => setCart((items) => addOne(items, product)))} />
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
                  {line.quantity > availableOf(line) && (
                    <Text style={{ color: colors.destructive }}>{missingText(line.quantity, availableOf(line))}</Text>
                  )}
                </View>
                <Stepper
                  label={`uno de ${line.name}`}
                  disabled={locked}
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
          disabled={locked}
          name={(item) => item.name}
          onSelect={(id) => edit(() => setSellerId(id))}
        />
        {buyer ? (
          <View style={styles.line}>
            <Text style={{ color: colors.text }}>Cliente: {buyer.name}</Text>
            {!locked && <Button title="Quitar cliente" variant="outline" onPress={() => edit(() => setBuyer(null))} />}
          </View>
        ) : (
          <CustomerPicker required={mode === 'CREDIT'} disabled={locked} onSelect={(customer) => edit(() => setBuyer(customer))} />
        )}
        <CreditWarningNotice customerId={buyer?.id ?? null} credit={mode === 'CREDIT'} forApproval={short} />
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
              disabled={locked}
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
                editable={!locked}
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
            disabled={locked}
            onChange={(change) =>
              edit(() => setPayments((rows) => rows.map((item) => (item.id === row.id ? { ...item, ...change } : item))))
            }
            onRemove={() => edit(() => setPayments((rows) => rows.filter((item) => item.id !== row.id)))}
          />
        ))}
        {!locked && (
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
        )}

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
        {short && (
          <Text style={{ color: colors.text }}>
            No hay stock suficiente: el propietario debe aprobar esta venta. No se cobra ni se entrega nada mientras
            espera.
          </Text>
        )}
        {doubtful ? (
          <InDoubt
            write={doubtful}
            review="las ventas"
            reread={doubtful === request ? rereadPendingSales : rereadAfterSale}
            onDiscarded={startOver}
          />
        ) : (
          <Button
            title={short ? 'Enviar para aprobación' : mode === 'PAID' ? 'Cobrar' : 'Dejar a crédito'}
            loading={create.isPending || request.isPending}
            onPress={submit}
          />
        )}
      </Card>

      {toApprove.length > 0 && <StockApprovalModal shortages={toApprove} onApprove={approve} onReject={reject} />}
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

function PendingDone({ pending, onNext }: { pending: PendingSale; onNext: () => void }) {
  const colors = useColors();
  return (
    <Card>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        Venta enviada para aprobación
      </Text>
      <Row label="Estado" value={pendingStatusLabel(pending.status)} />
      <Row label="Total" value={money.format(pending.total)} />
      <Text style={{ color: colors.textMuted }}>
        No entregues los productos ni cobres hasta que el propietario la apruebe. Su estado está en «Ver ventas».
      </Text>
      <Button title="Nueva venta" onPress={onNext} />
    </Card>
  );
}
