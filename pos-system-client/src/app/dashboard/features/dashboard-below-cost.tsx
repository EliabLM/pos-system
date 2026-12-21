'use client';

import Link from 'next/link';
import {
  IconAlertTriangle,
  IconChevronRight,
  IconTrendingDown,
} from '@tabler/icons-react';
import { useStore } from '@/store';
import { useBelowCost } from '@/hooks/useDashboard';
import type { BelowCostSummary } from '@/interfaces';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Money } from '../products/features/below-cost';

export const BelowCostCard = ({ total, products }: BelowCostSummary) =>
  total === 0 ? null : (
    <Card className="border-destructive/50 bg-destructive/5">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
          <IconTrendingDown
            className="h-4 w-4 sm:h-5 sm:w-5 text-destructive"
            aria-hidden="true"
          />
          Precio bajo el costo
        </CardTitle>
        <CardDescription className="text-xs sm:text-sm">
          {total === 1 ? '1 producto da' : `${total} productos dan`} pérdida en
          cada venta. Los que más pierden primero.
        </CardDescription>
        <CardAction>
          <Badge variant="outline">{total}</Badge>
        </CardAction>
      </CardHeader>

      <CardContent className="space-y-3">
        <ul className="divide-y border-t">
          {products.map((product) => (
            <li
              key={product.id}
              className="flex items-center justify-between gap-3 py-2"
            >
              <div className="min-w-0">
                <p className="truncate text-sm" title={product.name}>
                  {product.name}
                </p>
                <p className="text-xs sm:text-sm text-muted-foreground">
                  Costo <Money value={product.costPrice} /> · Precio{' '}
                  <Money value={product.salePrice} />
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-sm font-semibold text-destructive">
                  -<Money value={product.lossPerUnit} />
                </p>
                <p className="text-xs text-muted-foreground">por unidad</p>
              </div>
            </li>
          ))}
        </ul>

        <Button asChild variant="outline" className="w-full">
          <Link href="/dashboard/products?belowCost=true">
            Ver todos ({total})
            <IconChevronRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </Button>
      </CardContent>
    </Card>
  );

export function DashboardBelowCost() {
  const user = useStore((state) => state.user);
  const { data, error } = useBelowCost(
    user?.organizationId ?? '',
    user?.role === 'OWNER'
  );

  if (user?.role !== 'OWNER') return null;

  if (error) {
    return (
      <Alert variant="destructive">
        <IconAlertTriangle className="h-4 w-4" />
        <AlertDescription>
          Error al cargar los productos bajo el costo: {error.message}
        </AlertDescription>
      </Alert>
    );
  }

  return data ? <BelowCostCard {...data} /> : null;
}
