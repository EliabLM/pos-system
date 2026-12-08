import type { StockShortage } from '@/interfaces';

interface CartLine {
  productId: string;
  quantity: number;
}

/** Goes with the adjustment message: says that nothing was charged. */
export const STOCK_REJECTION_NOTICE = {
  description: 'La venta no se cobró. Revísala y confirma el cobro otra vez.',
  duration: 10_000,
} as const;

const shortageSentence = ({ productName, available }: StockShortage) => {
  if (available === 0) return `Ya no queda ${productName}; lo quitamos de la venta`;
  const left = available === 1 ? 'queda' : 'quedan';
  return `Solo ${left} ${available} de ${productName}; ajustamos la cantidad`;
};

/**
 * The cart of a sale, with no React or network (spec #227). After a charge
 * rejected for stock it lowers each short line to what is left, drops the ones
 * with nothing left and keeps everything else. It never charges: the person
 * confirms again.
 */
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
