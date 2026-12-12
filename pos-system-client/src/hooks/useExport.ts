'use client';

import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { generateExcel } from '@/lib/export/excel-generator';
import type {
  ExcelGeneratorOptions,
} from '@/interfaces/reports';

export function useExport<
  T extends Record<string, string | number | boolean | null>
>(): {
  exportToExcel: (data: T[], options: ExcelGeneratorOptions) => Promise<void>;
  isExporting: boolean;
} {
  const [isExporting, setIsExporting] = useState<boolean>(false);

  const exportToExcel = useCallback(
    async (data: T[], options: ExcelGeneratorOptions): Promise<void> => {
      setIsExporting(true);

      try {
        await generateExcel(data, options);
        toast.success('Archivo Excel generado exitosamente');
      } catch (error) {
        console.error('Error exporting to Excel:', error);
        toast.error(
          error instanceof Error
            ? error.message
            : 'Error al generar el archivo Excel'
        );
        throw error;
      } finally {
        setIsExporting(false);
      }
    },
    []
  );

  return { exportToExcel, isExporting };
}
