'use client';

import * as React from 'react';
import {
  IconCamera,
  IconDashboard,
  IconFileAi,
  IconFileDescription,
  IconCash,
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
  IconUsersGroup,
  IconHistory,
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
import { useStore } from '@/store';
import Link from 'next/link';

const data = {
  navMain: [
    {
      title: 'Dashboard',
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
      title: 'Auditoría',
      url: '/dashboard/audit',
      icon: IconHistory,
    },
  ],
  navClouds: [
    {
      title: 'Capture',
      icon: IconCamera,
      isActive: true,
      url: '#',
      items: [
        {
          title: 'Active Proposals',
          url: '#',
        },
        {
          title: 'Archived',
          url: '#',
        },
      ],
    },
    {
      title: 'Proposal',
      icon: IconFileDescription,
      url: '#',
      items: [
        {
          title: 'Active Proposals',
          url: '#',
        },
        {
          title: 'Archived',
          url: '#',
        },
      ],
    },
    {
      title: 'Prompts',
      icon: IconFileAi,
      url: '#',
      items: [
        {
          title: 'Active Proposals',
          url: '#',
        },
        {
          title: 'Archived',
          url: '#',
        },
      ],
    },
  ],
  navSecondary: [
    // {
    //   title: 'Settings',
    //   url: '#',
    //   icon: IconSettings,
    // },
    // {
    //   title: 'Get Help',
    //   url: '#',
    //   icon: IconHelp,
    // },
    // {
    //   title: 'Search',
    //   url: '#',
    //   icon: IconSearch,
    // },
  ],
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

  // Filter navigation items based on user role
  const isAdmin = user?.role === 'ADMIN';

  // For ADMIN role: show only Dashboard, Sales and the read-only cajas
  // ADMIN CANNOT access: Reports, Suppliers, Customers, Products, Movements, Users, Parametrization
  const filteredNavMain = isAdmin
    ? data.navMain.filter((item) =>
        ['/dashboard', '/dashboard/sales', '/dashboard/shifts', '/dashboard/cash-registers'].includes(item.url)
      )
    : data.navMain;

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
        {/* Hide Parametrization section for ADMIN role */}
        {!isAdmin && <NavParametrization items={data.parametrization} />}
        <NavSecondary items={data.navSecondary} className="mt-auto" />
      </SidebarContent>
      <SidebarFooter>
        <NavUser />
      </SidebarFooter>
    </Sidebar>
  );
}
