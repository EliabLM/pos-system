'use client';

import React, { useState, useMemo } from 'react';
import {
  IconCategory,
  IconCash,
  IconTrendingUp,
  IconChartPie,
  IconChartBar,
} from '@tabler/icons-react';
import { subDays, format } from 'date-fns';
import {
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  Legend,
  CartesianGrid,
  XAxis,
  YAxis,
} from 'recharts';
import { PieLegend } from '@/components/charts/pie-legend';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';
import { KpiCard } from '@/components/dashboard/kpi-card';
import { ReportHeader } from '@/app/dashboard/reports/components/report-header';
import { NameTooltip, useNameAxis } from '@/app/dashboard/reports/components/name-axis';
import { ReportFilters } from '@/app/dashboard/reports/components/report-filters';
import { useSalesByCategory } from '@/hooks/useSalesReports';
import { useExport } from '@/hooks/useExport';
import { REPORT_COLUMNS, type ReportRow } from '@/lib/export/report-columns';
import type { DateRangeFilter } from '@/interfaces/reports';

const COLORS = [
  'hsl(220, 90%, 56%)',
  'hsl(142, 76%, 36%)',
  'hsl(221, 83%, 53%)',
  'hsl(262, 83%, 58%)',
  'hsl(24, 95%, 53%)',
  'hsl(142, 71%, 45%)',
  'hsl(346, 87%, 43%)',
  'hsl(48, 96%, 53%)',
];

