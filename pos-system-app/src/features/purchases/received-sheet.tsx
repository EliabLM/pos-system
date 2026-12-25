import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/ui/button';
import { radius, useColors } from '@/ui/theme';
import { FormSheet } from './form-sheet';
import type { Received } from './receive-sheet';
import { receivedMessage, receiveDay } from './receive-payment';

export function ReceivedSheet({ received, today, onClose }: { received: Received; today: string; onClose: () => void }) {
  const colors = useColors();
  const { belowCost } = received;
  const message = receivedMessage(received, (value) => receiveDay(value, today));
  const count = belowCost.length;

  return (
    <FormSheet title="Compra recibida" onClose={onClose}>
      <Text style={{ color: colors.text, fontSize: 16 }}>El inventario se actualizó. {message}</Text>
      {count > 0 && (
        <View style={[styles.card, { backgroundColor: colors.destructiveWash, borderColor: colors.destructiveSoft }]}>
          <Text accessibilityRole="alert" style={[styles.headline, { color: colors.down }]}>
            {count === 1 ? '1 producto quedó bajo el costo' : `${count} productos quedaron bajo el costo`}
          </Text>
          <Text style={{ color: colors.textMuted, fontSize: 13 }}>{belowCost.map((item) => item.name).join(' · ')}</Text>
        </View>
      )}
      {count > 0 && (
        <Button
          title="Ver los productos"
          onPress={() => {
            onClose();
            router.push({ pathname: '/products', params: { belowCost: 'true' } });
          }}
        />
      )}
      <Button title="Listo" variant={count > 0 ? 'outline' : 'primary'} onPress={onClose} />
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.card, padding: 14, gap: 4 },
  headline: { fontSize: 16, fontWeight: '700' },
});
