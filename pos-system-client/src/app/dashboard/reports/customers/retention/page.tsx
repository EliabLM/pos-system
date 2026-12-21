'use client';

import React, { useState, useMemo } from 'react';
import {
  IconUsers,
  IconTrendingUp,
  IconTrendingDown,
  IconUserCheck,
  IconUserX,
  IconChartLine,
  IconTable,
  IconChartPie,
} from '@tabler/icons-react';
import { subMonths, format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import {
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  CartesianGrid,
  XAxis,
  YAxis,
  Cell,
  Pie,
  PieChart,
  Legend,
} from 'recharts';
import { PieLegend } from '@/components/charts/pie-legend';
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
import { ReportFilters } from '@/app/dashboard/reports/components/report-filters';
import {
  useCustomerRetention,
  useCohortAnalysis,
  useCustomerActivitySegments,
} from '@/hooks/useCustomerReports';
import { useExport } from '@/hooks/useExport';
import { chartCohort, cohortColumns } from '@/lib/cohorts';
import { toBusinessDayKey } from '@/lib/time';
import { REPORT_COLUMNS, type ReportRow } from '@pos/core/report-columns';
import type { DateRangeFilter } from '@/interfaces/reports';

const SEGMENT_COLORS = [
  'hsl(142, 76%, 36%)',
  'hsl(220, 90%, 56%)',
  'hsl(24, 95%, 53%)',
  'hsl(346, 87%, 43%)',
  'hsl(220, 14%, 71%)',
];

export default function CustomerRetentionReportPage(): React.ReactElement {
  const [dateRange, setDateRange] = useState<DateRangeFilter>({
    startDate: subMonths(new Date(), 12),
    endDate: new Date(),
  });

  const [storeId, setStoreId] = useState<string | undefined>(undefined);

  const { data: retention, isLoading: isLoadingRetention, error: retentionError } = useCustomerRetention({
    storeId,
    dateRange,
  });

  const { data: cohorts, isLoading: isLoadingCohorts, isFetching: isFetchingCohorts } = useCohortAnalysis({
    storeId,
    dateRange,
  });

  const { data: activitySegments, isLoading: isLoadingSegments, isFetching: isFetchingSegments, isPlaceholderData } = useCustomerActivitySegments({
    storeId,
    dateRange,
  });

  const thisMonth = toBusinessDayKey(new Date()).slice(0, 7);
  const charted = chartCohort(cohorts ?? [], thisMonth);
  const cohortLabel = (cohortMonth: string): string =>
    format(parseISO(`${cohortMonth}-01`), 'MMM yyyy', { locale: es });

  const { exportToExcel, isExporting } = useExport<ReportRow<'customersRetention'>>();

  const activityPieData = useMemo(() => {
    if (!activitySegments) return [];
    return activitySegments.map((segment) => ({
      name: segment.segment,
      value: segment.customerCount,
      percentage: segment.percentage,
    }));
  }, [activitySegments]);

  const excelData = useMemo(() => {
    if (!activitySegments) return [];
    return activitySegments.map((segment): ReportRow<'customersRetention'> => ({
      segmento: segment.segment,
      clientes: segment.customerCount,
      porcentaje: `${segment.percentage.toFixed(2)}%`,
      promedio_gastado: segment.averageSpent,
      dias_ultima_compra: segment.daysSinceLastPurchase ?? 'N/A',
    }));
  }, [activitySegments]);

  const handleExportExcel = (): void => {
    exportToExcel(excelData, {
      filename: `retencion-clientes-${format(new Date(), 'yyyy-MM-dd')}`,
      sheetName: 'Retención de Clientes',
      columns: REPORT_COLUMNS.customersRetention,
    }, { report: 'customers.retention', storeId, startDate: dateRange.startDate, endDate: dateRange.endDate });
  };

  const isLoading = isLoadingRetention || isLoadingCohorts || isLoadingSegments;

  return (
    <div className="space-y-6 p-6">
      <ReportHeader
        title="Retención de Clientes"
        description="Análisis de retención, tasa de abandono y comportamiento de clientes en el tiempo"
        onExportExcel={handleExportExcel}
        isExporting={isExporting}
        exportDisabled={!activitySegments || isPlaceholderData}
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
        ) : retention ? (
          <div className="grid gap-4 @xl:grid-cols-2 @min-[60rem]:grid-cols-4">
            <KpiCard
              title="Tasa de Retención"
              value={`${retention.retentionRate}%`}
              icon={<IconTrendingUp className="size-5" />}
              className="border-green-200 bg-green-50 dark:border-green-900 dark:bg-green-950"
            />
            <KpiCard
              title="Tasa de Abandono"
              value={`${retention.churnRate}%`}
              icon={<IconTrendingDown className="size-5" />}
              className="border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950"
            />
            <KpiCard
              title="Clientes Activos"
              value={retention.activeCustomers}
              icon={<IconUserCheck className="size-5" />}
              suffix=" clientes"
            />
            <KpiCard
              title="Clientes Inactivos"
              value={retention.inactiveCustomers}
              icon={<IconUserX className="size-5" />}
              suffix=" clientes"
            />
          </div>
        ) : null}

        {retention && (
          <div className="grid gap-4 @min-[50rem]:grid-cols-3">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Clientes Nuevos</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold">{retention.newCustomers}</div>
                <p className="text-sm text-muted-foreground mt-1">
                  En el período seleccionado
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Clientes Recurrentes</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold">{retention.returningCustomers}</div>
                <p className="text-sm text-muted-foreground mt-1">
                  Con múltiples compras
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Frecuencia Promedio</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold">
                  {retention.averageDaysBetweenPurchases.toFixed(0)}
                </div>
                <p className="text-sm text-muted-foreground mt-1">
                  Días entre compras
                </p>
              </CardContent>
            </Card>
          </div>
        )}

        <div className="grid gap-6 @3xl:grid-cols-2">
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <IconChartPie className="size-5 text-primary" />
                <CardTitle>Segmentos por Actividad</CardTitle>
              </div>
              <CardDescription>Distribución de clientes según recencia de compra</CardDescription>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <Skeleton className="h-[400px] w-full" />
              ) : activityPieData.length > 0 ? (
                <>
                  <ResponsiveContainer width="100%" height={280}>
                    <PieChart>
                      <Pie
                        data={activityPieData}
                        cx="50%"
                        cy="50%"
                        outerRadius={120}
                        fill="#8884d8"
                        dataKey="value"
                      >
                        {activityPieData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={SEGMENT_COLORS[index % SEGMENT_COLORS.length]} />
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
                                    <span className="font-medium">{payload[0].value}</span>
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
                    items={activityPieData.map((entry, index) => ({
                      name: entry.name,
                      detail: `${entry.percentage.toFixed(1)}%`,
                      color: SEGMENT_COLORS[index % SEGMENT_COLORS.length],
                    }))}
                  />
                </>
              ) : (
                <div className="flex h-[400px] items-center justify-center">
                  <div className="text-center">
                    <IconUsers className="mx-auto size-12 text-muted-foreground mb-4" />
                    <p className="text-sm text-muted-foreground">
                      No hay datos de segmentos disponibles
                    </p>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <IconChartLine className="size-5 text-primary" />
                <CardTitle>Retención por Cohorte</CardTitle>
              </div>
              <CardDescription>
                {charted
                  ? `Cohorte de ${cohortLabel(charted.cohortMonth)}: porcentaje de retención en el tiempo`
                  : 'Porcentaje de retención en el tiempo'}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <Skeleton className="h-[400px] w-full" />
              ) : charted ? (
                <ResponsiveContainer width="100%" height={400}>
                  <LineChart data={charted.months}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                    <XAxis
                      dataKey="monthLabel"
                      tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
                    />
                    <YAxis
                      tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
                      tickFormatter={(value: number) => `${value}%`}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (active && payload && payload.length) {
                          return (
                            <div className="rounded-lg border bg-background p-3 shadow-lg">
                              <p className="font-semibold text-sm mb-2">
                                {payload[0].payload.monthLabel}
                              </p>
                              <div className="space-y-1 text-xs">
                                <div className="flex items-center justify-between gap-4">
                                  <span className="text-muted-foreground">Retención:</span>
                                  <span className="font-medium">{payload[0].value}%</span>
                                </div>
                                <div className="flex items-center justify-between gap-4">
                                  <span className="text-muted-foreground">Clientes:</span>
                                  <span className="font-medium">
                                    {payload[0].payload.retainedCustomers}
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
                    <Line
                      type="monotone"
                      dataKey="retentionRate"
                      name="Tasa de Retención"
                      stroke="hsl(142, 76%, 36%)"
                      strokeWidth={2}
                      dot={{ fill: 'hsl(142, 76%, 36%)', r: 4 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-[400px] items-center justify-center">
                  <div className="text-center">
                    <IconChartLine className="mx-auto size-12 text-muted-foreground mb-4" />
                    <p className="text-sm text-muted-foreground">
                      No hay datos de cohortes disponibles
                    </p>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {(isLoadingSegments || (activitySegments && activitySegments.length > 0)) && (
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <IconTable className="size-5 text-primary" />
                <CardTitle>Detalle de Segmentos de Actividad</CardTitle>
              </div>
              <CardDescription>
                Clientes clasificados por recencia de última compra
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table loading={isLoadingSegments} refreshing={isFetchingSegments} className="[&_td]:whitespace-normal">
                <TableHeader>
                  <TableRow>
                    <TableHead>Segmento</TableHead>
                    <TableHead className="text-right">Clientes</TableHead>
                    <TableHead className="text-right">% Total</TableHead>
                    <TableHead className="text-right">Promedio Gastado</TableHead>
                    <TableHead className="text-right">Días Última Compra (promedio)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody columns={5}>
                  {activitySegments?.map((segment, index) => (
                    <TableRow key={segment.segment}>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <div
                            className="size-3 rounded-full"
                            style={{ backgroundColor: SEGMENT_COLORS[index % SEGMENT_COLORS.length] }}
                          />
                          <span className="font-medium">{segment.segment}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-right">{segment.customerCount}</TableCell>
                      <TableCell className="text-right font-medium">
                        {segment.percentage.toFixed(1)}%
                      </TableCell>
                      <TableCell className="text-right">
                        {new Intl.NumberFormat('es-CO', {
                          style: 'currency',
                          currency: 'COP',
                          minimumFractionDigits: 0,
                        }).format(segment.averageSpent)}
                      </TableCell>
                      <TableCell className="text-right">
                        {segment.daysSinceLastPurchase === null
                          ? 'N/A'
                          : `${segment.daysSinceLastPurchase} ${segment.daysSinceLastPurchase === 1 ? 'día' : 'días'}`}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}

        {(isLoadingCohorts || (cohorts && cohorts.length > 0)) && (
          <Card>
            <CardHeader>
              <CardTitle>Análisis de Cohortes</CardTitle>
              <CardDescription>
                Retención mensual de clientes agrupados por mes de primera compra (últimas 6 cohortes)
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table loading={isLoadingCohorts} refreshing={isFetchingCohorts} className="text-xs [&_td]:whitespace-normal">
                <TableHeader>
                  <TableRow>
                    <TableHead className="sticky left-0 bg-background">
                      Cohorte
                    </TableHead>
                    <TableHead className="text-right">Tamaño</TableHead>
                    {(cohorts?.[0]?.retentionByMonth ?? Array.from({ length: 6 }, (_, month) => ({ month }))).slice(0, 6).map((month) => (
                      <TableHead key={month.month} className="text-center min-w-[60px]">
                        Mes {month.month}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody columns={8}>
                  {cohorts?.slice(0, 6).map((cohort) => (
                    <TableRow key={cohort.cohortMonth}>
                      <TableCell className="font-medium sticky left-0 bg-background">
                        {cohortLabel(cohort.cohortMonth)}
                      </TableCell>
                      <TableCell className="text-right">{cohort.cohortSize}</TableCell>
                      {cohortColumns(cohort, thisMonth).map((month) => {
                        const rate = month.retentionRate;
                        if (rate === null) {
                          return (
                            <TableCell key={month.month} className="p-1 text-center text-muted-foreground">
                              —
                            </TableCell>
                          );
                        }
                        const bgColor =
                          rate >= 75
                            ? 'bg-green-100 dark:bg-green-950 text-green-900 dark:text-green-100'
                            : rate >= 50
                            ? 'bg-blue-100 dark:bg-blue-950 text-blue-900 dark:text-blue-100'
                            : rate >= 25
                            ? 'bg-orange-100 dark:bg-orange-950 text-orange-900 dark:text-orange-100'
                            : 'bg-red-100 dark:bg-red-950 text-red-900 dark:text-red-100';

                        return (
                          <TableCell key={month.month} className="p-1 text-center">
                            <div className={`rounded px-2 py-1 font-medium ${bgColor}`}>
                              {rate.toFixed(0)}%
                            </div>
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <div className="mt-4 flex items-center gap-4 text-xs text-muted-foreground">
                <div className="flex items-center gap-2">
                  <div className="size-3 rounded bg-green-500" />
                  <span>75%+</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="size-3 rounded bg-blue-500" />
                  <span>50-75%</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="size-3 rounded bg-orange-500" />
                  <span>25-50%</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="size-3 rounded bg-red-500" />
                  <span>&lt;25%</span>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {retentionError && (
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
