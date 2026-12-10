import type { PaymentMethod } from '@pos/dto-types';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';

import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { useColors } from '@/ui/theme';
import { styles } from './styles';

/** The method and amount of one payment of the sale. */
export function PaymentFields({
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
  onChange: (change: { paymentMethodId?: string; amountText?: string }) => void;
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
export function Choice({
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
export function Choices<Item extends { id: string }>({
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
export function Stepper({
  label,
  onPress,
  children,
}: {
  label: string;
  onPress: (delta: 1 | -1) => void;
  children: ReactNode;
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
