import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';

import ExcelJS from 'exceljs';

import { generateExcel } from './excel-generator';
import { generateSimplePDF } from './pdf-generator';
import { REPORT_COLUMNS } from './report-columns';

// Runs the browser export and reads back the file it would download.
async function exportAndRead(
  t: TestContext,
  data: Parameters<typeof generateExcel>[0],
  options: Parameters<typeof generateExcel>[1]
): Promise<{ filename: string; sheet: string; rows: unknown[][] }> {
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

  await generateExcel(data, options);

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await blobs[0].arrayBuffer());
  const sheet = workbook.worksheets[0];
  const rows: unknown[][] = [];
  for (let number = 1; number <= sheet.rowCount; number += 1) {
    rows.push((sheet.getRow(number).values as unknown[]).slice(1));
  }
  return { filename: link.download, sheet: sheet.name, rows };
}

test('el Excel de ventas por vendedor lleva la fecha arriba y los encabezados de la pantalla', async (t) => {
  const file = await exportAndRead(
    t,
    [
      {
        vendedor: 'Ana',
        ventas: 3,
        ingresos: '$ 45.000',
        ticketPromedio: '$ 15.000',
        articulos: 7,
      },
    ],
    {
      filename: 'ventas',
      sheetName: 'Ventas por Vendedor',
      columns: REPORT_COLUMNS.salesBySeller,
    }
  );

  assert.equal(file.filename, 'ventas.xlsx');
  assert.equal(file.sheet, 'Ventas por Vendedor');
  const [generated, blank, headers, ...data] = file.rows;
  assert.match(String(generated[0]), /^Generado: /);
  assert.deepEqual(blank, []);
  assert.deepEqual(headers, [
    'Vendedor',
    'Ventas',
    'Ingresos',
    'Ticket Promedio',
    'Artículos',
  ]);
  assert.deepEqual(data, [['Ana', 3, '$ 45.000', '$ 15.000', 7]]);
});

test('el Excel no se genera si una columna no tiene encabezado', async (t) => {
  t.mock.method(console, 'error', () => {});

  await assert.rejects(
    exportAndRead(t, [{ producto: 'Café', stock_actual: 4 }], {
      filename: 'inventario',
      columns: { producto: 'Producto' },
    }),
    /stock_actual/
  );
});

test('ningún reporte exporta claves técnicas como encabezado', async (t) => {
  for (const [report, columns] of Object.entries(REPORT_COLUMNS)) {
    await t.test(report, async (t) => {
      const row = Object.fromEntries(
        Object.keys(columns).map((key) => [key, 1])
      );

      const file = await exportAndRead(t, [row], {
        filename: report,
        columns,
        includeDate: false,
      });

      const headers = file.rows[0] as string[];
      assert.equal(headers.length, Object.keys(columns).length);
      for (const header of headers) {
        // Starts like a label, with no snake_case or camelCase inside
        assert.match(header, /^(%|SKU|\p{Lu})/u);
        assert.doesNotMatch(header, /_|\p{Ll}\p{Lu}/u);
      }
    });
  }
});

// A page that exported without its column set would not be covered above
test('cada página de reporte usa su propio juego de columnas', () => {
  const reports = join(import.meta.dirname, '../../app/dashboard/reports');
  const used = readdirSync(reports, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('page.tsx'))
    .map((file) => readFileSync(join(reports, file), 'utf8'))
    .filter((source) => source.includes('exportToExcel('))
    .map((source) => /columns: REPORT_COLUMNS\.(\w+)/.exec(source)?.[1]);

  assert.equal(used.length, 15);
  assert.deepEqual([...used].sort(), Object.keys(REPORT_COLUMNS).sort());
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
