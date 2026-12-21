import { StyleSheet, Text, View } from 'react-native';

import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { useColors } from '@/ui/theme';

interface CardQuery {
  data: unknown;
  error: Error | null;
  isFetching: boolean;
  refetch: () => unknown;
}

export function CardFailure({ query, announced }: { query: CardQuery; announced: boolean }) {
  const colors = useColors();
  if (!query.error || (announced && query.data !== undefined)) return null;
  return (
    <View style={styles.failure}>
      <Text accessibilityRole="alert" style={[styles.text, { color: colors.destructive }]}>
        {failureOf(query.error)}
      </Text>
      <Button title="Reintentar" variant="outline" loading={query.isFetching} onPress={() => void query.refetch()} />
    </View>
  );
}

const styles = StyleSheet.create({
  failure: { gap: 8 },
  text: { fontSize: 14 },
});