export default function SalesByCategoryReportPage(): React.ReactElement {
  const [dateRange, setDateRange] = useState<DateRangeFilter>({
    startDate: subDays(new Date(), 30),
    endDate: new Date(),
  });

  const [storeId, setStoreId] = useState<string | undefined>(undefined);

  const { data: categories, isLoading, isFetching, isPlaceholderData, error } = useSalesByCategory({
    storeId,
    dateRange,
  });

  const { exportToExcel, isExporting } = useExport<ReportRow<'salesByCategory'>>();

  const formatCurrency = (value: number): string => {
    return new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: 'COP',
      minimumFractionDigits: 0,
    }).format(value);
  };

  const pieChartData = useMemo(() => {
    if (!categories) return [];
    return categories.map((cat) => ({
      name: cat.categoryName,
      value: cat.revenue,
      percentage: cat.percentage,
    }));
  }, [categories]);

  const barChartData = useMemo(() => {
    if (!categories) return [];
    return categories.map((cat) => ({
      name: cat.categoryName,
      revenue: cat.revenue,
      profit: cat.profit,
    }));
  }, [categories]);

  const nameAxis = useNameAxis(barChartData.length);

  const summary = useMemo(() => {
    if (!categories) return { totalCategories: 0, totalRevenue: 0, totalProfit: 0 };
    return {
      totalCategories: categories.length,
      totalRevenue: categories.reduce((sum, c) => sum + c.revenue, 0),
      totalProfit: categories.reduce((sum, c) => sum + c.profit, 0),
    };
  }, [categories]);

  const excelData = useMemo(() => {
    if (!categories) return [];
    return categories.map((cat): ReportRow<'salesByCategory'> => ({
      categoria: cat.categoryName,
      ventas: cat.salesCount,
      ingresos: formatCurrency(cat.revenue),
      ganancia: formatCurrency(cat.profit),
      margen: `${cat.profitMargin.toFixed(2)}%`,
      porcentaje: `${cat.percentage.toFixed(2)}%`,
    }));
  }, [categories]);

  const handleExportExcel = (): void => {
    exportToExcel(excelData, {
      filename: `ventas-por-categoria-${format(new Date(), 'yyyy-MM-dd')}`,
      sheetName: 'Ventas por Categoría',
      columns: REPORT_COLUMNS.salesByCategory,
    }, { report: 'sales.by_category', storeId, startDate: dateRange.startDate, endDate: dateRange.endDate });
  };

  return (
    <div className="space-y-6 p-6">
      <ReportHeader
        title="Ventas por Categoría"
        description="Distribución de ventas por categorías de productos con porcentajes"
        onExportExcel={handleExportExcel}
        isExporting={isExporting}
        exportDisabled={!categories || isPlaceholderData}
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
              title="Categorías"
              value={summary.totalCategories}
              icon={<IconCategory className="size-5" />}
              suffix=" categorías"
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

        <div className="grid *:min-w-0 gap-6 @3xl:grid-cols-2">
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <IconChartPie className="size-5 text-primary" />
                <CardTitle>Distribución por Categoría</CardTitle>
              </div>
              <CardDescription>Porcentaje de ingresos por categoría</CardDescription>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <Skeleton className="h-[400px] w-full" />
              ) : pieChartData.length > 0 ? (
                <>
                  <ResponsiveContainer width="100%" height={280}>
                    <PieChart>
                      <Pie
                        data={pieChartData}
                        cx="50%"
                        cy="50%"
                        outerRadius={120}
                        fill="#8884d8"
                        dataKey="value"
                      >
                        {pieChartData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        content={({ active, payload }) => {
                          if (active && payload && payload.length) {
                            return (
                              <div className="max-w-60 rounded-lg border bg-background p-3 shadow-lg [overflow-wrap:anywhere]">
                                <p className="font-semibold text-sm mb-2">
                                  {payload[0].name}
                                </p>
                                <div className="space-y-1 text-xs">
                                  <div className="flex items-center justify-between gap-4">
                                    <span className="text-muted-foreground">Ingresos:</span>
                                    <span className="font-medium">
                                      {formatCurrency(Number(payload[0].value))}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between gap-4">
                                    <span className="text-muted-foreground">Porcentaje:</span>
                                    <span className="font-medium">
                                      {payload[0].payload.percentage.toFixed(1)}%
                                    </span>
                                  </div>
                                </div>
                              </div>
                            );
                          }
                          return null;
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <PieLegend
                    items={pieChartData.map((entry, index) => ({
                      name: entry.name,
                      detail: `${entry.percentage.toFixed(1)}%`,
                      color: COLORS[index % COLORS.length],
                    }))}
                  />
                </>
              ) : (
                <div className="flex h-[400px] items-center justify-center">
                  <div className="text-center">
                    <IconCategory className="mx-auto size-12 text-muted-foreground mb-4" />
                    <p className="text-sm text-muted-foreground">
                      No hay datos de categorías para el período seleccionado
                    </p>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <IconChartBar className="size-5 text-primary" />
                <CardTitle>Comparación de Categorías</CardTitle>
              </div>
              <CardDescription>Ingresos y ganancias por categoría</CardDescription>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <Skeleton className="h-[400px] w-full" />
              ) : barChartData.length > 0 ? (
                <ResponsiveContainer width="100%" height={nameAxis.chartHeight}>
                  <BarChart data={barChartData} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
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
                                  <span className="text-muted-foreground">Ingresos:</span>
                                  <span className="font-medium">
                                    {formatCurrency(Number(payload[0].value))}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-4">
                                  <span className="text-muted-foreground">Ganancia:</span>
                                  <span className="font-medium text-green-600">
                                    {formatCurrency(Number(payload[1].value))}
                                  </span>
                                </div>
                              </div>
                            </div>
                          );
                        }
                        return null;
                      }}
                    />
                    <Legend itemSorter={null} />
                    <Bar dataKey="revenue" name="Ingresos" fill="hsl(220, 90%, 56%)" radius={[0, 4, 4, 0]} />
                    <Bar dataKey="profit" name="Ganancia" fill="hsl(142, 76%, 36%)" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : null}
            </CardContent>
          </Card>
        </div>

        {(isLoading || (categories && categories.length > 0)) && (
          <Card>
            <CardHeader>
              <CardTitle>Detalle de Categorías</CardTitle>
              <CardDescription>
                Lista completa de categorías con métricas de ventas
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table loading={isLoading} refreshing={isFetching} className="[&_td]:whitespace-normal">
                <TableHeader>
                  <TableRow>
                    <TableHead>#</TableHead>
                    <TableHead>Categoría</TableHead>
                    <TableHead className="text-right">Ventas</TableHead>
                    <TableHead className="text-right">Ingresos</TableHead>
                    <TableHead className="text-right">Ganancia</TableHead>
                    <TableHead className="text-right">Margen</TableHead>
                    <TableHead className="text-right">% Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody columns={7}>
                  {categories?.map((category, index) => (
                    <TableRow key={category.categoryId ?? 'sin-categoria'}>
                      <TableCell>{index + 1}</TableCell>
                      <TableCell className="font-medium">{category.categoryName}</TableCell>
                      <TableCell className="text-right">{category.salesCount}</TableCell>
                      <TableCell className="text-right font-medium">
                        {formatCurrency(category.revenue)}
                      </TableCell>
                      <TableCell className="text-right text-green-600 font-medium">
                        {formatCurrency(category.profit)}
                      </TableCell>
                      <TableCell className="text-right">{category.profitMargin.toFixed(1)}%</TableCell>
                      <TableCell className="text-right font-medium">
                        {category.percentage.toFixed(1)}%
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                {categories && (
                  <TableFooter className="bg-transparent">
                    <TableRow className="border-t-2 font-bold">
                      <TableCell colSpan={2} className="p-2">Total</TableCell>
                      <TableCell className="text-right">
                        {categories.reduce((sum, c) => sum + c.salesCount, 0)}
                      </TableCell>
                      <TableCell className="text-right">
                        {formatCurrency(summary.totalRevenue)}
                      </TableCell>
                      <TableCell className="text-right text-green-600">
                        {formatCurrency(summary.totalProfit)}
                      </TableCell>
                      <TableCell className="text-right">
                        {((summary.totalProfit / summary.totalRevenue) * 100).toFixed(1)}%
                      </TableCell>
                      <TableCell className="text-right">100%</TableCell>
                    </TableRow>
                  </TableFooter>
                )}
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
