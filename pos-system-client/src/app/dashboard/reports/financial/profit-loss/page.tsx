'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import {
  IconCash,
  IconTrendingUp,
  IconChartLine,
  IconReportMoney,
  IconArrowDown,
  IconArrowUp,
  IconReceipt,
} from '@tabler/icons-react';
import { subDays } from 'date-fns';
import {
  CartesianGrid,
  ResponsiveContainer,
  XAxis,
  YAxis,
  Bar,
  BarChart,
} from 'recharts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { KpiCard } from '@/components/dashboard/kpi-card';
import { ReportHeader } from '@/app/dashboard/reports/components/report-header';
import { ReportFilters } from '@/app/dashboard/reports/components/report-filters';
import { useProfitLossReport } from '@/hooks/useFinancialReports';
import { useExport } from '@/hooks/useExport';
import { NameTooltip, useNameAxis } from '@/app/dashboard/reports/components/name-axis';
import { rangeDays } from '@/app/dashboard/reports/components/report-range';
import { formatProfitLossMoney } from './profit-loss-money';
import { ProfitLossTrendChart } from './profit-loss-trend';
import { LostBalancesKpi, LostBalancesLine } from './lost-balances';

const STORE_NOTE = 'No incluye los gastos generales del negocio ni los préstamos';

