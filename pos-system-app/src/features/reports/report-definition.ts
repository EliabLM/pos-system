import type { ComponentType } from 'react';

import type { ReportDays } from './report-range';

export interface ReportQuery extends ReportDays {
  storeId?: string;
}

export interface ReportDefinition<Data> {
  slug: string;
  title: string;
  description: string;
  read: (query: ReportQuery) => Promise<Data>;
  excel: (query: ReportQuery, signal: AbortSignal) => Promise<{ data?: ArrayBuffer; error?: unknown; response: Response }>;
  isEmpty: (data: Data) => boolean;
  Content: ComponentType<{ data: Data; query: ReportQuery }>;
}

export interface Report {
  slug: string;
  title: string;
  description: string;
  Screen: ComponentType;
}
