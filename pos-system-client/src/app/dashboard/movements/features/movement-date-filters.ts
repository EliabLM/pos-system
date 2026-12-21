import { endOfBusinessDay, startOfBusinessDay } from '@/lib/time';

const DATE_INPUT_VALUE = /^\d{4}-\d{2}-\d{2}$/;

export const movementDateFilters = (from: string, to: string) => ({
  ...(DATE_INPUT_VALUE.test(from) ? { dateFrom: startOfBusinessDay(from) } : {}),
  ...(DATE_INPUT_VALUE.test(to) ? { dateTo: endOfBusinessDay(to) } : {}),
});
