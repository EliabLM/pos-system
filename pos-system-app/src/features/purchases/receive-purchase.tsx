import { useState } from 'react';
import { Text } from 'react-native';

import { isOutcomeUnknown } from '@/features/session/idempotent-mutation';
import { Button } from '@/ui/button';
import { Card } from '@/ui/screen';
import { useColors } from '@/ui/theme';
import type { useReceivePurchase } from './use-receive-purchase';

/** «Recibir», with a confirmation: a received compra cannot be undone from here. */
export function ReceivePurchase({ id, receive }: { id: string; receive: ReturnType<typeof useReceivePurchase> }) {
  const colors = useColors();
  const [asking, setAsking] = useState(false);

  if (!asking) return <Button title="Recibir" onPress={() => setAsking(true)} />;

  const retry = receive.isError && isOutcomeUnknown(receive.error);

  return (
    <Card>
      <Text style={{ color: colors.text }}>
        Cada producto suma su cantidad al stock. Confirma que llegó todo lo que dice la compra.
      </Text>
      <Button title={retry ? 'Reintentar' : 'Sí, recibir'} loading={receive.isPending} onPress={() => receive.mutate(id)} />
      {!receive.isPending && <Button title="Todavía no" variant="outline" onPress={() => setAsking(false)} />}
    </Card>
  );
}
