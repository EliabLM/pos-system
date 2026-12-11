import { Tabs } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { ColorValue } from 'react-native';

import { useSalesToApproveCount } from '@/features/pending-sales/use-pending-sales';
import { useKnownRole } from '@/features/session/app-session';
import { useColors } from '@/ui/theme';

function TabIcon({ name, color, size }: { name: SymbolViewProps['name']; color: ColorValue; size: number }) {
  return <SymbolView name={name} tintColor={color} size={size} />;
}

export default function TabsLayout() {
  const colors = useColors();
  const toApprove = useSalesToApproveCount(useKnownRole() === 'OWNER').data;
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
          tabBarIcon: (props) => <TabIcon name={{ ios: 'shippingbox', android: 'inventory_2' }} {...props} />,
        }}
      />
      <Tabs.Screen
        name="sell"
        options={{
          title: 'Vender',
          // The owner's ventas por aprobar, from any tab.
          tabBarBadge: toApprove || undefined,
          tabBarIcon: (props) => <TabIcon name={{ ios: 'cart', android: 'shopping_cart' }} {...props} />,
        }}
      />
      <Tabs.Screen
        name="customers"
        options={{
          title: 'Clientes',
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
        name="profile"
        options={{
          title: 'Perfil',
          tabBarIcon: (props) => <TabIcon name={{ ios: 'person.crop.circle', android: 'account_circle' }} {...props} />,
        }}
      />
    </Tabs>
  );
}
