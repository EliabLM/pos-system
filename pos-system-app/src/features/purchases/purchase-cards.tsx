import type { Purchase, SupplierDiscount, SupplierPayment } from '@pos/dto-types';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { dayKey } from '@/features/audit/format';
import { dateTime } from '@/features/shift/format';
import { Row } from '@/features/shift/row';
import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { installmentNote, planDescription, type Installment } from './payment-plan';
import { payableNow, purchaseMoney, purchaseStateOf } from './purchase-payments';
import { photosOf } from './receipt-photos';
import { purchaseDayOf, StatusBadge } from './status';
import { useReceiptsEnabled } from './use-receipt-photos';

function Panel({ children }: { children: React.ReactNode }) {
  const colors = useColors();
  return <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border }]}>{children}</View>;
}

function Heading({ title, aside, action }: { title: string; aside?: string; action?: React.ReactNode }) {
  const colors = useColors();
  return (
    <View style={styles.heading}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        {title}
      </Text>
      {aside && <Text style={{ color: colors.textMuted, fontSize: 13 }}>{aside}</Text>}
      {action}
    </View>
  );
}

function IconAction({ label, icon, color, onPress }: { label: string; icon: SymbolViewProps['name']; color: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={{ top: 6, bottom: 6 }} onPress={onPress} style={styles.action}>
      <SymbolView name={icon} tintColor={color} size={20} />
    </Pressable>
  );
}

const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

export function StateCard({ purchase }: { purchase: Purchase }) {
  const colors = useColors();
  const state = purchaseStateOf(purchase);
  return (
    <Panel>
      <View accessible accessibilityLabel={`Estado: ${state.label}`} style={styles.status}>
        <Text style={{ color: colors.textMuted }}>Estado</Text>
        <StatusBadge purchase={purchase} />
      </View>
      <Row label="Proveedor" value={purchase.supplier.name} />
      {purchase.kind === 'OPENING_BALANCE' ? (
        purchase.notes && <Row label="Nota" value={purchase.notes} />
      ) : (
        <>
          <Row label="Fecha" value={dateTime.format(new Date(purchase.purchaseDate))} />
          {purchase.notes && <Text style={{ color: colors.textMuted }}>{purchase.notes}</Text>}
        </>
      )}
    </Panel>
  );
}

function ReceiptMark({ payment, noun, onPress }: { payment: SupplierPayment; noun: string; onPress: () => void }) {
  const colors = useColors();
  const total = payment.receipts.length;
  const day = purchaseDayOf(payment.paymentDate);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={total > 0 ? `Soporte del ${noun} del ${day}: ${photosOf(total)}` : `Agregar soporte al ${noun} del ${day}`}
      hitSlop={{ top: 6, bottom: 6 }}
      onPress={onPress}
      style={styles.mark}>
      {total > 0 ? (
        <>
          <SymbolView name={{ ios: 'photo', android: 'image', web: 'image' }} tintColor={colors.textMuted} size={20} />
          <Text style={{ color: colors.textMuted, fontSize: 14 }}>{total}</Text>
        </>
      ) : (
        <SymbolView name={{ ios: 'camera', android: 'photo_camera', web: 'photo_camera' }} tintColor={colors.textMuted} size={20} />
      )}
    </Pressable>
  );
}

interface PaymentsCardProps {
  purchase: Purchase;
  onReceipts: (payment: SupplierPayment) => void;
  onEdit: (payment: SupplierPayment) => void;
  onDelete: (payment: SupplierPayment) => void;
}

