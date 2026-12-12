import type {
  ComparisonResult,
  ChangeData,
  ComparisonSummary,
} from '@/interfaces/reports';

export function comparePeriods<T extends Record<string, unknown>>(
  current: T[],
  previous: T[],
  metrics: (keyof T)[]
): ComparisonResult<T> {
  const changes: ChangeData[] = [];

  metrics.forEach((metric) => {
    const currentValue = sumMetric(current, metric);
    const previousValue = sumMetric(previous, metric);
    const change = currentValue - previousValue;
    const changePercentage =
      previousValue > 0 ? (change / previousValue) * 100 : 0;

    changes.push({
      metric: String(metric),
      currentValue,
      previousValue,
      change,
      changePercentage: Number(changePercentage.toFixed(2)),
      isPositive: change >= 0,
    });
  });

  const summary = generateComparisonSummary(changes);

  return {
    current,
    previous,
    changes,
    summary,
  };
}

function sumMetric<T extends Record<string, unknown>>(
  data: T[],
  metric: keyof T
): number {
  const sum = data.reduce((acc, item) => {
    const value = Number(item[metric]);
    return acc + (isNaN(value) ? 0 : value);
  }, 0);

  return Number(sum.toFixed(2));
}

function generateComparisonSummary(changes: ChangeData[]): ComparisonSummary {
  const positiveChanges = changes.filter((c) => c.isPositive).length;
  const negativeChanges = changes.filter((c) => !c.isPositive).length;

  let overallTrend: 'up' | 'down' | 'stable' = 'stable';

  if (positiveChanges > negativeChanges) {
    overallTrend = 'up';
  } else if (negativeChanges > positiveChanges) {
    overallTrend = 'down';
  }

  return {
    totalChanges: changes.length,
    positiveChanges,
    negativeChanges,
    overallTrend,
  };
}

export function calculateChange(
  current: number,
  previous: number,
  metric: string = 'value'
): ChangeData {
  const change = current - previous;
  const changePercentage =
    previous > 0 ? (change / previous) * 100 : current > 0 ? 100 : 0;

  return {
    metric,
    currentValue: current,
    previousValue: previous,
    change,
    changePercentage: Number(changePercentage.toFixed(2)),
    isPositive: change >= 0,
  };
}

export function compareMetrics(
  currentData: Record<string, number>,
  previousData: Record<string, number>,
  metricKeys: string[]
): ChangeData[] {
  return metricKeys.map((key) => {
    const current = currentData[key] || 0;
    const previous = previousData[key] || 0;
    return calculateChange(current, previous, key);
  });
}

export function compareByKey<T extends Record<string, unknown>>(
  current: T[],
  previous: T[],
  matchKey: keyof T,
  valueKey: keyof T
): ChangeData[] {
  const changes: ChangeData[] = [];

  const currentMap = new Map<string, number>();
  const previousMap = new Map<string, number>();

  current.forEach((item) => {
    const key = String(item[matchKey]);
    const value = Number(item[valueKey]) || 0;
    currentMap.set(key, value);
  });

  previous.forEach((item) => {
    const key = String(item[matchKey]);
    const value = Number(item[valueKey]) || 0;
    previousMap.set(key, value);
  });

  const allKeys = new Set([...currentMap.keys(), ...previousMap.keys()]);

  allKeys.forEach((key) => {
    const currentValue = currentMap.get(key) || 0;
    const previousValue = previousMap.get(key) || 0;

    changes.push(calculateChange(currentValue, previousValue, key));
  });

  return changes;
}

export function getTopChanges(changes: ChangeData[], n: number): ChangeData[] {
  return [...changes]
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))
    .slice(0, n);
}

export function getBiggestIncreases(
  changes: ChangeData[],
  n: number
): ChangeData[] {
  return [...changes]
    .filter((c) => c.isPositive)
    .sort((a, b) => b.change - a.change)
    .slice(0, n);
}

export function getBiggestDecreases(
  changes: ChangeData[],
  n: number
): ChangeData[] {
  return [...changes]
    .filter((c) => !c.isPositive)
    .sort((a, b) => a.change - b.change)
    .slice(0, n);
}

export function calculateGrowthRate(
  currentPeriod: number,
  previousPeriod: number
): number {
  if (previousPeriod === 0) {
    return currentPeriod > 0 ? 100 : 0;
  }

  const growthRate = ((currentPeriod - previousPeriod) / previousPeriod) * 100;
  return Number(growthRate.toFixed(2));
}

export function calculateYoYChange(
  currentYear: number,
  previousYear: number
): ChangeData {
  return calculateChange(currentYear, previousYear, 'YoY');
}

export function calculateMoMChange(
  currentMonth: number,
  previousMonth: number
): ChangeData {
  return calculateChange(currentMonth, previousMonth, 'MoM');
}

export function calculateQoQChange(
  currentQuarter: number,
  previousQuarter: number
): ChangeData {
  return calculateChange(currentQuarter, previousQuarter, 'QoQ');
}

export function compareCumulativeTotals(
  current: number[],
  previous: number[]
): ChangeData[] {
  const maxLength = Math.max(current.length, previous.length);
  const changes: ChangeData[] = [];

  for (let i = 0; i < maxLength; i++) {
    const currentValue = current[i] || 0;
    const previousValue = previous[i] || 0;

    changes.push(
      calculateChange(currentValue, previousValue, `Period ${i + 1}`)
    );
  }

  return changes;
}

export function calculateVariance(
  actual: number[],
  baseline: number[]
): ChangeData[] {
  const maxLength = Math.max(actual.length, baseline.length);
  const variances: ChangeData[] = [];

  for (let i = 0; i < maxLength; i++) {
    const actualValue = actual[i] || 0;
    const baselineValue = baseline[i] || 0;

    variances.push(
      calculateChange(actualValue, baselineValue, `Variance ${i + 1}`)
    );
  }

  return variances;
}

export function formatChange(change: ChangeData): string {
  const sign = change.isPositive ? '+' : '';
  return `${sign}${change.changePercentage.toFixed(1)}%`;
}

export function getChangeTrend(
  change: ChangeData
): 'up' | 'down' | 'stable' {
  if (Math.abs(change.changePercentage) < 1) {
    return 'stable';
  }
  return change.isPositive ? 'up' : 'down';
}

export function calculateAverageChange(changes: ChangeData[]): number {
  if (changes.length === 0) return 0;

  const sum = changes.reduce((acc, change) => acc + change.changePercentage, 0);
  const average = sum / changes.length;

  return Number(average.toFixed(2));
}
