'use client';

import * as React from 'react';
import {
  IconDashboard,
  IconCash,
  IconCoins,
  IconClock,
  IconInnerShadowTop,
  IconAB2,
  IconUsers,
  IconCategory,
  IconBuildingStore,
  IconShoppingCart,
  IconBuildingWarehouse,
  IconChartCandle,
  IconUserHeart,
  IconChartBar,
  IconRuler,
  IconTruck,
  IconWallet,
  IconUsersGroup,
  IconHistory,
  IconClockHour4,
  IconReceipt,
  IconBuildingBank,
} from '@tabler/icons-react';

import { NavParametrization } from '@/components/nav-parametrization';
import { NavMain } from '@/components/nav-main';
import { NavSecondary } from '@/components/nav-secondary';
import { NavUser } from '@/components/nav-user';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar';
import { useSalesToApproveCount } from '@/hooks/usePendingSales';
import { useStore } from '@/store';
import Link from 'next/link';

const data = {
  navMain: [
    {
      title: 'Panel',
      url: '/dashboard',
      icon: IconDashboard,
    },
    {
      title: 'Reportes',
      url: '/dashboard/reports',
      icon: IconChartBar,
    },
    {
      title: 'Ventas',
      url: '/dashboard/sales',
      icon: IconShoppingCart,
    },
    {
      title: 'Ventas por aprobar',
      url: '/dashboard/pending-sales',
      icon: IconClockHour4,
    },
    {
      title: 'Clientes',
      url: '/dashboard/customers',
      icon: IconUserHeart,
    },
    {
      title: 'Proveedores',
      url: '/dashboard/suppliers',
      icon: IconTruck,
    },
    {
      title: 'Compras',
      url: '/dashboard/purchases',
      icon: IconShoppingCart,
    },
    {
      title: 'Cuentas por cobrar',
      url: '/dashboard/accounts-receivable',
      icon: IconCoins,
    },
    {
      title: 'Cuentas por pagar',
      url: '/dashboard/accounts-payable',
      icon: IconWallet,
    },
    {
      title: 'Préstamos',
      url: '/dashboard/loans',
      icon: IconBuildingBank,
    },
    {
      title: 'Gastos',
      url: '/dashboard/expenses',
      icon: IconReceipt,
      label: 'Nuevo',
    },
    {
      title: 'Productos',
      url: '/dashboard/products',
      icon: IconBuildingWarehouse,
    },
    {
      title: 'Movimientos',
      url: '/dashboard/movements',
      icon: IconChartCandle,
    },
    {
      title: 'Usuarios',
      url: '/dashboard/users',
      icon: IconUsers,
    },
    {
      title: 'Turnos',
      url: '/dashboard/shifts',
      icon: IconClock,
    },
    {
      title: 'Cajas',
      url: '/dashboard/cash-registers',
      icon: IconCash,
    },
    {
      title: 'Vendedores',
      url: '/dashboard/sellers',
      icon: IconUsersGroup,
    },
    {
      title: 'Bitácora',
      url: '/dashboard/audit',
      icon: IconHistory,
    },
  ],
  navSecondary: [],
  parametrization: [
    {
      name: 'Categorías',
      url: '/dashboard/categories',
      icon: IconCategory,
    },
    {
      name: 'Marcas',
      url: '/dashboard/brands',
      icon: IconAB2,
    },
    {
      name: 'Unidades de medida',
      url: '/dashboard/unit-measures',
      icon: IconRuler,
    },
    {
      name: 'Métodos de pago',
      url: '/dashboard/payment-methods',
      icon: IconCash,
    },
    {
      name: 'Tiendas',
      url: '/dashboard/stores',
      icon: IconBuildingStore,
    },
  ],
};

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const user = useStore((state) => state.user);

  const isAdmin = user?.role === 'ADMIN';

  const toApprove = useSalesToApproveCount().data ?? 0;

  const filteredNavMain = isAdmin
    ? data.navMain.filter((item) =>
        ['/dashboard', '/dashboard/sales', '/dashboard/accounts-receivable', '/dashboard/shifts', '/dashboard/cash-registers'].includes(item.url)
      )
    : data.navMain.map((item) =>
        item.url === '/dashboard/pending-sales' ? { ...item, badge: toApprove } : item
      );

  return (
    <Sidebar collapsible="offcanvas" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              className="data-[slot=sidebar-menu-button]:!p-1.5"
            >
              <Link href="/dashboard">
                <IconInnerShadowTop className="!size-5" />
                <span className="text-base font-semibold">
                  {user?.organization?.name}
                </span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <NavMain items={filteredNavMain} />
        {!isAdmin && <NavParametrization items={data.parametrization} />}
        <NavSecondary items={data.navSecondary} className="mt-auto" />
      </SidebarContent>
      <SidebarFooter>
        <NavUser />
      </SidebarFooter>
    </Sidebar>
  );
}