export function PaymentsCard({ purchase, onReceipts, onEdit, onDelete }: PaymentsCardProps) {
  const colors = useColors();
  const receiptsEnabled = useReceiptsEnabled();
  const advance = purchase.status === 'PENDING';
  const noun = advance ? 'anticipo' : 'pago';
  const untracked = purchase.paymentStatus === 'NO_PAYMENT_DATA';
  const received = purchase.status === 'RECEIVED' && !untracked;
  const opening = purchase.kind === 'OPENING_BALANCE';
  const empty = advance
    ? 'Todavía no hay anticipos.'
    : opening
      ? 'Si ya le pagaste algo, anótalo con su fecha real.'
      : purchase.stillOwed
        ? 'Anota los pagos que ya hiciste, con su fecha real.'
        : 'Todavía no hay pagos.';

  return (
    <Panel>
      <Heading
        title={advance ? 'Anticipos' : 'Pagos'}
        aside={
          receiptsEnabled
            ? '= tiene soporte'
            : purchase.payments.length > 0
              ? count(purchase.payments.length, 'pago', 'pagos')
              : undefined
        }
      />
      {advance && (
        <Text style={{ color: colors.textMuted, fontSize: 13 }}>Pagos antes de recibirla. Al recibirla, el saldo ya los descuenta.</Text>
      )}
      {purchase.payments.length === 0 && !untracked && <Text style={{ color: colors.textMuted }}>{empty}</Text>}
      {purchase.payments.map((payment) => (
        <View key={payment.id} style={[styles.line, { borderTopColor: colors.border }]}>
          <View style={styles.lineText}>
            <Text style={[styles.name, { color: colors.text }]}>{payment.paymentMethod.name}</Text>
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>
              {[purchaseDayOf(payment.paymentDate), payment.notes].filter(Boolean).join(' · ')}
            </Text>
          </View>
          <Text style={[styles.name, { color: colors.text }]}>{purchaseMoney(payment.amount)}</Text>
          {(receiptsEnabled || payment.receipts.length > 0) && (
            <ReceiptMark payment={payment} noun={noun} onPress={() => onReceipts(payment)} />
          )}
          <IconAction
            label={`Editar ${noun} del ${purchaseDayOf(payment.paymentDate)}`}
            icon={{ ios: 'pencil', android: 'edit', web: 'edit' }}
            color={colors.textMuted}
            onPress={() => onEdit(payment)}
          />
          <IconAction
            label={`Borrar ${noun} del ${purchaseDayOf(payment.paymentDate)}`}
            icon={{ ios: 'trash', android: 'delete', web: 'delete' }}
            color={colors.destructive}
            onPress={() => onDelete(payment)}
          />
        </View>
      ))}
      <View style={[styles.totals, { borderTopColor: colors.border }]}>
        <Row label={opening ? 'Monto' : 'Total'} value={purchaseMoney(purchase.total)} strong={!advance && !received} />
        {advance && (
          <>
            <Row label="Anticipos" value={purchaseMoney(purchase.paid)} />
            <View style={[styles.totals, { borderTopColor: colors.border }]}>
              <Row label="Faltará al recibirla" value={purchaseMoney(payableNow(purchase) ?? 0)} strong />
              <Text style={{ color: colors.textMuted, fontSize: 13 }}>Una compra pendiente no cuenta como deuda: todavía la puedes cancelar.</Text>
            </View>
          </>
        )}
        {received && (
          <>
            <Row label="Pagado" value={purchaseMoney(purchase.paid)} />
            {purchase.discounted > 0 && <Row label="Rebajas" value={purchaseMoney(purchase.discounted)} />}
            <View style={[styles.totals, { borderTopColor: colors.border }]}>
              <Row
                label="Saldo por pagar"
                value={purchaseMoney(purchase.balance)}
                strong
                color={purchase.balance === 0 ? colors.successText : undefined}
              />
              {purchase.overdue > 0 && <Row label="Vencido" value={purchaseMoney(purchase.overdue)} strong color={colors.down} />}
            </View>
          </>
        )}
      </View>
    </Panel>
  );
}

