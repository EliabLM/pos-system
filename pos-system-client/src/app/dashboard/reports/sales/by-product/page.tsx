'use client';

import React, { useState, useMemo } from 'react';
import {
  IconPackage,
  IconCash,
  IconTrendingUp,
  IconChartBar,
} from '@tabler/icons-react';
import { subDays, format } from 'date-fns';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';
import { KpiCard } from '@/components/dashboard/kpi-card';
import { ReportHeader } from '@/app/dashboard/reports/components/report-header';
import { NameTooltip, useNameAxis } from '@/app/dashboard/reports/components/name-axis';
import { ReportFilters } from '@/app/dashboard/reports/components/report-filters';
import { useSalesByProduct } from '@/hooks/useSalesReports';
import { useExport } from '@/hooks/useExport';
import { REPORT_COLUMNS } from '@/lib/export/report-columns';
import { useBusinessType } from '@/hooks/useSystemConfig';
import type { DateRangeFilter } from '@/interfaces/reports';

const CHART_COLORS = [
  'hsl(220, 90%, 56%)',
  'hsl(142, 71%, 45%)',
  'hsl(280, 65%, 60%)',
  'hsl(25, 95%, 53%)',
  'hsl(340, 75%, 55%)',
  'hsl(199, 89%, 48%)',
  'hsl(48, 96%, 53%)',
  'hsl(160, 60%, 45%)',
  'hsl(0, 84%, 60%)',
  'hsl(262, 52%, 47%)',
];

