import type { Purchase, SupplierDiscount } from '@pos/dto-types';
import { useState } from 'react';
import { Text } from 'react-native';

import { announce } from '@/features/expenses/notice';
import { typedAmount } from '@/features/expenses/format';
import { InDoubt } from '@/features/session/in-doubt';
import { useLeaveWarning } from '@/features/session/leave-warning';
import { failureOf } from '@/features/shift/failure';
import { parseAmount } from '@/features/shift/format';
import { Button } from '@/ui/button';
import { useColors } from '@/ui/theme';
import { Aside, FormSheet, TextField } from './form-sheet';
import { changedDiscount, discountEditLimit, discountErrors } from './purchase-discounts';
import { purchaseMoney } from './purchase-payments';
import { rereadPurchases } from './use-change-purchases';
import { useRecordDiscount, useUpdateDiscount } from './use-purchase-payables';

interface DiscountSheetProps {
  purchase: Purchase;
  discount?: SupplierDiscount;
  onDelete?: (discount: SupplierDiscount) => void;
  onClose: () => void;
}

export function DiscountSheet({ purchase, discount, onDelete, onClose }: DiscountSheetProps) {
  const colors = useColors();
  const limit = discount ? discountEditLimit(purchase, discount.amount) : purchase.balance;
  const record = useRecordDiscount(purchase.id);
  const update = useUpdateDiscount(purchase.id);
  const write = discount ? update : record;
  const locked = discount ? update.isPending : record.locked;
  useLeaveWarning(record.locked);

  const [amountText, setAmountText] = useState(discount ? typedAmount.format(discount.amount) : '');
  const [reason, setReason] = useState(discount?.reason ?? '');
  const [submitted, setSubmitted] = useState(false);

  const amount = parseAmount(amountText) ?? NaN;
  const errors = discountErrors({ amount, reason }, limit);
  const shown = (field: keyof typeof errors) => (submitted ? errors[field] : null);

  const edit = (set: (value: string) => void) => (value: string) => {
    if (locked) return;
    write.reset();
    set(value);
  };

  function save() {
    setSubmitted(true);
    if (Object.values(errors).some(Boolean) || locked) return;
    if (!discount) {
      record.mutate(
        { amount, reason: reason.trim() },
        {
          onSuccess: ({ purchase: saved }) => {
            announce(`Rebaja registrada. Saldo: ${purchaseMoney(saved.balance)}.`);
            onClose();
          },
        },
      );
      return;
    }
    const changes = changedDiscount(discount, { amount, reason });
    if (Object.keys(changes).length === 0) return onClose();
    update.mutate(
      { discountId: discount.id, changes },
      {
        onSuccess: ({ purchase: saved }) => {
          announce(`Rebaja corregida. Saldo: ${purchaseMoney(saved.balance)}.`);
          onClose();
        },
      },
    );
  }

  return (
    <FormSheet title={discount ? 'Editar rebaja' : 'Registrar rebaja'} locked={locked} onClose={onClose}>
      <TextField
        label="Monto"
        required
        keyboardType="decimal-pad"
        placeholder="$ 0"
        editable={!locked}
        value={amountText}
        onChangeText={edit(setAmountText)}
        error={shown('amount')}
        hint={`No puede pasar del saldo: ${purchaseMoney(limit)}`}
      />
      <TextField
        label="Motivo"
        required
        maxLength={500}
        editable={!locked}
        value={reason}
        onChangeText={edit(setReason)}
        error={shown('reason')}
      />
      <Aside>
        Baja el saldo, pero no es un pago. No cambia el stock ni el costo: lo que devuelvas sácalo con una Salida. Si hay plan,
        cambian las últimas cuotas.
      </Aside>
      {write.isError && (
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          {failureOf(write.error)}
        </Text>
      )}
      {!discount && record.inDoubt ? (
        <InDoubt write={record} review={`las rebajas ${purchase.kind === 'OPENING_BALANCE' ? 'del saldo inicial' : 'de la compra'}`} reread={rereadPurchases} onDiscarded={onClose} />
      ) : (
        <>
          <Button title={locked ? 'Guardando...' : discount ? 'Guardar cambios' : 'Guardar rebaja'} loading={locked} onPress={save} />
          {discount && onDelete && (
            <Button title="Borrar rebaja" variant="danger" disabled={locked} onPress={() => onDelete(discount)} />
          )}
        </>
      )}
    </FormSheet>
  );
}
