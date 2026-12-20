'use client';

import React, { useState, useMemo } from 'react';
import {
  IconUsers,
  IconCash,
  IconShoppingCart,
  IconPackage,
  IconChartBar,
  IconTrophy,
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
import { useSalesBySeller } from '@/hooks/useSalesReports';
import { useExport } from '@/hooks/useExport';
import { REPORT_COLUMNS, type ReportRow } from '@/lib/export/report-columns';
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

export default function SalesBySellerReportPage(): React.ReactElement {
  const [dateRange, setDateRange] = useState<DateRangeFilter>({
    startDate: subDays(new Date(), 30),
    endDate: new Date(),
  });

  const [storeId, setStoreId] = useState<string | undefined>(undefined);

  const { data: sellers, isLoading, isFetching, isPlaceholderData, error } = useSalesBySeller({
    storeId,
    dateRange,
  });

  const { exportToExcel, isExporting } = useExport<ReportRow<'salesBySeller'>>();

  const formatCurrency = (value: number): string => {
    return new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: 'COP',
      minimumFractionDigits: 0,
    }).format(value);
  };

  const chartData = useMemo(() => {
    if (!sellers) return [];
    return sellers.map((seller) => ({
      name: seller.sellerName,
      revenue: seller.totalRevenue,
      sales: seller.salesCount,
    }));
  }, [sellers]);

  const nameAxis = useNameAxis(chartData.length);

  const topSellers = useMemo(() => {
    if (!sellers || sellers.length === 0) return [];
    return sellers.slice(0, 3);
  }, [sellers]);

  const summary = useMemo(() => {
    if (!sellers) return { totalSellers: 0, totalRevenue: 0, totalSales: 0, totalItems: 0 };
    return {
      totalSellers: sellers.length,
      totalRevenue: sellers.reduce((sum, s) => sum + s.totalRevenue, 0),
      totalSales: sellers.reduce((sum, s) => sum + s.salesCount, 0),
      totalItems: sellers.reduce((sum, s) => sum + s.totalItems, 0),
    };
  }, [sellers]);

  const excelData = useMemo(() => {
    if (!sellers) return [];
    return sellers.map((seller): ReportRow<'salesBySeller'> => ({
      vendedor: seller.sellerName,
      ventas: seller.salesCount,
      ingresos: formatCurrency(seller.totalRevenue),
      ticketPromedio: formatCurrency(seller.averageTicket),
      articulos: seller.totalItems,
    }));
  }, [sellers]);

  const handleExportExcel = (): void => {
    exportToExcel(excelData, {
      filename: `ventas-por-vendedor-${format(new Date(), 'yyyy-MM-dd')}`,
      sheetName: 'Ventas por Vendedor',
      columns: REPORT_COLUMNS.salesBySeller,
    }, { report: 'sales.by_seller', storeId, startDate: dateRange.startDate, endDate: dateRange.endDate });
  };

  return (
    <div className="space-y-6 p-6">
      <ReportHeader
        title="Ventas por Vendedor"
        description="Desempeño de ventas y puesto de cada vendedor del equipo"
        onExportExcel={handleExportExcel}
        isExporting={isExporting}
        exportDisabled={!sellers || isPlaceholderData}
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
        ) : (
          <div className="grid gap-4 @xl:grid-cols-2 @min-[60rem]:grid-cols-4">
            <KpiCard
              title="Vendedores"
              value={summary.totalSellers}
              icon={<IconUsers className="size-5" />}
              suffix=" vendedores"
            />
            <KpiCard
              title="Ingresos Totales"
              value={formatCurrency(summary.totalRevenue)}
              icon={<IconCash className="size-5" />}
            />
            <KpiCard
              title="Total Ventas"
              value={summary.totalSales}
              icon={<IconShoppingCart className="size-5" />}
              suffix=" ventas"
            />
            <KpiCard
              title="Artículos vendidos"
              value={summary.totalItems}
              icon={<IconPackage className="size-5" />}
              suffix=" artículos"
            />
          </div>
        )}

        {topSellers.length > 0 && (
          <div>
            <div className="flex items-center gap-2 mb-4">
              <IconTrophy className="size-6 text-yellow-500" />
              <h3 className="text-lg font-semibold">Los 3 vendedores con más ingresos</h3>
            </div>
            <div className="grid *:min-w-0 gap-4 @min-[50rem]:grid-cols-3">
              {topSellers.map((seller, index) => {
                const medalColor =
                  index === 0 ? 'text-yellow-500' :
                  index === 1 ? 'text-gray-400' :
                  'text-orange-600';

                const borderColor =
                  index === 0 ? 'border-yellow-500/30' :
                  index === 1 ? 'border-gray-400/30' :
                  'border-orange-600/30';

                return (
                  <Card key={seller.sellerId} className={`${borderColor} border-2`}>
                    <CardHeader className="pb-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <IconTrophy className={`size-6 ${medalColor}`} />
                          <CardTitle className="text-sm font-medium text-muted-foreground">
                            Puesto #{index + 1}
                          </CardTitle>
                        </div>
                        <div className="rounded-full bg-primary/10 px-2 py-1 text-xs font-bold text-primary">
                          {seller.salesCount} ventas
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent>
                      <p className="font-semibold text-lg mb-3">{seller.sellerName}</p>
                      <div className="space-y-1 text-sm">
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Ingresos:</span>
                          <span className="font-medium">
                            {formatCurrency(seller.totalRevenue)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Ticket Promedio:</span>
                          <span className="font-medium">
                            {formatCurrency(seller.averageTicket)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Artículos vendidos:</span>
                          <span className="font-medium">{seller.totalItems}</span>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
        )}

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <IconChartBar className="size-5 text-primary" />
              <CardTitle>Puesto de los vendedores por ingresos</CardTitle>
            </div>
            <CardDescription>Comparación del desempeño del equipo</CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-[500px] w-full" />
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
                            <div className="space-y-1 text-xs">
                              <div className="flex items-center justify-between gap-4">
                                <span className="text-muted-foreground">Ingresos:</span>
                                <span className="font-medium">
                                  {formatCurrency(Number(payload[0].value))}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-4">
                                <span className="text-muted-foreground">Ventas:</span>
                                <span className="font-medium">
                                  {payload[0].payload.sales}
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Bar
                    dataKey="revenue"
                    radius={[0, 4, 4, 0]}
                  >
                    {chartData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-[400px] items-center justify-center">
                <div className="text-center">
                  <IconUsers className="mx-auto size-12 text-muted-foreground mb-4" />
                  <p className="text-sm text-muted-foreground">
                    No hay datos de vendedores para el período seleccionado
                  </p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {(isLoading || (sellers && sellers.length > 0)) && (
          <Card>
            <CardHeader>
              <CardTitle>Detalle de Vendedores</CardTitle>
              <CardDescription>
                Métricas completas de desempeño por vendedor
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table loading={isLoading} refreshing={isFetching} className="[&_td]:whitespace-normal">
                <TableHeader>
                  <TableRow>
                    <TableHead>Puesto</TableHead>
                    <TableHead>Vendedor</TableHead>
                    <TableHead className="text-right">Ventas</TableHead>
                    <TableHead className="text-right">Ingresos</TableHead>
                    <TableHead className="text-right">Ticket Promedio</TableHead>
                    <TableHead className="text-right">Artículos</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody columns={6}>
                  {sellers?.map((seller, index) => (
                    <TableRow key={seller.sellerId}>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          {index < 3 && (
                            <IconTrophy className={`size-4 ${
                              index === 0 ? 'text-yellow-500' :
                              index === 1 ? 'text-gray-400' :
                              'text-orange-600'
                            }`} />
                          )}
                          <span className="font-medium">#{index + 1}</span>
                        </div>
                      </TableCell>
                      <TableCell className="font-medium">{seller.sellerName}</TableCell>
                      <TableCell className="text-right">{seller.salesCount}</TableCell>
                      <TableCell className="text-right font-medium">
                        {formatCurrency(seller.totalRevenue)}
                      </TableCell>
                      <TableCell className="text-right">
                        {formatCurrency(seller.averageTicket)}
                      </TableCell>
                      <TableCell className="text-right">{seller.totalItems}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                {sellers && (
                  <TableFooter className="bg-transparent">
                    <TableRow className="border-t-2 font-bold">
                      <TableCell colSpan={2} className="p-2">Total</TableCell>
                      <TableCell className="text-right">{summary.totalSales}</TableCell>
                      <TableCell className="text-right">{formatCurrency(summary.totalRevenue)}</TableCell>
                      <TableCell className="text-right">
                        {formatCurrency(summary.totalRevenue / summary.totalSales)}
                      </TableCell>
                      <TableCell className="text-right">{summary.totalItems}</TableCell>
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
