import { Text } from 'react-native';

import { useProduct } from '@/features/products/use-product';
import { failureOf } from '@/features/shift/failure';
import { Row } from '@/features/shift/row';
import { Button } from '@/ui/button';
import { useColors } from '@/ui/theme';

export function NewStock({ productId, name }: { productId: string; name: string }) {
  const colors = useColors();
  const product = useProduct(productId);

  if (product.isFetching) return <Text style={{ color: colors.textMuted }}>Consultando el stock de {name}…</Text>;
  if (product.isError || !product.data) {
    return (
      <>
        <Text accessibilityRole="alert" style={{ color: colors.destructive }}>
          No se pudo consultar el stock de {name}. {product.error && failureOf(product.error)}
        </Text>
        <Button
          title="Consultar de nuevo"
          accessibilityLabel={`Consultar de nuevo el stock de ${name}`}
          variant="outline"
          onPress={() => void product.refetch()}
        />
      </>
    );
  }
  return <Row label={`${name}, stock nuevo`} value={String(product.data.currentStock)} />;
}
