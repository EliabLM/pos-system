import type { Purchase } from '@pos/dto-types';
import { Text } from 'react-native';

import { Sheet } from '@/features/products/sheet';
import { Button } from '@/ui/button';
import { useColors } from '@/ui/theme';
import { purchaseMoney } from './purchase-payments';

export function CancelBlockedSheet({ purchase, onClose }: { purchase: Purchase; onClose: () => void }) {
  const colors = useColors();
  const one = purchase.payments.length === 1;
  return (
    <Sheet title="Todavía no se puede cancelar" onClose={onClose}>
      <Text style={{ color: colors.text, fontSize: 15 }}>
        {one
          ? `La ${purchase.purchaseNumber} tiene un anticipo de ${purchaseMoney(purchase.paid)}. Bórralo primero (o pide la devolución al proveedor) y después cancela la compra.`
          : `La ${purchase.purchaseNumber} tiene anticipos por ${purchaseMoney(purchase.paid)}. Bórralos primero (o pide la devolución al proveedor) y después cancela la compra.`}
      </Text>
      <Button title="Entendido" variant="outline" onPress={onClose} />
    </Sheet>
  );
}