export function PlanCard({ purchase, onEdit }: { purchase: Purchase; onEdit: () => void }) {
  const colors = useColors();
  const today = dayKey(new Date());
  const { plan, installments } = purchase;
  const canEdit = purchase.balance > 0;
  const looks: Record<Installment['status'], { label: string; color: string; backgroundColor: string; dot: string }> = {
    PAID: { label: 'Pagada', color: colors.successText, backgroundColor: colors.success, dot: colors.primary },
    OVERDUE: { label: 'Vencida', color: colors.down, backgroundColor: colors.destructiveSoft, dot: colors.down },
    UPCOMING: { label: 'Por venir', color: colors.text, backgroundColor: colors.track, dot: colors.border },
  };

  return (
    <Panel>
      <Heading
        title="Plan de pagos"
        action={
          plan && canEdit ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Cambiar plan" hitSlop={8} onPress={onEdit}>
              <Text style={{ color: colors.successText, fontSize: 15 }}>Cambiar</Text>
            </Pressable>
          ) : undefined
        }
      />
      <Text style={{ color: colors.textMuted, fontSize: 13 }}>
        {plan
          ? planDescription(plan, purchaseDayOf)
          : purchase.kind === 'OPENING_BALANCE'
            ? 'Sin plan: nunca sale vencido.'
            : purchase.stillOwed
              ? 'Sin plan: nunca sale vencida.'
              : 'Sin plan: la pagas cuando puedas. Suma a lo que debes, pero nunca sale vencida.'}
      </Text>
      {!plan && canEdit && <Button title="+ Definir plan" variant="outline" onPress={onEdit} />}
      {plan &&
        installments.map((installment) => {
          const look = looks[installment.status];
          const note = installmentNote(installment, { today, last: installments.length > 1 && installment.number === installments.length });
          return (
            <View
              key={installment.number}
              accessible
              accessibilityLabel={`Cuota ${installment.number}: ${purchaseDayOf(installment.dueDate)}, ${purchaseMoney(installment.amount)}, ${look.label}`}
              style={[styles.line, { borderTopColor: colors.border }]}>
              <View style={[styles.dot, { borderColor: look.dot, backgroundColor: installment.status === 'UPCOMING' ? 'transparent' : look.dot }]} />
              <View style={styles.lineText}>
                <Text style={[styles.name, { color: colors.text }]}>{purchaseDayOf(installment.dueDate)}</Text>
                {note !== '' && <Text style={{ color: colors.textMuted, fontSize: 13 }}>{note}</Text>}
              </View>
              <Text style={[styles.name, { color: installment.status === 'OVERDUE' ? colors.down : colors.text }]}>
                {purchaseMoney(installment.amount)}
              </Text>
              <Text style={[styles.badge, { color: look.color, backgroundColor: look.backgroundColor }]}>{look.label}</Text>
            </View>
          );
        })}
    </Panel>
  );
}

interface DiscountsCardProps {
  purchase: Purchase;
  onEdit: (discount: SupplierDiscount) => void;
  onDelete: (discount: SupplierDiscount) => void;
}

export function DiscountsCard({ purchase, onEdit, onDelete }: DiscountsCardProps) {
  const colors = useColors();
  return (
    <Panel>
      <Heading title="Rebajas" aside="No son pagos" />
      {purchase.discounts.length === 0 && (
        <Text style={{ color: colors.textMuted }}>Ninguna todavía. Si el proveedor te descuenta algo, anótalo aquí con su motivo.</Text>
      )}
      {purchase.discounts.map((discount) => (
        <View key={discount.id} style={[styles.line, { borderTopColor: colors.border }]}>
          <View style={styles.lineText}>
            <Text style={[styles.name, { color: colors.text }]}>{discount.reason}</Text>
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>{purchaseDayOf(discount.discountDate)}</Text>
          </View>
          <Text style={[styles.name, { color: colors.text }]}>{purchaseMoney(discount.amount)}</Text>
          <IconAction
            label={`Editar rebaja del ${purchaseDayOf(discount.discountDate)}`}
            icon={{ ios: 'pencil', android: 'edit', web: 'edit' }}
            color={colors.textMuted}
            onPress={() => onEdit(discount)}
          />
          <IconAction
            label={`Borrar rebaja del ${purchaseDayOf(discount.discountDate)}`}
            icon={{ ios: 'trash', android: 'delete', web: 'delete' }}
            color={colors.destructive}
            onPress={() => onDelete(discount)}
          />
        </View>
      ))}
    </Panel>
  );
}

export function ItemsCard({ purchase }: { purchase: Purchase }) {
  const colors = useColors();
  return (
    <Panel>
      {purchase.items.map((item) => (
        <View key={item.id} style={styles.item}>
          <View style={styles.lineText}>
            <Text style={[styles.name, { color: colors.textMuted }]}>{item.productName}</Text>
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>
              {item.quantity} × {purchaseMoney(item.unitCost)}
            </Text>
          </View>
          <Text style={[styles.name, { color: colors.text }]}>{purchaseMoney(item.subtotal)}</Text>
        </View>
      ))}
      {purchase.status === 'CANCELLED' && <Row label="Total" value={purchaseMoney(purchase.total)} />}
    </Panel>
  );
}

const styles = StyleSheet.create({
  panel: { borderWidth: 1, borderRadius: radius.card, padding: 16, gap: 10 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { fontSize: 17, fontWeight: '700' },
  status: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: 1, paddingTop: 10 },
  lineText: { flex: 1, gap: 2 },
  name: { fontSize: 15, fontWeight: '600' },
  action: { minWidth: 36, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  mark: { minWidth: 36, minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3 },
  totals: { gap: 4, borderTopWidth: 1, paddingTop: 10 },
  dot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1.5 },
  badge: { fontSize: 12, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.control, overflow: 'hidden' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
