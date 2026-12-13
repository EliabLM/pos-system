'use client';

import { useState } from 'react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import { PeriodSelector, PeriodValue } from '@/components/dashboard';
import { useSalesByPeriod } from '@/hooks/useDashboard';
import { useStore } from '@/store';
import { SalesByPeriod } from '@/interfaces';
import { IconAlertCircle } from '@tabler/icons-react';
import { SalesChartTooltip, formatCurrency } from './sales-chart-tooltip';
import { formatSalesAxisDate } from './sales-chart-dates';

function getPeriodDescription(period: PeriodValue): string {
  const descriptions: Record<PeriodValue, string> = {
    day: 'Ventas de hoy por hora',
    week: 'Ventas de la semana por día',
    month: 'Ventas del mes por día',
    year: 'Ventas del año por mes',
  };
  return descriptions[period];
}

interface ChartDataPoint {
  label: string;
  sales: number;
  previousSales?: number;
}

function transformData(
  data: SalesByPeriod[] | null | undefined
): ChartDataPoint[] {
  if (!data || data.length === 0) return [];

  return data.map((item) => ({
    label: item.date,
    sales: item.sales,
    previousSales: undefined,
  }));
}

interface DashboardSalesChartProps {
  selectedStoreId?: string;
}

export function DashboardSalesChart({ selectedStoreId }: DashboardSalesChartProps) {
  const [period, setPeriod] = useState<PeriodValue>('day');

  const user = useStore((state) => state.user);
  const organizationId = user?.organizationId ?? '';

  const storeId = user?.role === 'ADMIN' ? user?.storeId : selectedStoreId;

  const { data, isLoading, error } = useSalesByPeriod(
    organizationId,
    period,
    storeId
  );

  const chartData = transformData(data);

  if (isLoading) {
    return (
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-6">
          <div className="space-y-1.5">
            <Skeleton className="h-6 w-24" />
            <Skeleton className="h-4 w-48" />
          </div>
          <Skeleton className="h-10 w-64" />
        </CardHeader>
        <CardContent>
          <Skeleton className="h-[350px] w-full" />
        </CardContent>
      </Card>
    );
  }

  if (error) {
    return (
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-6">
          <div>
            <CardTitle>Ventas</CardTitle>
            <CardDescription>{getPeriodDescription(period)}</CardDescription>
          </div>
          <PeriodSelector value={period} onChange={setPeriod} />
        </CardHeader>
        <CardContent>
          <Alert variant="destructive">
            <IconAlertCircle className="h-4 w-4" />
            <AlertDescription>
              Error al cargar los datos de ventas: {error.message}
            </AlertDescription>
          </Alert>
        </CardContent>
      </Card>
    );
  }

  if (!chartData || chartData.length === 0) {
    return (
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-6">
          <div>
            <CardTitle>Ventas</CardTitle>
            <CardDescription>{getPeriodDescription(period)}</CardDescription>
          </div>
          <PeriodSelector value={period} onChange={setPeriod} />
        </CardHeader>
        <CardContent>
          <div className="flex h-[350px] items-center justify-center">
            <div className="text-center space-y-2">
              <p className="text-muted-foreground text-sm">
                No hay datos de ventas disponibles
              </p>
              <p className="text-muted-foreground text-xs">
                Intenta seleccionar un periodo diferente
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-6">
        <div>
          <CardTitle>Ventas</CardTitle>
          <CardDescription>{getPeriodDescription(period)}</CardDescription>
        </div>
        <PeriodSelector value={period} onChange={setPeriod} />
      </CardHeader>
      <CardContent>
        <div
          className="w-full"
          role="img"
          aria-label="Gráfico de ventas por periodo"
        >
          <ResponsiveContainer width="100%" height={350}>
            <AreaChart
              data={chartData}
              margin={{
                top: 10,
                right: 10,
                left: 0,
                bottom: 0,
              }}
            >
              <defs>
                <linearGradient id="colorSales" x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="5%"
                    stopColor="var(--primary)"
                    stopOpacity={0.8}
                  />
                  <stop
                    offset="95%"
                    stopColor="var(--primary)"
                    stopOpacity={0}
                  />
                </linearGradient>
                <linearGradient
                  id="colorPreviousSales"
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop
                    offset="5%"
                    stopColor="var(--muted-foreground)"
                    stopOpacity={0.4}
                  />
                  <stop
                    offset="95%"
                    stopColor="var(--muted-foreground)"
                    stopOpacity={0}
                  />
                </linearGradient>
              </defs>

              <CartesianGrid
                strokeDasharray="3 3"
                className="stroke-muted"
                vertical={false}
              />

              <XAxis
                dataKey="label"
                tickFormatter={(key: string) => formatSalesAxisDate(key, period)}
                tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
                tickLine={false}
                axisLine={false}
                dy={10}
              />

              <YAxis
                tickFormatter={(value) => formatCurrency(value)}
                tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
                tickLine={false}
                axisLine={false}
                dx={-10}
                width={80}
              />

              <Tooltip
                content={(props) => <SalesChartTooltip {...props} period={period} />}
                cursor={{ strokeDasharray: '3 3' }}
              />

              {chartData.some((d) => d.previousSales !== undefined) && (
                <Area
                  type="monotone"
                  dataKey="previousSales"
                  stroke="var(--muted-foreground)"
                  strokeWidth={1.5}
                  strokeDasharray="5 5"
                  fillOpacity={1}
                  fill="url(#colorPreviousSales)"
                  name="Periodo anterior"
                  isAnimationActive={true}
                  animationDuration={800}
                />
              )}

              <Area
                type="monotone"
                dataKey="sales"
                stroke="var(--primary)"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#colorSales)"
                name="Ventas"
                isAnimationActive={true}
                animationDuration={1000}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}
