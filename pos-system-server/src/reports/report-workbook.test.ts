import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { checkReportExport } from '@pos/core/report-export';
import type { ReportSheet } from './report-sheets.js';
import { buildWorkbook, HEADER_ROW } from './report-workbook.js';

const sheet = (overrides: Partial<ReportSheet> = {}): ReportSheet => ({
  report: 'sales.by_seller',
  sheetName: 'Ventas por Vendedor',
  fileSlug: 'ventas-por-vendedor',
  headers: { vendedor: 'Vendedor', ingresos: 'Ingresos' },
  keys: ['vendedor', 'ingresos'],
  formats: { ingresos: 'cop' },
  rows: [{ vendedor: 'Ana', ingresos: 2_500 }],
  ...overrides,
});

describe('el libro de Excel de un reporte', () => {
  it('trae la línea de generación, los encabezados y las filas con su formato', async () => {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load((await buildWorkbook(sheet(), new Date('2026-12-20T15:30:00Z'))) as unknown as ArrayBuffer);
    const worksheet = workbook.getWorksheet('Ventas por Vendedor')!;
    expect(String(worksheet.getRow(1).getCell(1).value)).toMatch(/^Generado: 20 de diciembre de 2026/);
    expect((worksheet.getRow(HEADER_ROW).values as unknown[]).slice(1)).toEqual(['Vendedor', 'Ingresos']);
    expect(worksheet.getRow(HEADER_ROW + 1).getCell(2).value).toBe(2_500);
    expect(worksheet.getRow(HEADER_ROW + 1).getCell(2).numFmt).toBe('"$"#,##0');
  });

  it('un reporte sin filas sale con sus encabezados', async () => {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load((await buildWorkbook(sheet({ rows: [] }), new Date())) as unknown as ArrayBuffer);
    expect(workbook.worksheets[0]!.rowCount).toBe(HEADER_ROW);
  });

  it('una columna sin encabezado hace fallar la exportación', async () => {
    await expect(buildWorkbook(sheet({ keys: ['vendedor', 'tecnica'] }), new Date())).rejects.toThrow(
      'Falta el encabezado de la columna "tecnica"',
    );
  });
});

describe('los filtros que se registran', () => {
  it('conserva los filtros propios de cada reporte', () => {
    const productId = '0192a295-ba00-7000-8000-000000000001';
    expect(
      checkReportExport({ report: 'inventory.stock_status', filters: { productId, lowStock: true, outOfStock: false } }).filters,
    ).toEqual({ productId, lowStock: true, outOfStock: false });
  });
});
