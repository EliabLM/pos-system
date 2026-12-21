import { Redirect, useLocalSearchParams } from 'expo-router';

import { OwnerOnly } from '@/features/audit/owner-only';
import { findReport } from './catalog';

export function ReportRoute() {
  const { report: slug } = useLocalSearchParams<{ report: string }>();
  const report = findReport(slug);
  return <OwnerOnly>{report ? <report.Screen key={slug} /> : <Redirect href="/reports" />}</OwnerOnly>;
}
