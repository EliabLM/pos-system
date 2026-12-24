'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { IconCheck, IconPencil, IconTrendingDown } from '@tabler/icons-react';
import { lossPerUnit, type PricedProduct } from '@pos/core/below-cost';
import type { ReceivedBelowCostProduct } from '@pos/core/purchases';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Sheet } from '@/components/ui/sheet';
import NewProduct from '@/app/dashboard/products/features/new-product';
import { useProductById } from '@/hooks/useProducts';
import type { ProductWithIncludesNumberPrice } from '@/interfaces';

const money = (value: number) =>
  new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(value);

export const afterPriceChange = (
  products: ReceivedBelowCostProduct[],
  id: string,
  saved: PricedProduct,
): ReceivedBelowCostProduct[] =>
  products.flatMap((product) => {
    if (product.id !== id) return [product];
    const loss = lossPerUnit(saved);
    return loss === null
      ? []
      : [{ ...product, costPrice: Number(saved.costPrice), salePrice: Number(saved.salePrice), lossPerUnit: loss }];
  });

const Figure = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div>
    <dt className="text-xs text-muted-foreground sm:sr-only">{label}</dt>
    <dd>{children}</dd>
  </div>
);

export const ReceivedBelowCostList = ({
  products,
  onEdit,
}: {
  products: ReceivedBelowCostProduct[];
  onEdit: (id: string) => void;
}) => {
  if (products.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Ya ningún producto de esta compra tiene el precio bajo el costo.
      </p>
    );
  }

  return (
    <section className="space-y-3 rounded-lg border border-destructive/50 bg-destructive/5 p-4">
      <div className="flex gap-2">
        <IconTrendingDown className="mt-0.5 size-4 shrink-0 text-destructive" />
        <div>
          <h3 className="text-sm font-semibold">
            {products.length === 1
              ? '1 producto de esta compra quedó con el precio bajo el costo'
              : `${products.length} productos de esta compra quedaron con el precio bajo el costo`}
          </h3>
          <p className="text-sm text-muted-foreground">
            Con el costo de esta compra, cada venta suya da pérdida. Sube el precio antes de vender.
          </p>
        </div>
      </div>

      <div className="rounded-md bg-background text-sm">
        <div
          aria-hidden
          className="hidden grid-cols-[minmax(0,2fr)_1fr_1fr_1fr_8rem] gap-3 border-b px-3 py-2 text-muted-foreground sm:grid"
        >
          <span>Producto</span>
          <span>Costo promedio</span>
          <span>Precio de venta</span>
          <span>Pérdida por unidad</span>
          <span />
        </div>
        <ul className="divide-y">
          {products.map((product) => (
            <li
              key={product.id}
              className="space-y-2 p-3 sm:grid sm:grid-cols-[minmax(0,2fr)_1fr_1fr_1fr_8rem] sm:items-center sm:gap-3 sm:space-y-0"
            >
              <div className="min-w-0">
                <p className="font-medium break-words">{product.name}</p>
                {product.alreadyBelowCost && (
                  <p className="text-xs text-muted-foreground">Ya estaba bajo el costo</p>
                )}
              </div>
              <dl className="grid grid-cols-3 gap-2 sm:contents">
                <Figure label="Costo promedio">
                  {product.previousCost !== product.costPrice && (
                    <span className="block text-muted-foreground line-through">{money(product.previousCost)}</span>
                  )}
                  <span className="block">{money(product.costPrice)}</span>
                </Figure>
                <Figure label="Precio de venta">{money(product.salePrice)}</Figure>
                <Figure label="Pérdida por unidad">
                  <span className="font-semibold text-destructive">-{money(product.lossPerUnit)}</span>
                </Figure>
              </dl>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full"
                aria-label={`Editar precio de ${product.name}`}
                onClick={() => onEdit(product.id)}
              >
                <IconPencil />
                Editar precio
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
};

export interface ReceivedNotice {
  belowCost: ReceivedBelowCostProduct[];
  message: string;
  purchaseId: string;
}

export const ReceivedPurchaseDialog = ({
  belowCost,
  message = '',
  purchaseId,
  onClose,
}: {
  belowCost: ReceivedBelowCostProduct[];
  message?: string;
  purchaseId?: string;
  onClose: () => void;
}) => {
  const [products, setProducts] = useState(belowCost);
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = useProductById(editingId ?? '', editingId !== null);

  const closeEditor = () => setEditingId(null);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center justify-center gap-2 sm:justify-start">
            <IconCheck className="size-5 text-green-600" />
            Compra recibida
          </DialogTitle>
          <DialogDescription>
            El inventario ha sido actualizado. {message}
          </DialogDescription>
        </DialogHeader>

        <ReceivedBelowCostList products={products} onEdit={setEditingId} />

        <DialogFooter>
          {purchaseId && (
            <Button type="button" variant="outline" asChild>
              <Link href={`/dashboard/purchases/${purchaseId}`}>Ver la compra</Link>
            </Button>
          )}
          <Button type="button" onClick={onClose}>
            Listo
          </Button>
        </DialogFooter>

        <Sheet open={editingId !== null && editing.data != null} onOpenChange={(open) => !open && closeEditor()}>
          {editing.data && editingId !== null && (
            <NewProduct
              key={editingId}
              itemSelected={editing.data as unknown as ProductWithIncludesNumberPrice}
              setItemSelected={() => undefined}
              setSheetOpen={closeEditor}
              onSaved={(saved) => setProducts((current) => afterPriceChange(current, editingId, saved))}
            />
          )}
        </Sheet>
      </DialogContent>
    </Dialog>
  );
};
