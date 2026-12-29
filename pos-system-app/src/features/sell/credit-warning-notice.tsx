import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';

import { radius, useColors } from '@/ui/theme';
import { CREDIT_WARNING_ERROR, creditWarningOf, creditWarningState, creditWarningText } from './credit-warning';
import { useCreditWarning } from './use-sell';

export function CreditWarningNotice({
  customerId,
  credit,
  forApproval,
}: {
  customerId: string | null;
  credit: boolean;
  forApproval: boolean;
}) {
  const colors = useColors();
  const query = useCreditWarning(customerId, credit);
  const state = creditWarningState({
    credit,
    customerId,
    isLoading: query.isPending && query.fetchStatus !== 'idle',
    isError: query.isError,
    data: query.data,
  });
  const spoken = state === 'warning' && query.data ? creditWarningText(query.data, forApproval).title : null;
  useEffect(() => {
    if (spoken) AccessibilityInfo.announceForAccessibility(spoken);
  }, [spoken]);
  if (state === 'none' || !customerId) return null;

  if (state === 'checking') {
    return (
      <Text accessibilityLiveRegion="polite" style={[styles.quiet, { color: colors.textMuted }]}>
        Revisando si debe algo...
      </Text>
    );
  }
  if (state === 'error') {
    return (
      <View accessibilityLiveRegion="polite" style={styles.quietRow}>
        <SymbolView
          name={{ ios: 'info.circle', android: 'info', web: 'info' }}
          tintColor={colors.textMuted}
          size={16}
        />
        <Text style={[styles.quiet, styles.fill, { color: colors.textMuted }]}>{CREDIT_WARNING_ERROR}</Text>
      </View>
    );
  }
  const warning = creditWarningOf(query.data);
  if (!warning) return null;
  const { title, hint } = creditWarningText(warning, forApproval);
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.box, { backgroundColor: colors.warning, borderColor: colors.amber }]}>
      <View style={styles.titleRow}>
        <SymbolView
          name={{ ios: 'exclamationmark.triangle', android: 'warning', web: 'warning' }}
          tintColor={colors.warningText}
          size={18}
        />
        <Text style={[styles.title, styles.fill, { color: colors.warningText }]}>{title}</Text>
      </View>
      <Text style={{ color: colors.warningText }}>{hint}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Ver cuenta"
        hitSlop={8}
        onPress={() => router.push({ pathname: '/accounts-receivable/[target]', params: { target: customerId } })}>
        <Text style={[styles.link, { color: colors.warningText }]}>Ver cuenta</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: 1, borderRadius: radius.control, padding: 12, gap: 6 },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  title: { fontSize: 15, fontWeight: '600' },
  fill: { flex: 1 },
  link: { fontWeight: '600', textDecorationLine: 'underline' },
  quiet: { fontSize: 13 },
  quietRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
});
