'use client';

import React, { useState, useMemo } from 'react';
import {
  IconUsers,
  IconCash,
  IconShoppingCart,
  IconChartBar,
  IconMail,
  IconCalendar,
} from '@tabler/icons-react';
import { subDays, format } from 'date-fns';
import { es } from 'date-fns/locale';
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  CartesianGrid,
  XAxis,
  YAxis,
  Cell,
} from 'recharts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import { useTopCustomers, useCustomerSummary } from '@/hooks/useCustomerReports';
import { useExport } from '@/hooks/useExport';
import { REPORT_COLUMNS, type ReportRow } from '@/lib/export/report-columns';
import type { DateRangeFilter } from '@/interfaces/reports';

const CHART_COLOR = 'hsl(220, 90%, 56%)';

export default function TopCustomersReportPage(): React.ReactElement {
  const [dateRange, setDateRange] = useState<DateRangeFilter>({
    startDate: subDays(new Date(), 30),
    endDate: new Date(),
  });

  const [storeId, setStoreId] = useState<string | undefined>(undefined);

  const { data: customers, isLoading: isLoadingCustomers, isFetching, isPlaceholderData, error } = useTopCustomers({
    storeId,
    dateRange,
  });

  const { data: summary, isLoading: isLoadingSummary } = useCustomerSummary({
    storeId,
    dateRange,
  });

  const { exportToExcel, isExporting } = useExport<ReportRow<'customersTop'>>();

  const formatCurrency = (value: number): string => {
    return new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: 'COP',
      minimumFractionDigits: 0,
    }).format(value);
  };

  const chartData = useMemo(() => {
    if (!customers) return [];
    return customers.slice(0, 10).map((customer) => ({
      name: customer.customerName,
      totalSpent: customer.totalSpent,
    }));
  }, [customers]);

  const nameAxis = useNameAxis(chartData.length);

  const excelData = useMemo(() => {
    if (!customers) return [];
    return customers.map((customer): ReportRow<'customersTop'> => ({
      cliente: customer.customerName,
      email: customer.email || 'N/A',
      compras: customer.totalPurchases,
      total: formatCurrency(customer.totalSpent),
      ticket_promedio: formatCurrency(customer.averageTicket),
      frecuencia: `${customer.frequency.toFixed(2)} compras/mes`,
      ultima_compra: format(new Date(customer.lastPurchaseDate), 'dd/MM/yyyy', { locale: es }),
    }));
  }, [customers]);

  const handleExportExcel = (): void => {
    exportToExcel(excelData, {
      filename: `mejores-clientes-${format(new Date(), 'yyyy-MM-dd')}`,
      sheetName: 'Mejores Clientes',
      columns: REPORT_COLUMNS.customersTop,
    }, { report: 'customers.top', storeId, startDate: dateRange.startDate, endDate: dateRange.endDate });
  };

  const isLoading = isLoadingCustomers || isLoadingSummary;

  return (
    <div className="space-y-6 p-6">
      <ReportHeader
        title="Mejores Clientes"
        description="Análisis de los mejores clientes por volumen de compras"
        onExportExcel={handleExportExcel}
        isExporting={isExporting}
        exportDisabled={!customers || isPlaceholderData}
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
          <div className="grid gap-4 @xl:grid-cols-2 @min-[60rem]:grid-cols-4">
            {[...Array(4)].map((_, i) => (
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
          <div className="grid gap-4 @xl:grid-cols-2 @min-[60rem]:grid-cols-4">
            <KpiCard
              title="Total Clientes"
              value={summary.totalCustomers}
              icon={<IconUsers className="size-5" />}
              suffix=" clientes"
            />
            <KpiCard
              title="Clientes Activos"
              value={summary.activeCustomers}
              icon={<IconUsers className="size-5" />}
              suffix=" activos"
            />
            <KpiCard
              title="Valor Promedio"
              value={formatCurrency(summary.averagePurchaseValue)}
              icon={<IconCash className="size-5" />}
            />
            <KpiCard
              title="CLV"
              value={formatCurrency(summary.customerLifetimeValue)}
              icon={<IconShoppingCart className="size-5" />}
            />
          </div>
        ) : null}

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <IconChartBar className="size-5 text-primary" />
              <CardTitle>Los 10 clientes con más ingresos</CardTitle>
            </div>
            <CardDescription>Clientes que generan mayores ingresos</CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-[400px] w-full" />
            ) : chartData.length > 0 ? (
              <ResponsiveContainer width="100%" height={nameAxis.chartHeight}>
                <BarChart data={chartData} layout="vertical">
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
                            <div className="text-xs">
                              <span className="text-muted-foreground">Total: </span>
                              <span className="font-medium">
                                {formatCurrency(Number(payload[0].value))}
                              </span>
                            </div>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Bar dataKey="totalSpent" radius={[0, 4, 4, 0]}>
                    {chartData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={CHART_COLOR} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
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

        {(isLoadingCustomers || (customers && customers.length > 0)) && (
          <Card>
            <CardHeader>
              <CardTitle>Detalle de Clientes</CardTitle>
              <CardDescription>
                Lista completa de clientes con métricas de compra
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table loading={isLoadingCustomers} refreshing={isFetching} className="[&_td]:whitespace-normal">
                <TableHeader>
                  <TableRow>
                    <TableHead>#</TableHead>
                    <TableHead>Cliente</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead className="text-right">Compras</TableHead>
                    <TableHead className="text-right">Total Gastado</TableHead>
                    <TableHead className="text-right">Ticket Promedio</TableHead>
                    <TableHead className="text-right">Frecuencia</TableHead>
                    <TableHead className="text-right">Última Compra</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody columns={8}>
                  {customers?.map((customer, index) => (
                    <TableRow key={customer.customerId}>
                      <TableCell>{index + 1}</TableCell>
                      <TableCell className="font-medium">{customer.customerName}</TableCell>
                      <TableCell>
                        {customer.email ? (
                          <div className="flex items-center gap-1">
                            <IconMail className="size-3 text-muted-foreground" />
                            <span className="text-xs">{customer.email}</span>
                          </div>
                        ) : (
                          <span className="text-muted-foreground text-xs">N/A</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">{customer.totalPurchases}</TableCell>
                      <TableCell className="text-right font-medium text-green-600">
                        {formatCurrency(customer.totalSpent)}
                      </TableCell>
                      <TableCell className="text-right">
                        {formatCurrency(customer.averageTicket)}
                      </TableCell>
                      <TableCell className="text-right">
                        {customer.frequency.toFixed(2)} /mes
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          <IconCalendar className="size-3 text-muted-foreground" />
                          <span className="text-xs">
                            {format(new Date(customer.lastPurchaseDate), 'dd/MM/yyyy', { locale: es })}
                          </span>
                        </div>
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
