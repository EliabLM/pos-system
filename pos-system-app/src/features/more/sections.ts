import type { Href } from 'expo-router';
import type { SymbolViewProps } from 'expo-symbols';

import type { Me } from '@pos/dto-types';

export interface MoreSection {
  key: string;
  title: string;
  description?: string;
  icon: SymbolViewProps['name'];
  tone?: 'accent' | 'destructive';
  href: Href;
  roles: readonly Me['role'][];
}

export const BUSINESS_SECTIONS: readonly MoreSection[] = [
  {
    key: 'reports',
    title: 'Reportes',
    description: 'Ventas, inventario, financieros y clientes',
    icon: { ios: 'chart.bar', android: 'bar_chart' },
    tone: 'accent',
    href: '/reports',
    roles: ['OWNER'],
  },
  {
    key: 'inventory',
    title: 'Inventario',
    description: 'Entradas, salidas y ajustes de stock',
    icon: { ios: 'shippingbox', android: 'inventory_2' },
    href: '/inventory',
    roles: ['OWNER'],
  },
  {
    key: 'purchases',
    title: 'Compras',
    description: 'Pedidos a proveedores y su recepción',
    icon: { ios: 'truck.box', android: 'local_shipping' },
    tone: 'accent',
    href: '/purchases',
    roles: ['OWNER'],
  },
  {
    key: 'accounts-receivable',
    title: 'Cuentas por cobrar',
    description: 'Lo que te deben tus clientes',
    icon: { ios: 'dollarsign.arrow.circlepath', android: 'currency_exchange' },
    tone: 'accent',
    href: '/accounts-receivable',
    roles: ['OWNER', 'ADMIN'],
  },
  {
    key: 'accounts-payable',
    title: 'Cuentas por pagar',
    description: 'Lo que les debes a tus proveedores',
    icon: { ios: 'wallet.pass', android: 'account_balance_wallet' },
    tone: 'accent',
    href: '/accounts-payable',
    roles: ['OWNER'],
  },
  {
    key: 'loans',
    title: 'Préstamos',
    description: 'La plata que te prestaron y cómo la devuelves',
    icon: { ios: 'building.columns', android: 'account_balance' },
    tone: 'accent',
    href: '/loans',
    roles: ['OWNER'],
  },
  {
    key: 'expenses',
    title: 'Gastos',
    description: 'Lo que pagas por operar el negocio',
    icon: { ios: 'doc.plaintext', android: 'receipt_long' },
    tone: 'destructive',
    href: '/expenses',
    roles: ['OWNER'],
  },
  {
    key: 'team',
    title: 'Equipo',
    description: 'Usuarios, invitaciones y vendedores',
    icon: { ios: 'person.2', android: 'group' },
    href: '/team',
    roles: ['OWNER'],
  },
  {
    key: 'settings',
    title: 'Configuración',
    description: 'Tiendas, cajas, proveedores, catálogos y métodos de pago',
    icon: { ios: 'ruler', android: 'straighten' },
    href: '/settings',
    roles: ['OWNER'],
  },
  {
    key: 'store-settings',
    title: 'Configuración',
    description: 'Cajas de tu tienda',
    icon: { ios: 'ruler', android: 'straighten' },
    href: '/settings',
    roles: ['ADMIN'],
  },
  {
    key: 'audit',
    title: 'Bitácora del negocio',
    description: 'Quién hizo qué y cuándo',
    icon: { ios: 'list.clipboard', android: 'assignment' },
    href: '/audit',
    roles: ['OWNER'],
  },
];

export const sectionsFor = (sections: readonly MoreSection[], role: Me['role'] | undefined) =>
  role ? sections.filter((section) => section.roles.includes(role)) : [];
