export interface ReceivedLine {
  productId: string;
  quantity: number;
  unitCostCents: number;
}

export interface CostOnHand {
  stock: number;
  costCents: number;
}

export interface CostChange {
  productId: string;
  previousCents: number;
  newCents: number;
}

const halfUp = (numerator: bigint, denominator: bigint) => (numerator * 2n + denominator) / (denominator * 2n);

export function averageCostChanges(onHand: ReadonlyMap<string, CostOnHand>, lines: readonly ReceivedLine[]): CostChange[] {
  const running = new Map<string, CostOnHand>();
  const previous = new Map<string, number>();
  for (const line of lines) {
    const start = onHand.get(line.productId) ?? { stock: 0, costCents: line.unitCostCents };
    if (!previous.has(line.productId)) previous.set(line.productId, start.costCents);
    const { stock, costCents } = running.get(line.productId) ?? start;
    const newStock = stock + line.quantity;
    const average =
      stock <= 0
        ? line.unitCostCents
        : Number(
            halfUp(
              BigInt(stock) * BigInt(costCents) + BigInt(line.quantity) * BigInt(line.unitCostCents),
              BigInt(newStock),
            ),
          );
    running.set(line.productId, { stock: newStock, costCents: average });
  }
  return [...previous].flatMap(([productId, previousCents]) => {
    const newCents = running.get(productId)?.costCents ?? previousCents;
    return newCents === previousCents ? [] : [{ productId, previousCents, newCents }];
  });
}