export default function ProfitLossReportPage(): React.ReactElement {
  const [dateRange, setDateRange] = useState({
    startDate: subDays(new Date(), 30),
    endDate: new Date(),
  });

  const [storeId, setStoreId] = useState<string | undefined>(undefined);

  const { data: reportData, isLoading, isPlaceholderData, error } = useProfitLossReport({
    storeId,
    startDate: dateRange.startDate.toISOString(),
    endDate: dateRange.endDate.toISOString(),
  });

  const { exportToExcel, isExporting } = useExport();

  const formatCurrency = formatProfitLossMoney;
  const expensesByCategory = reportData?.summary.expensesByCategory ?? [];
  const nameAxis = useNameAxis(expensesByCategory.length);
  const range = rangeDays(dateRange);
  const expensesHref = `/dashboard/expenses?from=${range.from}&to=${range.to}${storeId ? `&store=${storeId}` : ''}`;

  const chartData = useMemo(() => {
    if (!reportData?.data) return [];
    return reportData.data.map((item) => ({
      period: item.period,
      revenue: item.revenue,
      cogs: item.cogs,
      grossProfit: item.grossProfit,
      operatingExpenses: item.operatingExpenses,
      netProfit: item.netProfit,
    }));
  }, [reportData]);


  const handleExportExcel = (): void => {
    exportToExcel({ report: 'financial.profit_loss', storeId, startDate: dateRange.startDate, endDate: dateRange.endDate });
  };

  return (
    <div className="space-y-6 p-6">
      <ReportHeader
        title="Estado de Resultados (P&L)"
        description="Análisis de ingresos, costos, gastos de operación y ganancia neta"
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
          <div className="grid gap-4 @xl:grid-cols-2 @min-[60rem]:grid-cols-4">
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
          <div className="grid gap-4 @xl:grid-cols-2 @min-[60rem]:grid-cols-4">
            <KpiCard
              title="Ingresos Totales"
              value={formatCurrency(reportData.summary.totalRevenue)}
              icon={<IconCash className="size-5" />}
              description="Ventas del período"
            />
            <KpiCard
              title="Ganancia Bruta"
              value={formatCurrency(reportData.summary.grossProfit)}
              icon={<IconTrendingUp className="size-5" />}
              description={`Margen bruto ${reportData.summary.grossMargin.toLocaleString('es-CO', { maximumFractionDigits: 1 })} %`}
            />
            <LostBalancesKpi summary={reportData.summary} />
            <KpiCard
              title="Ganancia Neta"
              value={formatCurrency(reportData.summary.netProfit)}
              icon={<IconReportMoney className="size-5" />}
              description="Ya descuenta gastos y saldos perdidos"
            />
          </div>
        ) : null}

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <IconChartLine className="size-5 text-primary" />
              <CardTitle>Tendencia de P&L</CardTitle>
            </div>
            <CardDescription>
              Evolución de ingresos, costos, gastos de operación y ganancias en el período
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-[400px] w-full" />
            ) : chartData.length > 0 ? (
              <ProfitLossTrendChart data={chartData} />
            ) : (
              <div className="flex h-[400px] items-center justify-center">
                <div className="text-center">
                  <IconReportMoney className="mx-auto size-12 text-muted-foreground mb-4" />
                  <p className="text-sm text-muted-foreground">
                    No hay datos financieros para el período seleccionado
                  </p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {reportData?.summary && (
          <div className="grid gap-4 @xl:grid-cols-2 @min-[50rem]:grid-cols-3">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Costo de Ventas (COGS)</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold text-red-600">
                  {formatCurrency(reportData.summary.costOfGoodsSold)}
                </div>
                <div className="flex items-center gap-1 mt-2 text-sm text-muted-foreground">
                  <IconArrowDown className="size-4" />
                  <span>Egresos del período</span>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Margen Neto</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold">
                  {reportData.summary.netMargin.toFixed(2)}%
                </div>
                <p className="text-sm text-muted-foreground mt-2">
                  Ganancia neta / Ingresos
                </p>
              </CardContent>
            </Card>

            <Card className="min-w-0">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Gastos de operación</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold text-red-600">
                  {formatCurrency(reportData.summary.operatingExpenses)}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <Link href={expensesHref} className="font-medium text-primary underline-offset-4 hover:underline">
                    Ver gastos
                  </Link>
                  {storeId && <span className="text-muted-foreground">{STORE_NOTE}</span>}
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {reportData?.summary && (
          <Card>
            <CardHeader>
              <CardTitle>Desglose del Estado de Resultados</CardTitle>
              <CardDescription>
                Flujo de cálculo desde ingresos hasta ganancia neta
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                <div className="flex items-center justify-between py-2 border-b">
                  <div className="flex items-center gap-2">
                    <IconArrowUp className="size-4 text-green-600" />
                    <span className="font-medium">Ingresos Totales</span>
                  </div>
                  <span className="text-lg font-bold">
                    {formatCurrency(reportData.summary.totalRevenue)}
                  </span>
                </div>

                <div className="flex items-center justify-between py-2 border-b">
                  <div className="flex items-center gap-2 pl-4">
                    <IconArrowDown className="size-4 text-red-600" />
                    <span className="text-muted-foreground">(-) Costo de Ventas</span>
                  </div>
                  <span className="text-red-600 font-medium" data-testid="profit-loss-cogs">
                    {formatCurrency(reportData.summary.costOfGoodsSold)}
                  </span>
                </div>

                <div className="flex items-center justify-between py-2 border-b bg-green-50 dark:bg-green-950 px-3 rounded-md">
                  <span className="font-semibold text-green-900 dark:text-green-100">
                    Ganancia Bruta
                  </span>
                  <span className="text-lg font-bold text-green-600" data-testid="profit-loss-gross-profit">
                    {formatCurrency(reportData.summary.grossProfit)}
                  </span>
                </div>

                <div className="border-b py-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2 pl-4">
                      <IconArrowDown className="size-4 shrink-0 text-red-600" />
                      <span className="text-muted-foreground">(-) Gastos de operación</span>
                    </div>
                    <span className="shrink-0 text-red-600 font-medium" data-testid="profit-loss-expenses">
                      {formatCurrency(reportData.summary.operatingExpenses)}
                    </span>
                  </div>
                  {expensesByCategory.length > 0 && (
                    <ul className="mt-2 space-y-1 pl-10 text-sm" aria-label="Gastos de operación por categoría">
                      {expensesByCategory.map((category) => (
                        <li key={category.categoryId} className="flex items-start justify-between gap-3">
                          <span className="min-w-0 text-muted-foreground [overflow-wrap:anywhere]">
                            {category.categoryName}
                          </span>
                          <span className="shrink-0">{formatCurrency(category.amount)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {storeId && <p className="mt-2 pl-10 text-xs text-muted-foreground">{STORE_NOTE}</p>}
                </div>

                {reportData.summary.loanInterest > 0 && (
                  <div className="border-b py-2">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2 pl-4">
                        <IconArrowDown className="size-4 shrink-0 text-red-600" />
                        <span className="text-muted-foreground">(-) Intereses y otros cobros</span>
                      </div>
                      <span className="shrink-0 text-red-600 font-medium" data-testid="profit-loss-loan-interest">
                        {formatCurrency(reportData.summary.loanInterest)}
                      </span>
                    </div>
                    <p className="mt-2 pl-10 text-xs text-muted-foreground">
                      Solo restan los intereses y otros cobros de tus préstamos. Recibir un préstamo no sube la ganancia y devolver el capital no la baja.
                    </p>
                  </div>
                )}

                <LostBalancesLine summary={reportData.summary} storeId={storeId} />

                <div className="flex items-center justify-between py-3 bg-blue-50 dark:bg-blue-950 px-3 rounded-md">
                  <span className="font-semibold text-blue-900 dark:text-blue-100">
                    Ganancia Neta
                  </span>
                  <span className="text-2xl font-bold text-blue-600" data-testid="profit-loss-net-profit">
                    {formatCurrency(reportData.summary.netProfit)}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {reportData?.summary && (
          <Card className="min-w-0">
            <CardHeader>
              <div className="flex items-center gap-2">
                <IconReceipt className="size-5 text-primary" />
                <CardTitle>Gastos de operación por categoría</CardTitle>
              </div>
              <CardDescription>
                {storeId ? `En qué se fue la plata de esta tienda. ${STORE_NOTE}` : 'En qué se fue la plata del negocio'}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {expensesByCategory.length > 0 ? (
                <ResponsiveContainer width="100%" height={nameAxis.chartHeight}>
                  <BarChart data={expensesByCategory} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                    <XAxis
                      type="number"
                      tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
                      tickFormatter={(value: number) =>
                        new Intl.NumberFormat('es-CO', { notation: 'compact', compactDisplay: 'short' }).format(value)
                      }
                    />
                    <YAxis dataKey="categoryName" {...nameAxis.axisProps} />
                    <NameTooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const category = payload[0].payload as (typeof expensesByCategory)[number];
                        return (
                          <div className="max-w-60 rounded-lg border bg-background p-3 shadow-lg [overflow-wrap:anywhere]">
                            <p className="mb-2 text-sm font-semibold">{category.categoryName}</p>
                            <p className="text-xs font-medium text-red-600">{formatCurrency(category.amount)}</p>
                          </div>
                        );
                      }}
                    />
                    <Bar dataKey="amount" fill="hsl(0 84% 60%)" radius={[0, 4, 4, 0]} name="Gastos" />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-32 items-center justify-center">
                  <p className="text-center text-sm text-muted-foreground">
                    No registraste gastos en este período.{' '}
                    <Link href={expensesHref} className="font-medium text-primary underline-offset-4 hover:underline">
                      Ver gastos
                    </Link>
                  </p>
                </div>
              )}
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
