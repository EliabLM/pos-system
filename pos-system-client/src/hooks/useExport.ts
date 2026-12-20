'use client';

import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { recordReportExport, type ReportExportInput } from '@/actions/reports/report-export';
import { generateExcel } from '@/lib/export/excel-generator';
import { deliverAfterRecord } from '@/lib/export/recorded-export';
import type {
  ExcelGeneratorOptions,
} from '@/interfaces/reports';

export function useExport<
  T extends Record<string, string | number | boolean | null>
>(): {
  exportToExcel: (data: T[], options: ExcelGeneratorOptions, record: ReportExportInput) => Promise<void>;
  isExporting: boolean;
} {
  const [isExporting, setIsExporting] = useState<boolean>(false);

  const exportToExcel = useCallback(
    async (data: T[], options: ExcelGeneratorOptions, record: ReportExportInput): Promise<void> => {
      setIsExporting(true);

      try {
        await deliverAfterRecord(
          () => recordReportExport(record),
          () => generateExcel(data, options)
        );
        toast.success('Archivo Excel generado exitosamente');
      } catch (error) {
        console.error('Error exporting to Excel:', error);
        toast.error(
          error instanceof Error
            ? error.message
            : 'Error al generar el archivo Excel'
        );
      } finally {
        setIsExporting(false);
      }
    },
    []
  );

  return { exportToExcel, isExporting };
}
