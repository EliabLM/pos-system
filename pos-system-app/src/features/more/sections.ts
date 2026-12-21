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
    description: 'Ventas por producto, categoría, método de pago y vendedor',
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
    key: 'expenses',
    title: 'Gastos',
    description: 'Lo que pagas por operar el negocio',
    icon: { ios: 'doc.plaintext', android: 'receipt_long' },
    tone: 'destructive',
    href: '/expenses',
    roles: ['OWNER'],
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
