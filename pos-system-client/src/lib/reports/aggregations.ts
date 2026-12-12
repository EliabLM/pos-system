import type {
  ReportPeriod,
  AggregationResult,
  GroupByResult,
  SummaryConfig,
} from '@/interfaces/reports';
import { businessPeriodKey } from '@/lib/time';

export function aggregateByPeriod<T extends Record<string, unknown>>(
  data: T[],
  period: ReportPeriod,
  dateField: keyof T = 'date' as keyof T
): AggregationResult<T>[] {
  if (data.length === 0) return [];

  const grouped = new Map<string, T[]>();

  data.forEach((item) => {
    const dateValue = item[dateField];
    if (!dateValue) return;

    const date =
      dateValue instanceof Date ? dateValue : new Date(String(dateValue));
    if (isNaN(date.getTime())) return;

    const periodKey = getPeriodKey(date, period);
    const existing = grouped.get(periodKey) || [];
    grouped.set(periodKey, [...existing, item]);
  });

  const results: AggregationResult<T>[] = [];

  grouped.forEach((items, periodKey) => {
    results.push({
      period: periodKey,
      data: items,
      count: items.length,
    });
  });

  results.sort((a, b) => a.period.localeCompare(b.period));

  return results;
}

function getPeriodKey(date: Date, period: ReportPeriod): string {
  switch (period) {
    case 'month':
      return businessPeriodKey(date, 'month').slice(0, 7);
    case 'year':
      return businessPeriodKey(date, 'year').slice(0, 4);
    default:
      return businessPeriodKey(date, period);
  }
}

export function groupBy<T extends Record<string, unknown>>(
  data: T[],
  key: keyof T
): GroupByResult<T>[] {
  if (data.length === 0) return [];

  const grouped = new Map<string, T[]>();

  data.forEach((item) => {
    const groupKey = String(item[key] ?? 'undefined');
    const existing = grouped.get(groupKey) || [];
    grouped.set(groupKey, [...existing, item]);
  });

  const results: GroupByResult<T>[] = [];

  grouped.forEach((items, groupKey) => {
    results.push({
      key: groupKey,
      items,
      count: items.length,
    });
  });

  results.sort((a, b) => b.count - a.count);

  return results;
}

export function summarize<T extends Record<string, unknown>>(
  data: T[],
  fields: (keyof T)[]
): Record<string, number> {
  if (data.length === 0) return {};

  const summary: Record<string, number> = {};

  fields.forEach((field) => {
    const values = data
      .map((item) => Number(item[field]))
      .filter((val) => !isNaN(val));

    if (values.length > 0) {
      const sum = values.reduce((acc, val) => acc + val, 0);
      summary[`${String(field)}_sum`] = Number(sum.toFixed(2));
      summary[`${String(field)}_average`] = Number(
        (sum / values.length).toFixed(2)
      );
      summary[`${String(field)}_min`] = Math.min(...values);
      summary[`${String(field)}_max`] = Math.max(...values);
    }
  });

  return summary;
}

export function summarizeWithConfig<T extends Record<string, unknown>>(
  data: T[],
  configs: SummaryConfig[]
): Record<string, number> {
  if (data.length === 0) return {};

  const summary: Record<string, number> = {};

  configs.forEach((config) => {
    const { field, aggregationType } = config;
    const values = data
      .map((item) => Number(item[field]))
      .filter((val) => !isNaN(val));

    if (values.length === 0) {
      summary[`${field}_${aggregationType}`] = 0;
      return;
    }

    let result = 0;

    switch (aggregationType) {
      case 'sum':
        result = values.reduce((acc, val) => acc + val, 0);
        break;
      case 'average':
        result = values.reduce((acc, val) => acc + val, 0) / values.length;
        break;
      case 'min':
        result = Math.min(...values);
        break;
      case 'max':
        result = Math.max(...values);
        break;
      case 'count':
        result = values.length;
        break;
    }

    summary[`${field}_${aggregationType}`] = Number(result.toFixed(2));
  });

  return summary;
}

export function countOccurrences<T extends Record<string, unknown>>(
  data: T[],
  field: keyof T
): Record<string, number> {
  const counts: Record<string, number> = {};

  data.forEach((item) => {
    const value = String(item[field] ?? 'undefined');
    counts[value] = (counts[value] || 0) + 1;
  });

  return counts;
}

export function calculateCumulativeSum<T extends Record<string, unknown>>(
  data: T[],
  valueField: keyof T
): number[] {
  const cumulativeSums: number[] = [];
  let runningTotal = 0;

  data.forEach((item) => {
    const value = Number(item[valueField]);
    if (!isNaN(value)) {
      runningTotal += value;
      cumulativeSums.push(Number(runningTotal.toFixed(2)));
    }
  });

  return cumulativeSums;
}

export function pivot<T extends Record<string, unknown>>(
  data: T[],
  rowField: keyof T,
  columnField: keyof T,
  valueField: keyof T,
  aggregation: 'sum' | 'count' = 'sum'
): Record<string, Record<string, number>> {
  const pivoted: Record<string, Record<string, number>> = {};

  data.forEach((item) => {
    const rowKey = String(item[rowField] ?? 'undefined');
    const colKey = String(item[columnField] ?? 'undefined');
    const value = Number(item[valueField]);

    if (!pivoted[rowKey]) {
      pivoted[rowKey] = {};
    }

    if (aggregation === 'sum') {
      pivoted[rowKey][colKey] = (pivoted[rowKey][colKey] || 0) + value;
    } else {
      pivoted[rowKey][colKey] = (pivoted[rowKey][colKey] || 0) + 1;
    }
  });

  return pivoted;
}

export function getTopN<T extends Record<string, unknown>>(
  data: T[],
  field: keyof T,
  n: number
): T[] {
  return [...data]
    .sort((a, b) => {
      const aVal = Number(a[field]);
      const bVal = Number(b[field]);
      return bVal - aVal;
    })
    .slice(0, n);
}

export function getBottomN<T extends Record<string, unknown>>(
  data: T[],
  field: keyof T,
  n: number
): T[] {
  return [...data]
    .sort((a, b) => {
      const aVal = Number(a[field]);
      const bVal = Number(b[field]);
      return aVal - bVal;
    })
    .slice(0, n);
}

export function calculatePercentageDistribution<
  T extends Record<string, unknown>
>(
  data: T[],
  field: keyof T
): Array<T & { percentage: number }> {
  const total = data.reduce(
    (sum, item) => sum + (Number(item[field]) || 0),
    0
  );

  if (total === 0) {
    return data.map((item) => ({ ...item, percentage: 0 }));
  }

  return data.map((item) => {
    const value = Number(item[field]) || 0;
    const percentage = Number(((value / total) * 100).toFixed(2));
    return { ...item, percentage };
  });
}

export function filterByDateRange<T extends Record<string, unknown>>(
  data: T[],
  dateField: keyof T,
  startDate: Date,
  endDate: Date
): T[] {
  return data.filter((item) => {
    const dateValue = item[dateField];
    if (!dateValue) return false;

    const date =
      dateValue instanceof Date ? dateValue : new Date(String(dateValue));
    if (isNaN(date.getTime())) return false;

    return date >= startDate && date <= endDate;
  });
}
