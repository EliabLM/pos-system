'use client';

import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { fetchReportExcel, saveFile } from '@/lib/api/report-download';
import type { ReportExportRecord } from '@/lib/api/reports';

export function useExport(): {
  exportToExcel: (record: ReportExportRecord) => Promise<void>;
  isExporting: boolean;
} {
  const [isExporting, setIsExporting] = useState<boolean>(false);

  const exportToExcel = useCallback(async (record: ReportExportRecord): Promise<void> => {
    setIsExporting(true);

    try {
      saveFile(await fetchReportExcel(record));
      toast.success('Archivo Excel generado exitosamente');
    } catch (error) {
      console.error('Error exporting to Excel:', error);
      toast.error(error instanceof Error ? error.message : 'Error al generar el archivo Excel');
    } finally {
      setIsExporting(false);
    }
  }, []);

  return { exportToExcel, isExporting };
}
