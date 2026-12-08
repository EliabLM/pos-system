import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import ExcelJS from 'exceljs';

import { generateExcel } from './excel-generator';
import { generateSimplePDF } from './pdf-generator';

test('la exportación a Excel descarga un archivo que se puede abrir', async (t) => {
  const blobs: Blob[] = [];
  const link = { href: '', download: '', click() {}, remove() {} };
  const globals = globalThis as unknown as { document?: unknown };
  globals.document = { createElement: () => link, body: { appendChild() {} } };
  t.after(() => delete globals.document);
  t.mock.method(URL, 'createObjectURL', (blob: Blob) => {
    blobs.push(blob);
    return 'blob:test';
  });
  t.mock.method(URL, 'revokeObjectURL', () => {});

  await generateExcel([{ Producto: 'Café', Total: 12500 }], {
    filename: 'ventas',
    includeDate: false,
  });

  assert.equal(link.download, 'ventas.xlsx');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await blobs[0].arrayBuffer());
  const sheet = workbook.getWorksheet('Datos');
  assert.equal(sheet?.getCell('A1').value, 'Producto');
  assert.equal(sheet?.getCell('A2').value, 'Café');
  assert.equal(sheet?.getCell('B2').value, 12500);
});

// The app only writes workbooks in memory. The streaming writer and reader are
// what load `archiver` and `unzipper`: this covers their version overrides.
test('ExcelJS escribe y lee en flujo un archivo real', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'pos-export-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const filename = join(directory, 'inventario.xlsx');

  const writer = new ExcelJS.stream.xlsx.WorkbookWriter({
    filename,
    useSharedStrings: true,
  });
  const sheet = writer.addWorksheet('Datos');
  sheet.addRow(['Producto', 'Total']).commit();
  sheet.addRow(['Café', 12500]).commit();
  await writer.commit();

  const rows: unknown[] = [];
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(filename, {
    worksheets: 'emit',
    sharedStrings: 'cache',
  });
  for await (const worksheet of reader) {
    for await (const row of worksheet) {
      rows.push((row.values as unknown[]).slice(1));
    }
  }

  assert.deepEqual(rows, [
    ['Producto', 'Total'],
    ['Café', 12500],
  ]);
});

// ExcelJS only calls `uuid` for data bars: this covers the version override.
test('ExcelJS genera los identificadores de formato condicional', async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Datos');
  sheet.addRows([[1], [2]]);
  const rule = {
    type: 'dataBar',
    priority: 1,
    gradient: false,
    cfvo: [{ type: 'min' }, { type: 'max' }],
  } as unknown as ExcelJS.ConditionalFormattingRule;
  sheet.addConditionalFormatting({ ref: 'A1:A2', rules: [rule] });

  await workbook.xlsx.writeBuffer();

  const { x14Id } = rule as unknown as { x14Id?: string };
  assert.match(x14Id ?? '', /^\{[0-9A-F-]{36}\}$/i);
});

test('la exportación a PDF guarda un PDF', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'pos-export-'));
  const previous = process.cwd();
  process.chdir(directory);
  t.after(() => {
    process.chdir(previous);
    rmSync(directory, { recursive: true, force: true });
  });

  await generateSimplePDF('reporte', 'Ventas', ['Café: 12500']);

  const pdf = readFileSync(join(directory, 'reporte.pdf'), 'latin1');
  assert.ok(pdf.startsWith('%PDF-'));
});
