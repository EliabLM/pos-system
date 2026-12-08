/**
 * Excel Generator Utility
 *
 * Generates Excel files from data arrays using ExcelJS.
 * Client-side only - uses dynamic imports for browser compatibility.
 *
 * STRICT TYPING: Zero `any` types
 */

'use client';

import type { ExcelGeneratorOptions } from '@/interfaces/reports';

type ExcelRow = Record<string, string | number | boolean | null>;
type ExcelJSModule = typeof import('exceljs');
type ExcelWorkbook = InstanceType<ExcelJSModule['Workbook']>;

/**
 * Load ExcelJS on demand (client-side only, keeps it out of the main bundle)
 */
async function loadExcelJS(): Promise<ExcelJSModule> {
  const mod = (await import('exceljs')) as ExcelJSModule & {
    default?: ExcelJSModule;
  };
  return mod.default ?? mod;
}

/**
 * Build the metadata line ("Generado: <fecha>") placed above the table
 */
function buildGeneratedLine(): string {
  const currentDate = new Date().toLocaleDateString('es-ES', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  return `Generado: ${currentDate}`;
}

/**
 * Readable header of a column; a technical key must never reach the file
 */
function headerOf(columns: Record<string, string>, key: string): string {
  const header = columns[key];
  if (!header) {
    throw new Error(`Falta el encabezado de la columna "${key}"`);
  }
  return header;
}

/**
 * Calculate optimal column widths based on header and data content
 */
function calculateColumnWidths(
  data: ExcelRow[],
  keys: string[],
  headers: string[]
): number[] {
  return keys.map((key, index) => {
    const maxWidth = data.reduce(
      (width, row) => Math.max(width, String(row[key] ?? '').length),
      headers[index].length
    );

    // Add padding and set max width
    return Math.min(maxWidth + 2, 50);
  });
}

/**
 * Serialize the workbook and trigger the browser download
 */
async function downloadWorkbook(
  workbook: ExcelWorkbook,
  filename: string
): Promise<void> {
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filename}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/**
 * Generate an Excel file from an array of data
 *
 * Layout: generation date, blank row, header row and the data right below it.
 *
 * @param data - Array of objects to export
 * @param options - Excel generation options
 * @throws Error if generation fails
 */
export async function generateExcel<T extends ExcelRow>(
  data: T[],
  options: ExcelGeneratorOptions
): Promise<void> {
  const {
    filename,
    columns,
    sheetName = 'Datos',
    includeHeaders = true,
    autoWidth = true,
    includeDate = true,
  } = options;

  try {
    // Dynamic import for client-side only library
    const ExcelJS = await loadExcelJS();

    if (data.length === 0) {
      throw new Error('No hay datos para exportar');
    }

    // Column keys in order of first appearance
    const keys = [...new Set(data.flatMap((row) => Object.keys(row)))];
    const headers = keys.map((key) => headerOf(columns, key));

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet(sheetName);

    if (includeDate) {
      worksheet.addRow([buildGeneratedLine()]);
      worksheet.addRow([]);
    }
    if (includeHeaders) {
      worksheet.addRow(headers);
    }
    data.forEach((row) => {
      worksheet.addRow(keys.map((key) => row[key] ?? null));
    });

    if (autoWidth) {
      calculateColumnWidths(data, keys, headers).forEach((width, index) => {
        worksheet.getColumn(index + 1).width = width;
      });
    }

    await downloadWorkbook(workbook, filename);
  } catch (error) {
    console.error('Error generating Excel:', error);
    throw new Error(
      error instanceof Error
        ? `Error al generar Excel: ${error.message}`
        : 'Error desconocido al generar Excel'
    );
  }
}

/**
 * Convert table data to Excel-friendly format
 *
 * @param tableData - Array of objects with mixed types
 * @returns Array of objects with Excel-safe values
 */
export function prepareDataForExcel<T extends Record<string, unknown>>(
  tableData: T[]
): Array<Record<string, string | number | boolean | null>> {
  return tableData.map((row) => {
    const excelRow: Record<string, string | number | boolean | null> = {};

    Object.entries(row).forEach(([key, value]) => {
      // Handle different value types
      if (value === null || value === undefined) {
        excelRow[key] = null;
      } else if (typeof value === 'boolean') {
        excelRow[key] = value;
      } else if (typeof value === 'number') {
        excelRow[key] = value;
      } else if (typeof value === 'string') {
        excelRow[key] = value;
      } else if (value instanceof Date) {
        excelRow[key] = value.toLocaleDateString('es-ES');
      } else if (typeof value === 'object') {
        // Stringify objects
        excelRow[key] = JSON.stringify(value);
      } else {
        // Fallback to string conversion
        excelRow[key] = String(value);
      }
    });

    return excelRow;
  });
}

/**
 * Check if Excel generation is supported in the current environment
 *
 * @returns true if Excel generation is supported
 */
export function isExcelSupported(): boolean {
  return typeof window !== 'undefined';
}

/**
 * Format numbers for Excel export (ensure proper number type)
 *
 * @param value - Value to format
 * @param decimals - Number of decimal places
 * @returns Formatted number or null
 */
export function formatNumberForExcel(
  value: unknown,
  decimals: number = 2
): number | null {
  if (value === null || value === undefined) return null;

  const num = Number(value);
  if (isNaN(num)) return null;

  return Number(num.toFixed(decimals));
}

/**
 * Format currency for Excel export
 *
 * @param value - Value to format
 * @returns Formatted number or null
 */
export function formatCurrencyForExcel(value: unknown): number | null {
  return formatNumberForExcel(value, 2);
}

/**
 * Format date for Excel export
 *
 * @param date - Date to format
 * @param includeTime - Whether to include time
 * @returns Formatted date string
 */
export function formatDateForExcel(
  date: unknown,
  includeTime: boolean = false
): string | null {
  if (!date) return null;

  try {
    const dateObj = date instanceof Date ? date : new Date(String(date));

    if (isNaN(dateObj.getTime())) return null;

    if (includeTime) {
      return dateObj.toLocaleString('es-ES', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
    }

    return dateObj.toLocaleDateString('es-ES', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  } catch {
    return null;
  }
}
