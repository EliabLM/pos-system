export interface PricedProduct {
  isActive: boolean;
  costPrice: number | string | { toString(): string };
  salePrice: number | string | { toString(): string };
}

const cents = (amount: PricedProduct['costPrice']) => Math.round(Number(amount) * 100);

export function lossPerUnit({ isActive, costPrice, salePrice }: PricedProduct): number | null {
  const cost = cents(costPrice);
  const loss = cost - cents(salePrice);
  return isActive && cost > 0 && loss > 0 ? loss / 100 : null;
}
