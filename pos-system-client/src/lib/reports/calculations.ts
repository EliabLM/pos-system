import type { ProfitMargin, GrowthRate } from '@/interfaces/reports';

export function calculateProfitMargin(
  revenue: number,
  cost: number
): ProfitMargin {
  const profit = revenue - cost;
  const marginPercentage = revenue > 0 ? (profit / revenue) * 100 : 0;

  return {
    revenue,
    cost,
    profit,
    marginPercentage: Number(marginPercentage.toFixed(2)),
  };
}

export function calculateGrowthRate(
  current: number,
  previous: number
): GrowthRate {
  const difference = current - previous;
  const growthPercentage =
    previous > 0 ? (difference / previous) * 100 : current > 0 ? 100 : 0;

  return {
    current,
    previous,
    difference,
    growthPercentage: Number(growthPercentage.toFixed(2)),
    isPositive: difference >= 0,
  };
}

export function calculateAverage(values: number[]): number {
  if (values.length === 0) return 0;

  const sum = values.reduce((acc, val) => acc + val, 0);
  const average = sum / values.length;

  return Number(average.toFixed(2));
}

export function calculatePercentage(part: number, total: number): number {
  if (total === 0) return 0;

  const percentage = (part / total) * 100;
  return Number(percentage.toFixed(2));
}

export function calculateSum(values: number[]): number {
  const sum = values.reduce((acc, val) => acc + val, 0);
  return Number(sum.toFixed(2));
}

export function calculateMedian(values: number[]): number {
  if (values.length === 0) return 0;

  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);

  if (sorted.length % 2 === 0) {
    const median = (sorted[middle - 1] + sorted[middle]) / 2;
    return Number(median.toFixed(2));
  }

  return Number(sorted[middle].toFixed(2));
}

export function calculateMin(values: number[]): number {
  if (values.length === 0) return 0;
  return Math.min(...values);
}

export function calculateMax(values: number[]): number {
  if (values.length === 0) return 0;
  return Math.max(...values);
}

export function calculateStandardDeviation(values: number[]): number {
  if (values.length === 0) return 0;

  const avg = calculateAverage(values);
  const squareDiffs = values.map((value) => Math.pow(value - avg, 2));
  const avgSquareDiff = calculateAverage(squareDiffs);
  const stdDev = Math.sqrt(avgSquareDiff);

  return Number(stdDev.toFixed(2));
}

export function calculateCAGR(
  beginningValue: number,
  endingValue: number,
  numberOfPeriods: number
): number {
  if (beginningValue <= 0 || numberOfPeriods <= 0) return 0;

  const cagr =
    (Math.pow(endingValue / beginningValue, 1 / numberOfPeriods) - 1) * 100;
  return Number(cagr.toFixed(2));
}

export function calculateROI(gain: number, cost: number): number {
  if (cost === 0) return 0;

  const roi = ((gain - cost) / cost) * 100;
  return Number(roi.toFixed(2));
}

export function calculateGrossMargin(
  revenue: number,
  costOfGoodsSold: number
): number {
  if (revenue === 0) return 0;

  const grossMargin = ((revenue - costOfGoodsSold) / revenue) * 100;
  return Number(grossMargin.toFixed(2));
}

export function calculateNetMargin(netProfit: number, revenue: number): number {
  if (revenue === 0) return 0;

  const netMargin = (netProfit / revenue) * 100;
  return Number(netMargin.toFixed(2));
}

export function calculateMovingAverage(
  values: number[],
  windowSize: number
): number[] {
  if (values.length < windowSize || windowSize <= 0) return [];

  const movingAverages: number[] = [];

  for (let i = 0; i <= values.length - windowSize; i++) {
    const window = values.slice(i, i + windowSize);
    const avg = calculateAverage(window);
    movingAverages.push(avg);
  }

  return movingAverages;
}

export function calculateVariance(values: number[]): number {
  if (values.length === 0) return 0;

  const avg = calculateAverage(values);
  const squareDiffs = values.map((value) => Math.pow(value - avg, 2));
  const variance = calculateAverage(squareDiffs);

  return Number(variance.toFixed(2));
}

export function calculatePercentile(
  values: number[],
  percentile: number
): number {
  if (values.length === 0) return 0;
  if (percentile < 0 || percentile > 100) {
    throw new Error('Percentile must be between 0 and 100');
  }

  const sorted = [...values].sort((a, b) => a - b);
  const index = (percentile / 100) * (sorted.length - 1);
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  const weight = index - lower;

  if (lower === upper) {
    return sorted[lower];
  }

  const result = sorted[lower] * (1 - weight) + sorted[upper] * weight;
  return Number(result.toFixed(2));
}

export function calculateWeightedAverage(
  values: number[],
  weights: number[]
): number {
  if (values.length !== weights.length || values.length === 0) return 0;

  const totalWeight = calculateSum(weights);
  if (totalWeight === 0) return 0;

  const weightedSum = values.reduce(
    (acc, val, idx) => acc + val * weights[idx],
    0
  );
  const weightedAvg = weightedSum / totalWeight;

  return Number(weightedAvg.toFixed(2));
}

export function roundTo(value: number, decimals: number = 2): number {
  return Number(value.toFixed(decimals));
}

export function formatCurrency(value: number, decimals: number = 2): number {
  return roundTo(value, decimals);
}

export function calculateRatePerPeriod(
  total: number,
  periods: number
): number {
  if (periods === 0) return 0;
  const rate = total / periods;
  return roundTo(rate, 2);
}
