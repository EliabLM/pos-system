import type { StockShortage } from '@/interfaces';

interface CartLine {
  productId: string;
  quantity: number;
}

export const STOCK_REJECTION_NOTICE = {
  description: 'La venta no se cobró. Revísala y confirma el cobro otra vez.',
  duration: 10_000,
} as const;

export const shortLines = (
  lines: readonly CartLine[],
  latestStock: ReadonlyMap<string, number>
) => {
  const leftById = new Map<string, number>();
  for (const { productId, quantity } of lines) {
    const left = latestStock.get(productId);
    if (left !== undefined && quantity > left) leftById.set(productId, left);
  }
  return leftById;
};

const shortageSentence = ({ productName, available }: StockShortage) => {
  if (available === 0) return `Ya no queda ${productName}; lo quitamos de la venta`;
  const left = available === 1 ? 'queda' : 'quedan';
  return `Solo ${left} ${available} de ${productName}; ajustamos la cantidad`;
};

export const adjustCartToStock = <Line extends CartLine, Cart extends object>(
  cart: Cart & { lines: Line[] },
  shortages: StockShortage[]
) => {
  const availableById = new Map(
    shortages.map(({ productId, available }) => [productId, available])
  );
  const lines = cart.lines
    .map((line) => ({
      ...line,
      quantity: Math.min(line.quantity, availableById.get(line.productId) ?? line.quantity),
    }))
    .filter((line) => line.quantity > 0);

  return { cart: { ...cart, lines }, message: shortages.map(shortageSentence).join('. ') };
};

export const missingLabel = (requested: number, available: number) => {
  const missing = requested - available;
  return `${missing === 1 ? 'Falta' : 'Faltan'} ${missing} (quedan ${available})`;
};

export const automaticEntryLabel = (missing: number) =>
  `Se creará una entrada automática de ${missing} ${missing === 1 ? 'unidad' : 'unidades'} para poder venderlo`;
