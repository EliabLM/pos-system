'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import {
  IconCashBanknote,
  IconTrendingUp,
  IconTrendingDown,
  IconChartLine,
  IconCash,
  IconArrowUp,
  IconArrowDown,
  IconReceipt,
  IconTruckDelivery,
} from '@tabler/icons-react';
import { subDays } from 'date-fns';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Pie,
  PieChart,
  Cell,
} from 'recharts';
import { PieLegend } from '@/components/charts/pie-legend';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { KpiCard } from '@/components/dashboard/kpi-card';
import { ReportHeader } from '@/app/dashboard/reports/components/report-header';
import { ReportFilters } from '@/app/dashboard/reports/components/report-filters';
import { useCashFlowReport } from '@/hooks/useFinancialReports';
import { useExport } from '@/hooks/useExport';
import { rangeDays } from '@/app/dashboard/reports/components/report-range';
import { formatCashFlowMoney } from './cash-flow-money';

const STORE_NOTE = 'No incluye los gastos generales del negocio, los pagos a proveedores ni los préstamos';
const NOT_COUNTED =
  'Las compras, los retiros de caja, las devoluciones y las rebajas de proveedores no cuentan como salidas.';

export default function CashFlowReportPage(): React.ReactElement {
  const [dateRange, setDateRange] = useState({
    startDate: subDays(new Date(), 30),
    endDate: new Date(),
  });

  const [storeId, setStoreId] = useState<string | undefined>(undefined);

  const { data: reportData, isLoading, isPlaceholderData, error } = useCashFlowReport({
    storeId,
    startDate: dateRange.startDate.toISOString(),
    endDate: dateRange.endDate.toISOString(),
  });

  const { exportToExcel, isExporting } = useExport();

  const formatCurrency = formatCashFlowMoney;
  const outflowsByMethod = reportData?.summary?.outflowsByMethod ?? [];
  const range = rangeDays(dateRange);
  const expensesHref = `/dashboard/expenses?from=${range.from}&to=${range.to}${storeId ? `&store=${storeId}` : ''}`;

  const chartData = useMemo(() => {
    if (!reportData?.data) return [];
    return reportData.data.map((item) => ({
      period: item.period,
      inflows: item.inflows,
      outflows: item.outflows,
      net: item.net,
    }));
  }, [reportData]);

  const pieColors = [
    'hsl(142 76% 36%)',
    'hsl(217 91% 60%)',
    'hsl(262 83% 58%)',
    'hsl(47 96% 53%)',
    'hsl(0 84% 60%)',
    'hsl(173 58% 39%)',
    'hsl(24 95% 53%)',
  ];


  const handleExportExcel = (): void => {
    exportToExcel({ report: 'financial.cash_flow', storeId, startDate: dateRange.startDate, endDate: dateRange.endDate });
  };

  return (
    <div className="space-y-6 p-6">
      <ReportHeader
        title="Entradas y salidas de dinero"
        description="Lo que cobraste, los préstamos que recibiste, los gastos, los pagos a proveedores y los pagos de préstamos, por medio de pago, con el neto"
        onExportExcel={handleExportExcel}
        isExporting={isExporting}
        exportDisabled={!reportData || isPlaceholderData}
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
          <div className="grid gap-4 @min-[50rem]:grid-cols-4">
            {[...Array(4)].map((_, i) => (
              <Card key={i}>
                <CardHeader className="pb-2">
                  <Skeleton className="h-4 w-24" />
                </CardHeader>
                <CardContent>
                  <Skeleton className="h-8 w-32 mb-2" />
                  <Skeleton className="h-4 w-28" />
                </CardContent>
              </Card>
            ))}
          </div>
        ) : reportData?.summary ? (
          <div
            className={`grid gap-4 ${reportData.summary.loanPaymentOutflows > 0 ? '@min-[50rem]:grid-cols-5' : '@min-[50rem]:grid-cols-4'}`}>
            <KpiCard
              title="Entradas"
              value={formatCurrency(reportData.summary.cashInflows)}
              icon={<IconTrendingUp className="size-5 text-green-600" />}
            />
            <KpiCard
              title="Gastos"
              value={formatCurrency(reportData.summary.expenseOutflows)}
              icon={<IconTrendingDown className="size-5 text-red-600" />}
            />
            <KpiCard
              title="Pagos a proveedores"
              value={formatCurrency(reportData.summary.supplierPaymentOutflows)}
              icon={<IconTruckDelivery className="size-5 text-red-600" />}
            />
            {reportData.summary.loanPaymentOutflows > 0 && (
              <KpiCard
                title="Pagos de préstamos"
                value={formatCurrency(reportData.summary.loanPaymentOutflows)}
                icon={<IconCashBanknote className="size-5 text-red-600" />}
              />
            )}
            <KpiCard
              title="Neto"
              value={formatCurrency(reportData.summary.netCashFlow)}
              icon={
                <IconCash
                  className={`size-5 ${reportData.summary.netCashFlow >= 0 ? 'text-green-600' : 'text-red-600'}`}
                />
              }
            />
          </div>
        ) : null}

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <IconChartLine className="size-5 text-primary" />
              <CardTitle>Tendencia de entradas y salidas</CardTitle>
            </div>
            <CardDescription>
              Evolución de entradas, salidas y neto en el período
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-[400px] w-full" />
            ) : chartData.length > 0 ? (
              <ResponsiveContainer width="100%" height={400}>
                <AreaChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                  <XAxis
                    dataKey="period"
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
                              {payload[0].payload.period}
                            </p>
                            <div className="space-y-1 text-xs">
                              <div className="flex items-center justify-between gap-4">
                                <span className="text-muted-foreground">Entradas:</span>
                                <span className="font-medium text-green-600">
                                  {formatCurrency(payload[0].payload.inflows)}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-4">
                                <span className="text-muted-foreground">Salidas:</span>
                                <span className="font-medium text-red-600">
                                  {formatCurrency(payload[0].payload.outflows)}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-4">
                                <span className="text-muted-foreground">Neto:</span>
                                <span className={`font-bold ${payload[0].payload.net >= 0 ? 'text-blue-600' : 'text-orange-600'}`}>
                                  {formatCurrency(payload[0].payload.net)}
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="inflows"
                    stroke="hsl(142 76% 36%)"
                    fill="hsl(142 76% 36%)"
                    fillOpacity={0.3}
                    strokeWidth={2}
                    name="Entradas"
                  />
                  <Area
                    type="monotone"
                    dataKey="outflows"
                    stroke="hsl(0 84% 60%)"
                    fill="hsl(0 84% 60%)"
                    fillOpacity={0.2}
                    strokeWidth={2}
                    name="Salidas"
                  />
                  <Area
                    type="monotone"
                    dataKey="net"
                    stroke="hsl(217 91% 60%)"
                    fill="hsl(217 91% 60%)"
                    fillOpacity={0.1}
                    strokeWidth={2}
                    name="Neto"
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-[400px] items-center justify-center">
                <div className="text-center">
                  <IconCashBanknote className="mx-auto size-12 text-muted-foreground mb-4" />
                  <p className="text-sm text-muted-foreground">
                    No hay entradas ni salidas de dinero en el período seleccionado
                  </p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {reportData?.summary?.cashByMethod && reportData.summary.cashByMethod.length > 0 && (
          <div className="grid gap-4 @3xl:grid-cols-2">
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <IconCashBanknote className="size-5 text-primary" />
                  <CardTitle>Distribución por Método de Pago</CardTitle>
                </div>
                <CardDescription>
                  Porcentaje de efectivo recibido por cada método
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={240}>
                  <PieChart>
                    <Pie
                      data={reportData.summary.cashByMethod}
                      dataKey="amount"
                      nameKey="method"
                      cx="50%"
                      cy="50%"
                      outerRadius={100}
                    >
                      {reportData.summary.cashByMethod.map((_, index) => (
                        <Cell
                          key={`cell-${index}`}
                          fill={pieColors[index % pieColors.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(value) => formatCurrency(Number(value))}
                      contentStyle={{
                        backgroundColor: 'var(--popover)',
                        borderColor: 'var(--border)',
                      }}
                      itemStyle={{ color: 'var(--popover-foreground)' }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <PieLegend
                  items={reportData.summary.cashByMethod.map((entry, index) => ({
                    name: entry.method,
                    detail: `${((entry.amount / (reportData.summary?.cashInflows || 1)) * 100).toFixed(1)}%`,
                    color: pieColors[index % pieColors.length],
                  }))}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <IconCash className="size-5 text-primary" />
                  <CardTitle>Detalle por Método de Pago</CardTitle>
                </div>
                <CardDescription>
                  Montos recibidos por cada método de pago
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {reportData.summary.cashByMethod.map((method, index) => {
                    const percentage = reportData.summary
                      ? (method.amount / reportData.summary.cashInflows) * 100
                      : 0;

                    return (
                      <div
                        key={method.method}
                        className="flex items-center justify-between border-b pb-3"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div
                            className="size-4 shrink-0 rounded-full"
                            style={{ backgroundColor: pieColors[index % pieColors.length] }}
                          />
                          <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{method.method}</span>
                        </div>
                        <div className="text-right">
                          <div className="font-bold">{formatCurrency(method.amount)}</div>
                          <div className="text-xs text-muted-foreground">
                            {percentage.toFixed(1)}%
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {reportData?.summary && (
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <IconReceipt className="size-5 text-primary" />
                <CardTitle>Salidas por medio de pago</CardTitle>
              </div>
              <CardDescription>
                {storeId ? `Gastos de esta tienda. ${STORE_NOTE}` : 'Gastos, pagos a proveedores y pagos de préstamos de todo el negocio'}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {outflowsByMethod.length > 0 ? (
                <ul className="space-y-3" aria-label="Salidas por medio de pago">
                  {outflowsByMethod.map((method, index) => (
                    <li key={method.method} className="flex items-center justify-between gap-3 border-b pb-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <div
                          className="size-4 shrink-0 rounded-full"
                          style={{ backgroundColor: pieColors[index % pieColors.length] }}
                        />
                        <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{method.method}</span>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-bold">{formatCurrency(method.amount)}</div>
                        <div className="text-xs text-muted-foreground">
                          {((method.amount / (reportData.summary?.cashOutflows || 1)) * 100).toFixed(1)}%
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-center text-sm text-muted-foreground">No registraste gastos, pagos a proveedores ni pagos de préstamos en este período.</p>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <Link href={expensesHref} className="font-medium text-primary underline-offset-4 hover:underline">
                  Ver gastos
                </Link>
                <span className="text-muted-foreground">{NOT_COUNTED}</span>
              </div>
            </CardContent>
          </Card>
        )}

        {reportData?.summary && (
          <Card>
            <CardHeader>
              <CardTitle>Resumen de entradas y salidas</CardTitle>
              <CardDescription>
                Cálculo del neto de dinero
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                <div className="flex items-center justify-between py-2 border-b">
                  <div className="flex items-center gap-2">
                    <IconArrowUp className="size-4 text-green-600" />
                    <span className="font-medium text-green-900 dark:text-green-100">
                      Entradas
                    </span>
                  </div>
                  <span className="text-lg font-bold text-green-600">
                    {formatCurrency(reportData.summary.cashInflows)}
                  </span>
                </div>

                {reportData.summary.loanInflows > 0 && (
                  <div className="flex items-center justify-between py-2 border-b pl-6">
                    <div className="flex items-center gap-2">
                      <IconArrowUp className="size-4 text-green-600" />
                      <span className="font-medium text-green-900 dark:text-green-100">
                        Préstamos recibidos
                        <span className="ml-2 text-xs font-normal text-muted-foreground">Ya están en las entradas</span>
                      </span>
                    </div>
                    <span className="text-lg font-bold text-green-600" data-testid="cash-flow-loan-inflows">
                      {formatCurrency(reportData.summary.loanInflows)}
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between py-2 border-b">
                  <div className="flex items-center gap-2">
                    <IconArrowDown className="size-4 text-red-600" />
                    <span className="font-medium text-red-900 dark:text-red-100">Gastos</span>
                  </div>
                  <span className="text-lg font-bold text-red-600" data-testid="cash-flow-expenses">
                    {formatCurrency(reportData.summary.expenseOutflows)}
                  </span>
                </div>

                <div className="flex items-center justify-between py-2 border-b">
                  <div className="flex items-center gap-2">
                    <IconArrowDown className="size-4 text-red-600" />
                    <span className="font-medium text-red-900 dark:text-red-100">Pagos a proveedores</span>
                  </div>
                  <span className="text-lg font-bold text-red-600" data-testid="cash-flow-supplier-payments">
                    {formatCurrency(reportData.summary.supplierPaymentOutflows)}
                  </span>
                </div>

                {reportData.summary.loanPaymentOutflows > 0 && (
                  <div className="flex items-center justify-between py-2 border-b">
                    <div className="flex items-center gap-2">
                      <IconArrowDown className="size-4 text-red-600" />
                      <span className="font-medium text-red-900 dark:text-red-100">Pagos de préstamos</span>
                    </div>
                    <span className="text-lg font-bold text-red-600" data-testid="cash-flow-loan-payments">
                      {formatCurrency(reportData.summary.loanPaymentOutflows)}
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between py-2 border-b">
                  <div className="flex items-center gap-2">
                    <IconArrowDown className="size-4 text-red-600" />
                    <span className="font-medium text-red-900 dark:text-red-100">Salidas</span>
                  </div>
                  <span className="text-lg font-bold text-red-600" data-testid="cash-flow-outflows">
                    {formatCurrency(reportData.summary.cashOutflows)}
                  </span>
                </div>

                <div className="flex items-center justify-between py-3 bg-blue-50 dark:bg-blue-950 px-3 rounded-md">
                  <span className="font-semibold text-blue-900 dark:text-blue-100">
                    Neto
                  </span>
                  <span
                    className={`text-2xl font-bold ${reportData.summary.netCashFlow >= 0 ? 'text-green-600' : 'text-red-600'}`}
                    data-testid="cash-flow-net"
                  >
                    {formatCurrency(reportData.summary.netCashFlow)}
                  </span>
                </div>

                <p className="pt-1 text-xs text-muted-foreground">
                  {NOT_COUNTED}
                  {storeId && ` ${STORE_NOTE}.`}
                </p>
              </div>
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
