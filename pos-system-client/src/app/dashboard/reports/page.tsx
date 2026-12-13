import React from 'react';
import Link from 'next/link';
import {
  IconShoppingCart,
  IconBuildingWarehouse,
  IconCash,
  IconUserHeart,
  IconTruck,
  IconFileAnalytics,
  IconChartBar,
  IconCreditCard,
  IconUsers,
  IconBoxMultiple,
  IconChartLine,
  IconReportMoney,
  IconWallet,
  IconArrowsSort,
  IconTrendingUp,
} from '@tabler/icons-react';
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import type { ReportCard, ReportCategory } from '@/interfaces/reports';

const reportCategories: ReportCategory[] = [
  {
    id: 'sales',
    title: 'Reportes de Ventas',
    description: 'Análisis detallado de ventas, productos y métodos de pago',
    icon: IconShoppingCart,
    reports: [
      {
        id: 'sales-detailed',
        title: 'Ventas Detalladas',
        description:
          'Reporte completo de todas las ventas con filtros avanzados',
        icon: IconFileAnalytics,
        href: '/dashboard/reports/sales/detailed',
        category: 'sales',
        enabled: true,
      },
      {
        id: 'sales-by-product',
        title: 'Ventas por Producto',
        description: 'Análisis de ventas agrupadas por producto',
        icon: IconBoxMultiple,
        href: '/dashboard/reports/sales/by-product',
        category: 'sales',
        enabled: true,
      },
      {
        id: 'sales-by-category',
        title: 'Ventas por Categoría',
        description: 'Distribución de ventas por categorías de productos',
        icon: IconArrowsSort,
        href: '/dashboard/reports/sales/by-category',
        category: 'sales',
        enabled: true,
      },
      {
        id: 'sales-by-payment',
        title: 'Ventas por Método de Pago',
        description: 'Análisis de ventas según método de pago utilizado',
        icon: IconCreditCard,
        href: '/dashboard/reports/sales/by-payment',
        category: 'sales',
        enabled: true,
      },
      {
        id: 'sales-by-seller',
        title: 'Ventas por Vendedor',
        description: 'Desempeño de ventas de cada vendedor',
        icon: IconUsers,
        href: '/dashboard/reports/sales/by-seller',
        category: 'sales',
        enabled: true,
      },
    ],
  },
  {
    id: 'inventory',
    title: 'Reportes de Inventario',
    description: 'Estado de stock, movimientos y valorización',
    icon: IconBuildingWarehouse,
    reports: [
      {
        id: 'stock-status',
        title: 'Estado de Stock',
        description: 'Inventario actual por producto con alertas de stock',
        icon: IconBuildingWarehouse,
        href: '/dashboard/reports/inventory/stock-status',
        category: 'inventory',
        enabled: true,
      },
      {
        id: 'stock-movements',
        title: 'Movimientos de Inventario',
        description: 'Historial detallado de entradas y salidas de inventario',
        icon: IconArrowsSort,
        href: '/dashboard/reports/inventory/movements',
        category: 'inventory',
        enabled: true,
      },
      {
        id: 'inventory-valuation',
        title: 'Inventario Valorizado',
        description: 'Valorización del inventario al costo actual',
        icon: IconReportMoney,
        href: '/dashboard/reports/inventory/valuation',
        category: 'inventory',
        enabled: true,
      },
      {
        id: 'inventory-rotation',
        title: 'Rotación de Inventario',
        description: 'Análisis de rotación y clasificación ABC de productos',
        icon: IconChartLine,
        href: '/dashboard/reports/inventory/rotation',
        category: 'inventory',
        enabled: true,
      },
    ],
  },
  {
    id: 'financial',
    title: 'Reportes Financieros',
    description: 'Estado de resultados, rentabilidad y flujo de caja',
    icon: IconCash,
    reports: [
      {
        id: 'profit-loss',
        title: 'Estado de Resultados (P&L)',
        description: 'Ingresos, costos y ganancias del período',
        icon: IconChartBar,
        href: '/dashboard/reports/financial/profit-loss',
        category: 'financial',
        enabled: true,
      },
      {
        id: 'profitability',
        title: 'Análisis de Rentabilidad',
        description: 'Márgenes de ganancia por producto y categoría',
        icon: IconTrendingUp,
        href: '/dashboard/reports/financial/profitability',
        category: 'financial',
        enabled: true,
      },
      {
        id: 'cash-flow',
        title: 'Flujo de Caja',
        description: 'Ingresos y egresos de efectivo',
        icon: IconWallet,
        href: '/dashboard/reports/financial/cash-flow',
        category: 'financial',
        enabled: true,
      },
    ],
  },
  {
    id: 'customer',
    title: 'Reportes de Clientes',
    description: 'Análisis de clientes, segmentación y comportamiento de compra',
    icon: IconUserHeart,
    reports: [
      {
        id: 'top-customers',
        title: 'Mejores Clientes',
        description: 'Clientes con mayor volumen de compras y frecuencia',
        icon: IconUserHeart,
        href: '/dashboard/reports/customers/top',
        category: 'customer',
        enabled: true,
      },
      {
        id: 'customer-segments',
        title: 'Segmentos de Clientes',
        description: 'Clasificación de clientes por nivel de gasto (VIP, Premium, Regular, Ocasional)',
        icon: IconChartBar,
        href: '/dashboard/reports/customers/segments',
        category: 'customer',
        enabled: true,
      },
      {
        id: 'customer-retention',
        title: 'Retención de Clientes',
        description: 'Análisis de retención, tasa de abandono y cohortes',
        icon: IconTrendingUp,
        href: '/dashboard/reports/customers/retention',
        category: 'customer',
        enabled: true,
      },
    ],
  },
  {
    id: 'supplier',
    title: 'Reportes de Proveedores',
    description: 'Compras y desempeño de proveedores',
    icon: IconTruck,
    reports: [
      {
        id: 'supplier-purchases',
        title: 'Compras por Proveedor',
        description: 'Total de compras realizadas a cada proveedor',
        icon: IconShoppingCart,
        href: '/dashboard/reports/suppliers/purchases',
        category: 'supplier',
        enabled: false,
      },
      {
        id: 'supplier-performance',
        title: 'Desempeño de Proveedores',
        description: 'Evaluación de cumplimiento y calidad de proveedores',
        icon: IconChartLine,
        href: '/dashboard/reports/suppliers/performance',
        category: 'supplier',
        enabled: false,
      },
    ],
  },
];

