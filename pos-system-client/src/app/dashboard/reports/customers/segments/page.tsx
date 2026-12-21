'use client';

import React, { useState, useMemo } from 'react';
import {
  IconUsers,
  IconCash,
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
import { ReportFilters } from '@/app/dashboard/reports/components/report-filters';
import { useCustomerSegments, useCustomerSummary } from '@/hooks/useCustomerReports';
import { useExport } from '@/hooks/useExport';
import { REPORT_COLUMNS, type ReportRow } from '@pos/core/report-columns';
import type { DateRangeFilter } from '@/interfaces/reports';

const COLORS = [
  'hsl(262, 83%, 58%)',
  'hsl(220, 90%, 56%)',
  'hsl(142, 76%, 36%)',
  'hsl(24, 95%, 53%)',
];

export default function CustomerSegmentsReportPage(): React.ReactElement {
  const [dateRange, setDateRange] = useState<DateRangeFilter>({
    startDate: subDays(new Date(), 30),
    endDate: new Date(),
  });

  const [storeId, setStoreId] = useState<string | undefined>(undefined);

  const { data: segments, isLoading: isLoadingSegments, isFetching, isPlaceholderData, error } = useCustomerSegments({
    storeId,
    dateRange,
  });

  const { data: summary, isLoading: isLoadingSummary } = useCustomerSummary({
    storeId,
    dateRange,
  });

  const { exportToExcel, isExporting } = useExport<ReportRow<'customersSegments'>>();

  const formatCurrency = (value: number): string => {
    return new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: 'COP',
      minimumFractionDigits: 0,
    }).format(value);
  };

  const pieChartData = useMemo(() => {
    if (!segments) return [];
    return segments.map((segment) => ({
      name: segment.segment,
      value: segment.customerCount,
      revenue: segment.totalRevenue,
    }));
  }, [segments]);

  const barChartData = useMemo(() => {
    if (!segments) return [];
    return segments.map((segment) => ({
      name: segment.segment,
      revenue: segment.totalRevenue,
      customers: segment.customerCount,
    }));
  }, [segments]);

  const summaryMetrics = useMemo(() => {
    if (!segments) return { totalRevenue: 0, totalCustomers: 0 };
    return {
      totalRevenue: segments.reduce((sum, s) => sum + s.totalRevenue, 0),
      totalCustomers: segments.reduce((sum, s) => sum + s.customerCount, 0),
    };
  }, [segments]);

  const excelData = useMemo(() => {
    if (!segments) return [];
    return segments.map((segment): ReportRow<'customersSegments'> => ({
      segmento: segment.segment,
      clientes: segment.customerCount,
      ingresos: formatCurrency(segment.totalRevenue),
      promedio_gastado: formatCurrency(segment.averageSpent),
      porcentaje: `${segment.percentage.toFixed(2)}%`,
    }));
  }, [segments]);

  const handleExportExcel = (): void => {
    exportToExcel(excelData, {
      filename: `segmentos-clientes-${format(new Date(), 'yyyy-MM-dd')}`,
      sheetName: 'Segmentos de Clientes',
      columns: REPORT_COLUMNS.customersSegments,
    }, { report: 'customers.segments', storeId, startDate: dateRange.startDate, endDate: dateRange.endDate });
  };

  const isLoading = isLoadingSegments || isLoadingSummary;

  return (
    <div className="space-y-6 p-6">
      <ReportHeader
        title="Segmentos de Clientes"
        description="Clasificación de clientes por nivel de gasto (VIP, Premium, Regular, Ocasional)"
        onExportExcel={handleExportExcel}
        isExporting={isExporting}
        exportDisabled={!segments || isPlaceholderData}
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
        ) : summary ? (
          <div className="grid gap-4 @min-[50rem]:grid-cols-3">
            <KpiCard
              title="Clientes con compras"
              value={summary.activeCustomers}
              icon={<IconUsers className="size-5" />}
              suffix=" clientes"
            />
            <KpiCard
              title="Ingresos Totales"
              value={formatCurrency(summaryMetrics.totalRevenue)}
              icon={<IconCash className="size-5" />}
            />
            <KpiCard
              title="Valor Promedio"
              value={formatCurrency(summary.averagePurchaseValue)}
              icon={<IconCash className="size-5" />}
            />
          </div>
        ) : null}

        <div className="grid gap-6 @3xl:grid-cols-2">
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <IconChartPie className="size-5 text-primary" />
                <CardTitle>Distribución de Clientes</CardTitle>
              </div>
              <CardDescription>Cantidad de clientes por segmento</CardDescription>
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
                              <div className="rounded-lg border bg-background p-3 shadow-lg">
                                <p className="font-semibold text-sm mb-2">
                                  {payload[0].name}
                                </p>
                                <div className="space-y-1 text-xs">
                                  <div className="flex items-center justify-between gap-4">
                                    <span className="text-muted-foreground">Clientes:</span>
                                    <span className="font-medium">
                                      {payload[0].value}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between gap-4">
                                    <span className="text-muted-foreground">Ingresos:</span>
                                    <span className="font-medium">
                                      {formatCurrency(Number(payload[0].payload.revenue))}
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
                      detail: String(entry.value),
                      color: COLORS[index % COLORS.length],
                    }))}
                  />
                </>
              ) : (
                <div className="flex h-[400px] items-center justify-center">
                  <div className="text-center">
                    <IconUsers className="mx-auto size-12 text-muted-foreground mb-4" />
                    <p className="text-sm text-muted-foreground">
                      No hay datos de clientes para el período seleccionado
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
                <CardTitle>Ingresos por Segmento</CardTitle>
              </div>
              <CardDescription>Comparación de ingresos entre segmentos</CardDescription>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <Skeleton className="h-[400px] w-full" />
              ) : barChartData.length > 0 ? (
                <ResponsiveContainer width="100%" height={400}>
                  <BarChart data={barChartData}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                    <XAxis
                      dataKey="name"
                      tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
                    />
                    <YAxis
                      tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
                      tickFormatter={(value: number) =>
                        new Intl.NumberFormat('es-CO', {
                          notation: 'compact',
                          compactDisplay: 'short',
                        }).format(value)
                      }
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (active && payload && payload.length) {
                          return (
                            <div className="rounded-lg border bg-background p-3 shadow-lg">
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
                                  <span className="text-muted-foreground">Clientes:</span>
                                  <span className="font-medium">
                                    {payload[0].payload.customers}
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
                    <Bar dataKey="revenue" name="Ingresos" fill="var(--muted-foreground)" radius={[4, 4, 0, 0]}>
                      {barChartData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : null}
            </CardContent>
          </Card>
        </div>

        {(isLoadingSegments || (segments && segments.length > 0)) && (
          <Card>
            <CardHeader>
              <CardTitle>Detalle de Segmentos</CardTitle>
              <CardDescription>
                Métricas detalladas por segmento de clientes
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table loading={isLoadingSegments} refreshing={isFetching} className="[&_td]:whitespace-normal">
                <TableHeader>
                  <TableRow>
                    <TableHead>Segmento</TableHead>
                    <TableHead className="text-right">Clientes</TableHead>
                    <TableHead className="text-right">Ingresos</TableHead>
                    <TableHead className="text-right">Promedio Gastado</TableHead>
                    <TableHead className="text-right">% Ingresos</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody columns={5}>
                  {segments?.map((segment, index) => (
                    <TableRow key={segment.segment}>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <div
                            className="size-3 rounded-full"
                            style={{ backgroundColor: COLORS[index % COLORS.length] }}
                          />
                          <span className="font-medium">{segment.segment}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-right">{segment.customerCount}</TableCell>
                      <TableCell className="text-right font-medium text-green-600">
                        {formatCurrency(segment.totalRevenue)}
                      </TableCell>
                      <TableCell className="text-right">
                        {formatCurrency(segment.averageSpent)}
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        {segment.percentage.toFixed(1)}%
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                {segments && (
                  <TableFooter className="bg-transparent">
                    <TableRow className="border-t-2 font-bold">
                      <TableCell>Total</TableCell>
                      <TableCell className="text-right">
                        {summaryMetrics.totalCustomers}
                      </TableCell>
                      <TableCell className="text-right text-green-600">
                        {formatCurrency(summaryMetrics.totalRevenue)}
                      </TableCell>
                      <TableCell className="text-right">
                        {summaryMetrics.totalCustomers > 0
                          ? formatCurrency(summaryMetrics.totalRevenue / summaryMetrics.totalCustomers)
                          : '$0'}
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
