/**
 * useExport Hook
 *
 * Custom hooks for exporting reports to PDF and Excel.
 * Handles loading states, error handling, and user feedback.
 *
 * STRICT TYPING: Zero `any` types
 */

'use client';

import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { generatePDF } from '@/lib/export/pdf-generator';
import { generateExcel } from '@/lib/export/excel-generator';
import type {
  PDFGeneratorOptions,
  ExcelGeneratorOptions,
} from '@/interfaces/reports';

/**
 * Combined hook for both PDF and Excel export
 *
 * @returns Object with both export functions and combined loading state
 */
export function useExport<
  T extends Record<string, string | number | boolean | null>
>(): {
  exportToPDF: (options: PDFGeneratorOptions) => Promise<void>;
  exportToExcel: (data: T[], options: ExcelGeneratorOptions) => Promise<void>;
  isExporting: boolean;
} {
  const [isExporting, setIsExporting] = useState<boolean>(false);

  const exportToPDF = useCallback(
    async (options: PDFGeneratorOptions): Promise<void> => {
      setIsExporting(true);

      try {
        await generatePDF(options);
        toast.success('PDF generado exitosamente');
      } catch (error) {
        console.error('Error exporting to PDF:', error);
        toast.error(
          error instanceof Error
            ? error.message
            : 'Error al generar el archivo PDF'
        );
        throw error;
      } finally {
        setIsExporting(false);
      }
    },
    []
  );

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

  return { exportToPDF, exportToExcel, isExporting };
}
