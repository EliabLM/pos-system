import type { Supplier } from '@pos/dto-types';
import { useLocalSearchParams } from 'expo-router';
import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { OwnerOnly } from '@/features/audit/owner-only';
import { ReadFailure } from '@/features/customers/read-failure';
import { useColors } from '@/ui/theme';
import { useSuppliers } from './use-suppliers';

type Children = (supplier: Supplier, failure: ReactNode) => ReactNode;

export function SupplierRoute({ children }: { children: Children }) {
  return (
    <OwnerOnly>
      <ExistingSupplier>{children}</ExistingSupplier>
    </OwnerOnly>
  );
}

function ExistingSupplier({ children }: { children: Children }) {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const read = useSuppliers();
  const supplier = read.data?.find((candidate) => candidate.id === id);
  const failure = read.isError && <ReadFailure read={read} />;

  if (supplier) return children(supplier, failure);
  return (
    <View style={[styles.missing, { backgroundColor: colors.page }]}>
      {read.isPending && <ActivityIndicator color={colors.primary} />}
      {failure}
      {read.isSuccess && <Text style={{ color: colors.textMuted }}>Proveedor no encontrado</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  missing: { flex: 1, padding: 16, gap: 14 },
});
