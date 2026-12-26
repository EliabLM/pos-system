import { router } from 'expo-router';

import { price } from '@/features/products/format';
import type { ReportQuery } from '../report-definition';

export const STORE_NOTE = 'No incluye los gastos generales del negocio ni los préstamos';

export const outgoing = (value: number) => price.format(0 - value);

export const expensesLink = ({ from, to, storeId }: ReportQuery) => ({
  label: 'Ver gastos',
  onPress: () => router.push({ pathname: '/expenses', params: { from, to, ...(storeId ? { storeId } : {}) } }),
});
