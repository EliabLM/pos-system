'use client';

import React, { useState, useMemo } from 'react';
import {
  IconCreditCard,
  IconCash,
  IconReceipt,
  IconChartPie,
} from '@tabler/icons-react';
import { subDays, format } from 'date-fns';
import {
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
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
import { useSalesByPayment } from '@/hooks/useSalesReports';
import { useExport } from '@/hooks/useExport';
import { REPORT_COLUMNS, type ReportRow } from '@/lib/export/report-columns';
import type { DateRangeFilter } from '@/interfaces/reports';
import { paymentTypeLabel } from '@/lib/labels';

const COLORS = [
  'hsl(220, 90%, 56%)',
  'hsl(142, 76%, 36%)',
  'hsl(221, 83%, 53%)',
  'hsl(262, 83%, 58%)',
  'hsl(24, 95%, 53%)',
  'hsl(346, 87%, 43%)',
];

export default function SalesByPaymentReportPage(): React.ReactElement {
  const [dateRange, setDateRange] = useState<DateRangeFilter>({
    startDate: subDays(new Date(), 30),
    endDate: new Date(),
  });

  const [storeId, setStoreId] = useState<string | undefined>(undefined);

  const { data: paymentMethods, isLoading, isFetching, isPlaceholderData, error } = useSalesByPayment({
    storeId,
    dateRange,
  });

  const { exportToExcel, isExporting } = useExport<ReportRow<'salesByPayment'>>();

  const formatCurrency = (value: number): string => {
    return new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: 'COP',
      minimumFractionDigits: 0,
    }).format(value);
  };

  const pieChartData = useMemo(() => {
    if (!paymentMethods) return [];
    return paymentMethods.map((pm) => ({
      name: pm.paymentMethodName,
      value: pm.totalAmount,
      percentage: pm.percentage,
    }));
  }, [paymentMethods]);

  const topPaymentMethods = useMemo(() => {
    if (!paymentMethods || paymentMethods.length === 0) return [];
    return paymentMethods.slice(0, 3);
  }, [paymentMethods]);

  const summary = useMemo(() => {
    if (!paymentMethods) {
      return { totalMethods: 0, totalAmount: 0, totalTransactions: 0 };
    }
    return {
      totalMethods: paymentMethods.length,
      totalAmount: paymentMethods.reduce((sum, pm) => sum + pm.totalAmount, 0),
      totalTransactions: paymentMethods.reduce((sum, pm) => sum + pm.transactionCount, 0),
    };
  }, [paymentMethods]);

  const excelData = useMemo(() => {
    if (!paymentMethods) return [];
    return paymentMethods.map((pm): ReportRow<'salesByPayment'> => ({
      metodo: pm.paymentMethodName,
      tipo: paymentTypeLabel(pm.paymentType),
      transacciones: pm.transactionCount,
      monto: formatCurrency(pm.totalAmount),
      ticketPromedio: formatCurrency(pm.averageTicket),
      porcentaje: `${pm.percentage.toFixed(2)}%`,
    }));
  }, [paymentMethods]);

  const handleExportExcel = (): void => {
    exportToExcel(excelData, {
      filename: `ventas-por-pago-${format(new Date(), 'yyyy-MM-dd')}`,
      sheetName: 'Ventas por Método de Pago',
      columns: REPORT_COLUMNS.salesByPayment,
    }, { report: 'sales.by_payment_method', storeId, startDate: dateRange.startDate, endDate: dateRange.endDate });
  };

  return (
    <div className="space-y-6 p-6">
      <ReportHeader
        title="Ventas por Método de Pago"
        description="Dinero cobrado en el período, según la fecha de cada pago y su método (sin saldos a crédito)"
        onExportExcel={handleExportExcel}
        isExporting={isExporting}
        exportDisabled={!paymentMethods || isPlaceholderData}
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
              title="Métodos de Pago"
              value={summary.totalMethods}
              icon={<IconCreditCard className="size-5" />}
              suffix=" métodos"
            />
            <KpiCard
              title="Monto Total"
              value={formatCurrency(summary.totalAmount)}
              icon={<IconCash className="size-5" />}
            />
            <KpiCard
              title="Transacciones"
              value={summary.totalTransactions}
              icon={<IconReceipt className="size-5" />}
              suffix=" pagos"
            />
          </div>
        )}

        {topPaymentMethods.length > 0 && (
          <div>
            <h3 className="text-lg font-semibold mb-4">Los 3 métodos de pago con más ingresos</h3>
            <div className="grid gap-4 @min-[50rem]:grid-cols-3">
              {topPaymentMethods.map((method, index) => (
                <Card key={method.paymentMethodId} className="border-primary/20">
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-sm font-medium text-muted-foreground">
                        #{index + 1} {paymentTypeLabel(method.paymentType)}
                      </CardTitle>
                      <div className="rounded-full bg-primary/10 px-2 py-1 text-xs font-bold text-primary">
                        {method.percentage.toFixed(1)}%
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <p className="font-semibold text-lg mb-1">{method.paymentMethodName}</p>
                    <div className="space-y-1 text-sm">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Monto:</span>
                        <span className="font-medium">
                          {formatCurrency(method.totalAmount)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Transacciones:</span>
                        <span className="font-medium">{method.transactionCount}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Ticket Promedio:</span>
                        <span className="font-medium">
                          {formatCurrency(method.averageTicket)}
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
              <IconChartPie className="size-5 text-primary" />
              <CardTitle>Distribución por Método de Pago</CardTitle>
            </div>
            <CardDescription>Porcentaje de ventas por método de pago</CardDescription>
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
                                  <span className="text-muted-foreground">Monto:</span>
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
                  <IconCreditCard className="mx-auto size-12 text-muted-foreground mb-4" />
                  <p className="text-sm text-muted-foreground">
                    No hay datos de métodos de pago para el período seleccionado
                  </p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {(isLoading || (paymentMethods && paymentMethods.length > 0)) && (
          <Card>
            <CardHeader>
              <CardTitle>Detalle de Métodos de Pago</CardTitle>
              <CardDescription>
                Lista completa de métodos de pago con métricas
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table loading={isLoading} refreshing={isFetching} className="[&_td]:whitespace-normal">
                <TableHeader>
                  <TableRow>
                    <TableHead>#</TableHead>
                    <TableHead>Método</TableHead>
                    <TableHead>Tipo</TableHead>
                    <TableHead className="text-right">Transacciones</TableHead>
                    <TableHead className="text-right">Monto Total</TableHead>
                    <TableHead className="text-right">Ticket Promedio</TableHead>
                    <TableHead className="text-right">% Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody columns={7}>
                  {paymentMethods?.map((method, index) => (
                    <TableRow key={method.paymentMethodId}>
                      <TableCell>{index + 1}</TableCell>
                      <TableCell className="font-medium">{method.paymentMethodName}</TableCell>
                      <TableCell>
                        <span className="inline-flex items-center rounded-full px-2 py-1 text-xs font-medium bg-primary/10 text-primary">
                          {paymentTypeLabel(method.paymentType)}
                        </span>
                      </TableCell>
                      <TableCell className="text-right">{method.transactionCount}</TableCell>
                      <TableCell className="text-right font-medium">
                        {formatCurrency(method.totalAmount)}
                      </TableCell>
                      <TableCell className="text-right">
                        {formatCurrency(method.averageTicket)}
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        {method.percentage.toFixed(1)}%
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                {paymentMethods && (
                  <TableFooter className="bg-transparent">
                    <TableRow className="border-t-2 font-bold">
                      <TableCell colSpan={3} className="p-2">Total</TableCell>
                      <TableCell className="text-right">{summary.totalTransactions}</TableCell>
                      <TableCell className="text-right">{formatCurrency(summary.totalAmount)}</TableCell>
                      <TableCell className="text-right">
                        {formatCurrency(summary.totalAmount / summary.totalTransactions)}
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