export default function SalesByProductReportPage(): React.ReactElement {
  const [dateRange, setDateRange] = useState<DateRangeFilter>({
    startDate: subDays(new Date(), 30),
    endDate: new Date(),
  });

  const [storeId, setStoreId] = useState<string | undefined>(undefined);

  const {
    data: products,
    isLoading,
    isFetching,
    isPlaceholderData,
    error,
  } = useSalesByProduct({
    storeId,
    dateRange,
  });

  const { data: businessType } = useBusinessType();

  const { exportToExcel, isExporting } =
    useExport<Record<string, string | number>>();

  const formatCurrency = (value: number): string => {
    return new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: 'COP',
      minimumFractionDigits: 0,
    }).format(value);
  };

  const chartData = useMemo(() => {
    if (!products) return [];
    return products.slice(0, 10).map((product) => ({
      name: product.productName,
      revenue: product.revenue,
      quantity: product.quantity,
    }));
  }, [products]);

  const nameAxis = useNameAxis(chartData.length);

  const topProducts = useMemo(() => {
    if (!products || products.length === 0) return [];
    return products.slice(0, 3);
  }, [products]);

  const summary = useMemo(() => {
    if (!products) return { totalProducts: 0, totalRevenue: 0, totalProfit: 0 };
    return {
      totalProducts: products.length,
      totalRevenue: products.reduce((sum, p) => sum + p.revenue, 0),
      totalProfit: products.reduce((sum, p) => sum + p.profit, 0),
    };
  }, [products]);

  const excelData = useMemo(() => {
    if (!products) return [];
    return products.map((product) => {
      const baseData: Record<string, string | number> = {
        producto: product.productName,
        categoria: product.category || 'Sin categoría',
        unidad: product.unitMeasure || '-',
        marca: product.brand || 'Sin marca',
      };

      const specificData: Record<string, string | number> =
        businessType === 'liquor_store'
          ? {
              volumen: product.volume ? `${product.volume}ml` : '-',
              graduacion: product.alcoholGrade
                ? `${product.alcoholGrade}%`
                : '-',
            }
          : businessType === 'shoe_store'
          ? {
              talla: product.size || '-',
              color: product.color || '-',
            }
          : {};

      return {
        ...baseData,
        ...specificData,
        cantidad: product.quantity,
        ingresos: formatCurrency(product.revenue),
        ganancia: formatCurrency(product.profit),
        margen: `${product.profitMargin.toFixed(2)}%`,
      };
    });
  }, [products, businessType]);

  const handleExportExcel = (): void => {
    exportToExcel(excelData, {
      filename: `ventas-por-producto-${format(new Date(), 'yyyy-MM-dd')}`,
      sheetName: 'Ventas por Producto',
      columns: REPORT_COLUMNS.salesByProduct,
    }, { report: 'sales.by_product', storeId, startDate: dateRange.startDate, endDate: dateRange.endDate });
  };

  return (
    <div className="space-y-6 p-6">
      <ReportHeader
        title="Ventas por Producto"
        description="Análisis de ventas agrupadas por producto con los más vendidos primero"
        onExportExcel={handleExportExcel}
        isExporting={isExporting}
        exportDisabled={!products || isPlaceholderData}
      />

      <ReportFilters
        dateRange={dateRange}
        onDateRangeChange={setDateRange}
        storeId={storeId}
        onStoreChange={setStoreId}
        showStoreFilter={true}
      />

      <div className="space-y-6">
        {isLoading ? (
          <div className="grid gap-4 @min-[50rem]:grid-cols-3">
            {[...Array(3)].map((_, i) => (
              <Card key={i}>
                <CardHeader className="pb-2">
                  <Skeleton className="h-4 w-24" />
                </CardHeader>
                <CardContent>
                  <Skeleton className="h-8 w-32" />
                </CardContent>
              </Card>
            ))}
          </div>
        ) : (
          <div className="grid gap-4 @min-[50rem]:grid-cols-3">
            <KpiCard
              title="Productos Vendidos"
              value={summary.totalProducts}
              icon={<IconPackage className="size-5" />}
              suffix=" productos"
            />
            <KpiCard
              title="Ingresos Totales"
              value={formatCurrency(summary.totalRevenue)}
              icon={<IconCash className="size-5" />}
            />
            <KpiCard
              title="Ganancia Total"
              value={formatCurrency(summary.totalProfit)}
              icon={<IconTrendingUp className="size-5" />}
            />
          </div>
        )}

        {topProducts.length > 0 && (
          <div>
            <h3 className="text-lg font-semibold mb-4">Los 3 productos con más ingresos</h3>
            <div className="grid *:min-w-0 gap-4 @min-[50rem]:grid-cols-3">
              {topProducts.map((product, index) => (
                <Card key={product.productId} className="border-primary/20">
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-sm font-medium text-muted-foreground">
                        #{index + 1} Producto
                      </CardTitle>
                      <div className="rounded-full bg-primary/10 px-2 py-1 text-xs font-bold text-primary">
                        {product.quantity} uds
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <p className="font-semibold text-lg mb-1 truncate md:max-xl:whitespace-normal md:max-xl:break-words">
                      {product.productName}
                    </p>
                    <div className="space-y-1 text-sm">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Ingresos:</span>
                        <span className="font-medium">
                          {formatCurrency(product.revenue)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Ganancia:</span>
                        <span className="font-medium text-green-600">
                          {formatCurrency(product.profit)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Margen:</span>
                        <span className="font-medium">
                          {product.profitMargin.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        )}

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <IconChartBar className="size-5 text-primary" />
              <CardTitle>Los 10 productos con más ingresos</CardTitle>
            </div>
            <CardDescription>Puesto de cada producto según sus ingresos</CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-[500px] w-full" />
            ) : chartData.length > 0 ? (
              <ResponsiveContainer width="100%" height={nameAxis.chartHeight}>
                <BarChart
                  data={chartData}
                  layout="vertical"
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    className="stroke-muted"
                  />
                  <XAxis
                    type="number"
                    tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
                    tickFormatter={(value: number) =>
                      new Intl.NumberFormat('es-CO', {
                        notation: 'compact',
                        compactDisplay: 'short',
                      }).format(value)
                    }
                  />
                  <YAxis dataKey="name" {...nameAxis.axisProps} />
                  <NameTooltip
                    content={({ active, payload }) => {
                      if (active && payload && payload.length) {
                        return (
                          <div className="max-w-60 rounded-lg border bg-background p-3 shadow-lg [overflow-wrap:anywhere]">
                            <p className="font-semibold text-sm mb-2">
                              {payload[0].payload.name}
                            </p>
                            <div className="space-y-1 text-xs">
                              <div className="flex items-center justify-between gap-4">
                                <span className="text-muted-foreground">
                                  Ingresos:
                                </span>
                                <span className="font-medium">
                                  {formatCurrency(Number(payload[0].value))}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-4">
                                <span className="text-muted-foreground">
                                  Cantidad:
                                </span>
                                <span className="font-medium">
                                  {payload[0].payload.quantity} unidades
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Bar dataKey="revenue" radius={[0, 4, 4, 0]}>
                    {chartData.map((entry, index) => (
                      <Cell
                        key={`cell-${index}`}
                        fill={CHART_COLORS[index % CHART_COLORS.length]}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-[500px] items-center justify-center">
                <div className="text-center">
                  <IconPackage className="mx-auto size-12 text-muted-foreground mb-4" />
                  <p className="text-sm text-muted-foreground">
                    No hay datos de productos para el período seleccionado
                  </p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {(isLoading || (products && products.length > 0)) && (
          <Card>
            <CardHeader>
              <CardTitle>Detalle de Productos</CardTitle>
              <CardDescription>
                Lista completa de productos vendidos en el período
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table loading={isLoading} refreshing={isFetching} className="[&_td]:whitespace-normal">
                <TableHeader>
                  <TableRow>
                    <TableHead>#</TableHead>
                    <TableHead>Producto</TableHead>
                    <TableHead>Categoría</TableHead>
                    <TableHead>Unidad</TableHead>
                    {businessType === 'liquor_store' && (
                      <>
                        <TableHead className="text-right">
                          Volumen
                        </TableHead>
                        <TableHead className="text-right">
                          Alcohol
                        </TableHead>
                      </>
                    )}
                    {businessType === 'shoe_store' && (
                      <>
                        <TableHead>Talla</TableHead>
                        <TableHead>Color</TableHead>
                      </>
                    )}
                    <TableHead className="text-right">Cantidad</TableHead>
                    <TableHead className="text-right">Ingresos</TableHead>
                    <TableHead className="text-right">Ganancia</TableHead>
                    <TableHead className="text-right">Margen</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody columns={businessType === 'liquor_store' || businessType === 'shoe_store' ? 10 : 8}>
                  {products?.map((product, index) => (
                    <TableRow
                      key={product.productId}
                    >
                      <TableCell>{index + 1}</TableCell>
                      <TableCell className="font-medium">
                        {product.productName}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {product.category || 'Sin categoría'}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {product.unitMeasure || '-'}
                      </TableCell>
                      {businessType === 'liquor_store' && (
                        <>
                          <TableCell className="text-right">
                            {product.volume ? `${product.volume}ml` : '-'}
                          </TableCell>
                          <TableCell className="text-right">
                            {product.alcoholGrade
                              ? `${product.alcoholGrade}%`
                              : '-'}
                          </TableCell>
                        </>
                      )}
                      {businessType === 'shoe_store' && (
                        <>
                          <TableCell className="text-left">
                            {product.size || '-'}
                          </TableCell>
                          <TableCell className="text-left">
                            {product.color || '-'}
                          </TableCell>
                        </>
                      )}
                      <TableCell className="text-right">{product.quantity}</TableCell>
                      <TableCell className="text-right font-medium">
                        {formatCurrency(product.revenue)}
                      </TableCell>
                      <TableCell className="text-right text-green-600 font-medium">
                        {formatCurrency(product.profit)}
                      </TableCell>
                      <TableCell className="text-right">
                        {product.profitMargin.toFixed(1)}%
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}

        {error && (
          <Card className="border-destructive">
            <CardContent className="pt-6">
              <p className="text-sm text-destructive">
                Error al cargar el reporte. Por favor, intenta nuevamente.
              </p>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
