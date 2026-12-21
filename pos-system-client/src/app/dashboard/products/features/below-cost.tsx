'use client';

import React from 'react';
import { IconTrendingDown } from '@tabler/icons-react';
import { NumericFormat } from 'react-number-format';
import { lossPerUnit, type PricedProduct } from '@pos/core/below-cost';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';

export const Money = ({ value }: { value: PricedProduct['salePrice'] }) => (
  <NumericFormat
    value={Number(value)}
    prefix="$"
    thousandSeparator="."
    decimalSeparator=","
    displayType="text"
  />
);

const MARK_CLASS =
  'gap-1 border-transparent bg-destructive/10 font-semibold text-destructive';

export const BelowCostBadge = ({ product }: { product: PricedProduct }) =>
  lossPerUnit(product) === null ? null : (
    <Badge variant="outline" className={MARK_CLASS}>
      <IconTrendingDown />
      Bajo el costo
    </Badge>
  );

export const BelowCostLossBadge = ({ product }: { product: PricedProduct }) => {
  const loss = lossPerUnit(product);
  return loss === null ? null : (
    <Badge variant="outline" className={MARK_CLASS}>
      <IconTrendingDown />
      <span>
        Bajo el costo · Pierde <Money value={loss} /> por unidad
      </span>
    </Badge>
  );
};

export const BelowCostAlert = ({ product }: { product: PricedProduct }) => {
  const loss = lossPerUnit(product);
  return loss === null ? null : (
    <Alert variant="destructive" className="border-destructive">
      <IconTrendingDown />
      <AlertTitle className="line-clamp-none font-semibold">
        Precio bajo el costo: cada venta da pérdida de <Money value={loss} />.
      </AlertTitle>
      <AlertDescription className="text-foreground!">
        <p>
          El precio de venta (<Money value={product.salePrice} />) es menor que
          el costo promedio (
          <Money value={product.costPrice} />
          ). El aviso se quita solo al subir el precio o bajar el costo.
        </p>
      </AlertDescription>
    </Alert>
  );
};

export const BelowCostFormWarning = ({ product }: { product: PricedProduct }) => {
  const loss = lossPerUnit(product);
  return loss === null ? null : (
    <Alert variant="destructive" className="border-destructive">
      <IconTrendingDown />
      <AlertDescription>
        <p>
          <strong>Precio bajo el costo.</strong> El precio de venta es menor que
          el costo. Esto resultará en pérdidas: <Money value={loss} /> por
          unidad. Puedes guardar igual si lo haces a propósito (liquidar,
          promoción).
        </p>
      </AlertDescription>
    </Alert>
  );
};
