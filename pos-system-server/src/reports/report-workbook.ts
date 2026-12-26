import ExcelJS from 'exceljs';
import type { CellFormat, ReportSheet } from './report-sheets.js';

export const XLSX_MEDIA_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const NUMBER_FORMATS: Record<CellFormat, string | null> = {
  text: null,
  cop: '"$"#,##0',
  pct: '0.00"%"',
  int: '#,##0',
  qty: '#,##0.##',
  dec: '#,##0.00',
  perMonth: '0.00" compras/mes"',
  ml: '0"ml"',
  alcohol: '0.##"%"',
  date: 'dd/mm/yyyy',
};

const MAX_WIDTH = 50;
const GENERATED_FORMAT = new Intl.DateTimeFormat('es-CO', {
  timeZone: 'America/Bogota',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export const HEADER_ROW = 3;

function headerOf(headers: Record<string, string>, key: string): string {
  const header = headers[key];
  if (!header) throw new Error(`Falta el encabezado de la columna "${key}"`);
  return header;
}

function addSheet(workbook: ExcelJS.Workbook, report: ReportSheet, generatedAt: Date): void {
  const headers = report.keys.map((key) => headerOf(report.headers, key));
  const worksheet = workbook.addWorksheet(report.sheetName);

  worksheet.addRow([`Generado: ${GENERATED_FORMAT.format(generatedAt)}`]);
  worksheet.addRow([]);
  worksheet.addRow(headers).font = { bold: true };
  for (const row of report.rows) {
    const added = worksheet.addRow(report.keys.map((key) => row[key] ?? null));
    report.keys.forEach((key, index) => {
      const format = NUMBER_FORMATS[report.formats[key] ?? 'text'];
      if (format && (typeof row[key] === 'number' || row[key] instanceof Date)) added.getCell(index + 1).numFmt = format;
    });
  }

  report.keys.forEach((key, index) => {
    const column = worksheet.getColumn(index + 1);
    const widest = report.rows.reduce((width, row) => Math.max(width, (row[key] instanceof Date ? 10 : String(row[key] ?? '').length)), headers[index]!.length);
    column.width = Math.min(widest + 2, MAX_WIDTH);
  });
}

export async function buildWorkbook(report: ReportSheet, generatedAt: Date): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  for (const page of [report, ...(report.more ?? [])]) addSheet(workbook, page, generatedAt);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
