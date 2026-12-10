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

/**
 * Lines that ask for more than the latest stock, with what is left of each. It
 * only reads: the person decides whether to lower the quantity or drop the line.
 * A product with no known stock is not marked; the charge still checks it.
 */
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

/**
 * The cart of a sale, with no React or network (spec #227). After an
 * administrator's quick sale is rejected for stock it lowers each short line to what is left, drops the ones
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

/** What is missing of a line asking for more than there is: «Faltan 2 (quedan 1)» (#326). */
export const missingLabel = (requested: number, available: number) => {
  const missing = requested - available;
  return `${missing === 1 ? 'Falta' : 'Faltan'} ${missing} (quedan ${available})`;
};

/** What approving a sale short of `missing` units of a product does (#328). */
export const automaticEntryLabel = (missing: number) =>
  `Se creará una entrada automática de ${missing} ${missing === 1 ? 'unidad' : 'unidades'} para poder venderlo`;