function ReportCardComponent({
  report,
}: {
  report: ReportCard;
}): React.ReactElement {
  const Icon = report.icon;
  const isEnabled = report.enabled;

  const content = (
    <Card
      className={`transition-all hover:shadow-md ${
        !isEnabled ? 'opacity-60' : ''
      }`}
    >
      <CardHeader>
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-primary/10 p-2">
              <Icon className="size-5 text-primary" />
            </div>
            <div>
              <CardTitle className="text-base">{report.title}</CardTitle>
              <CardDescription className="mt-1 text-xs">
                {report.description}
              </CardDescription>
            </div>
          </div>
          {!isEnabled && (
            <Badge variant="secondary" className="text-xs">
              Próximamente
            </Badge>
          )}
        </div>
      </CardHeader>
    </Card>
  );

  if (!isEnabled) {
    return content;
  }

  return <Link href={report.href}>{content}</Link>;
}

export default function ReportsPage(): React.ReactElement {
  return (
    <div className="space-y-8 p-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Reportes</h1>
        <p className="mt-2 text-muted-foreground">
          Análisis detallados de ventas, inventario, finanzas, clientes y
          proveedores
        </p>
      </div>

      {reportCategories.map((category) => {
        const CategoryIcon = category.icon;

        return (
          <div key={category.id} className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-primary/10 p-2">
                <CategoryIcon className="size-6 text-primary" />
              </div>
              <div>
                <h2 className="text-xl font-semibold">{category.title}</h2>
                <p className="text-sm text-muted-foreground">
                  {category.description}
                </p>
              </div>
            </div>

            <div className="grid gap-4 @xl:grid-cols-2 @min-[50rem]:grid-cols-3">
              {category.reports.map((report) => (
                <ReportCardComponent key={report.id} report={report} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
