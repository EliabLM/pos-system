import { focusManager, QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { ActivityIndicator, AppState, StyleSheet, useColorScheme, View } from 'react-native';

import { queryClient, useMe } from '@/features/session/app-session';
import { useColors } from '@/ui/theme';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const colorScheme = useColorScheme();

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => focusManager.setFocused(state === 'active'));
    return () => subscription.remove();
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
        <StatusBar style="auto" />
        <SessionGate />
      </ThemeProvider>
    </QueryClientProvider>
  );
}

function SessionGate() {
  const colors = useColors();
  const { data: me, isPending } = useMe();

  useEffect(() => {
    if (!isPending) SplashScreen.hide();
  }, [isPending]);

  if (isPending) {
    return (
      <View style={[styles.loading, { backgroundColor: colors.page }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  const signedIn = me !== null;

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen
          name="products/new"
          options={{
            headerShown: true,
            title: 'Nuevo producto',
            headerBackTitle: 'Cancelar',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="products/[id]"
          options={({ route }) => ({
            headerShown: true,
            title: 'Producto',
            headerBackTitle: (route.params as { from?: string } | undefined)?.from === 'home' ? 'Inicio' : 'Productos',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          })}
        />
        <Stack.Screen
          name="customers/new"
          options={{
            headerShown: true,
            title: 'Nuevo cliente',
            headerBackTitle: 'Cancelar',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="customers/edit/[id]"
          options={{
            headerShown: true,
            title: 'Editar cliente',
            headerBackTitle: 'Cancelar',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="customers/[id]"
          options={{
            headerShown: true,
            title: 'Cliente',
            headerBackTitle: 'Clientes',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="shifts/[id]"
          options={{
            headerShown: true,
            title: 'Reporte de cierre',
            headerBackTitle: 'Turno',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="sales/index"
          options={{
            headerShown: true,
            title: 'Ventas',
            headerBackTitle: 'Vender',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="pending-sales/index"
          options={{
            headerShown: true,
            title: 'Ventas por aprobar',
            headerBackTitle: 'Vender',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="pending-sales/[id]"
          options={{
            headerShown: true,
            title: 'Venta pendiente',
            headerBackTitle: 'Atrás',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="sales/[id]"
          options={{
            headerShown: true,
            title: 'Venta',
            headerBackTitle: 'Ventas',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="sales/abono/[paymentId]"
          options={{
            headerShown: true,
            title: 'Editar abono',
            headerBackTitle: 'Cancelar',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="profile"
          options={{
            headerShown: true,
            title: 'Mi perfil',
            headerBackTitle: 'Más',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="audit/index"
          options={{
            headerShown: true,
            title: 'Bitácora del negocio',
            headerBackTitle: 'Más',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="audit/[id]"
          options={{
            headerShown: true,
            title: 'Registro',
            headerBackTitle: 'Bitácora',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="reports/index"
          options={{
            headerShown: true,
            title: 'Reportes',
            headerBackTitle: 'Más',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="reports/[report]"
          options={{
            headerShown: true,
            title: '',
            headerBackTitle: 'Reportes',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="expenses/index"
          options={{
            headerShown: true,
            title: 'Gastos',
            headerBackTitle: 'Más',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="expenses/categories"
          options={{
            headerShown: true,
            title: 'Categorías',
            headerBackTitle: 'Gastos',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="expenses/new"
          options={{
            headerShown: true,
            title: 'Registrar gasto',
            headerBackTitle: 'Cancelar',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="expenses/[id]"
          options={{
            headerShown: true,
            title: 'Gasto',
            headerBackTitle: 'Gastos',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="expenses/edit/[id]"
          options={{
            headerShown: true,
            title: 'Editar gasto',
            headerBackTitle: 'Cancelar',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="loans/index"
          options={{
            headerShown: true,
            title: 'Préstamos',
            headerBackTitle: 'Más',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="loans/new"
          options={{
            headerShown: true,
            title: 'Registrar préstamo',
            headerBackTitle: 'Cancelar',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="loans/[id]"
          options={{
            headerShown: true,
            title: 'Préstamo',
            headerBackTitle: 'Préstamos',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="loans/edit/[id]"
          options={{
            headerShown: true,
            title: 'Editar préstamo',
            headerBackTitle: 'Cancelar',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="inventory/index"
          options={{
            headerShown: true,
            title: 'Inventario',
            headerBackTitle: 'Más',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="inventory/new"
          options={{
            headerShown: true,
            title: 'Registrar entrada',
            headerBackTitle: 'Cancelar',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="inventory/[id]"
          options={{
            headerShown: true,
            title: 'Movimiento',
            headerBackTitle: 'Inventario',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="accounts-receivable/index"
          options={{
            headerShown: true,
            title: 'Cuentas por cobrar',
            headerBackTitle: 'Más',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="accounts-receivable/[target]"
          options={{
            headerShown: true,
            title: 'Cliente',
            headerBackTitle: 'Cuentas por cobrar',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="accounts-receivable/opening/[id]"
          options={{
            headerShown: true,
            title: 'Saldo inicial',
            headerBackTitle: 'Cliente',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="accounts-receivable/opening/new"
          options={{
            headerShown: true,
            title: 'Anotar saldo inicial',
            headerBackTitle: 'Cliente',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="accounts-receivable/opening/[id]/edit"
          options={{
            headerShown: true,
            title: 'Editar saldo inicial',
            headerBackTitle: 'Cliente',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="accounts-payable/index"
          options={{
            headerShown: true,
            title: 'Cuentas por pagar',
            headerBackTitle: 'Más',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="accounts-payable/[supplierId]"
          options={{
            headerShown: true,
            title: 'Proveedor',
            headerBackTitle: 'Cuentas por pagar',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="purchases/index"
          options={({ route }) => ({
            headerShown: true,
            title: 'Compras',
            headerBackTitle: (route.params as { from?: string } | undefined)?.from === 'products' ? 'Productos' : 'Más',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          })}
        />
        <Stack.Screen
          name="purchases/new"
          options={{
            headerShown: true,
            title: 'Nueva compra',
            headerBackTitle: 'Cancelar',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="purchases/[id]"
          options={{
            headerShown: true,
            title: 'Compra',
            headerBackTitle: 'Compras',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="team/index"
          options={{
            headerShown: true,
            title: 'Equipo',
            headerBackTitle: 'Más',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="team/invite"
          options={{
            headerShown: true,
            title: 'Invitar',
            headerBackTitle: 'Cancelar',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="team/sellers/new"
          options={{
            headerShown: true,
            title: 'Nuevo vendedor',
            headerBackTitle: 'Cancelar',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="team/sellers/[id]"
          options={{
            headerShown: true,
            title: 'Vendedor',
            headerBackTitle: 'Cancelar',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="team/[id]"
          options={{
            headerShown: true,
            title: 'Editar usuario',
            headerBackTitle: 'Cancelar',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="settings/index"
          options={{
            headerShown: true,
            title: 'Configuración',
            headerBackTitle: 'Más',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="settings/cash-registers"
          options={{
            headerShown: true,
            title: 'Cajas',
            headerBackButtonDisplayMode: 'minimal',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="settings/suppliers/index"
          options={{
            headerShown: true,
            title: 'Proveedores',
            headerBackButtonDisplayMode: 'minimal',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="settings/suppliers/new"
          options={{
            headerShown: true,
            title: 'Nuevo proveedor',
            headerBackTitle: 'Cancelar',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="settings/suppliers/[id]/index"
          options={{
            headerShown: true,
            title: 'Proveedor',
            headerBackButtonDisplayMode: 'minimal',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="settings/suppliers/[id]/edit"
          options={{
            headerShown: true,
            title: 'Editar proveedor',
            headerBackTitle: 'Cancelar',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="settings/[section]/index"
          options={{
            headerShown: true,
            title: '',
            headerBackButtonDisplayMode: 'minimal',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="settings/[section]/new"
          options={{
            headerShown: true,
            title: '',
            headerBackTitle: 'Cancelar',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="settings/[section]/[id]"
          options={{
            headerShown: true,
            title: '',
            headerBackTitle: 'Cancelar',
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="login" />
      </Stack.Protected>
    </Stack>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
