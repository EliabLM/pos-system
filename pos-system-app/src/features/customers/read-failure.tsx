import { Text } from 'react-native';

import { failureOf } from '@/features/shift/failure';
import { Button } from '@/ui/button';
import { useColors } from '@/ui/theme';

export function ReadFailure({ read }: { read: { error: Error; isFetching: boolean; refetch: () => unknown } }) {
  const colors = useColors();
  return (
    <>
      <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
        {failureOf(read.error)}
      </Text>
      <Button title="Reintentar" loading={read.isFetching} onPress={() => void read.refetch()} />
    </>
  );
}
