import { router, Tabs } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { Pressable, Text, type ColorValue } from 'react-native';

import { useSalesToApproveCount } from '@/features/pending-sales/use-pending-sales';
import { useKnownRole } from '@/features/session/app-session';
import { useColors } from '@/ui/theme';

function TabIcon({ name, color, size }: { name: SymbolViewProps['name']; color: ColorValue; size: number }) {
  return <SymbolView name={name} tintColor={color} size={size} />;
}

function NewButton({ label, href }: { label: string; href: '/products/new' | '/customers/new' }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => router.push(href)}
      style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 }}>
      <Text style={{ color: colors.primary, fontSize: 16, fontWeight: '500' }}>+ Nuevo</Text>
    </Pressable>
  );
}

export default function TabsLayout() {
  const colors = useColors();
  const owner = useKnownRole() === 'OWNER';
  const toApprove = useSalesToApproveCount(owner).data;
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: { backgroundColor: colors.card, borderTopColor: colors.border },
        headerStyle: { backgroundColor: colors.card },
        headerTintColor: colors.text,
        headerShadowVisible: false,
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Inicio',
          tabBarIcon: (props) => <TabIcon name={{ ios: 'house', android: 'home' }} {...props} />,
        }}
      />
      <Tabs.Screen
        name="products"
        options={{
          title: 'Productos',
          headerRight: owner ? () => <NewButton label="Nuevo producto" href="/products/new" /> : undefined,
          tabBarIcon: (props) => <TabIcon name={{ ios: 'shippingbox', android: 'inventory_2' }} {...props} />,
        }}
      />
      <Tabs.Screen
        name="sell"
        options={{
          title: 'Vender',
          tabBarBadge: toApprove || undefined,
          tabBarIcon: (props) => <TabIcon name={{ ios: 'cart', android: 'shopping_cart' }} {...props} />,
        }}
      />
      <Tabs.Screen
        name="customers"
        options={{
          title: 'Clientes',
          headerRight: () => <NewButton label="Nuevo cliente" href="/customers/new" />,
          tabBarIcon: (props) => <TabIcon name={{ ios: 'person.2', android: 'group' }} {...props} />,
        }}
      />
      <Tabs.Screen
        name="shift"
        options={{
          title: 'Turno',
          tabBarIcon: (props) => <TabIcon name={{ ios: 'banknote', android: 'point_of_sale' }} {...props} />,
        }}
      />
      <Tabs.Screen
        name="more"
        options={{
          title: 'Más',
          tabBarIcon: (props) => <TabIcon name={{ ios: 'ellipsis.circle', android: 'more_horiz' }} {...props} />,
        }}
      />
    </Tabs>
  );
}
