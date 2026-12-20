import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';

import ExcelJS from 'exceljs';

import { generateExcel } from './excel-generator';
import { deliverAfterRecord, EXPORT_NOT_RECORDED_MESSAGE } from './recorded-export';
import { REPORT_COLUMNS } from '@pos/core/report-columns';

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

const EXPECTED_COLUMNS: Record<string, [string, string][]> = {
  salesDetailed: [
    ['periodo', 'Período'],
    ['ventas', 'Ventas'],
    ['ingresos', 'Ingresos'],
    ['costo', 'Costo'],
    ['ganancia', 'Ganancia'],
    ['margen', 'Margen'],
  ],
  salesByProduct: [
    ['producto', 'Producto'],
    ['categoria', 'Categoría'],
    ['unidad', 'Unidad'],
    ['marca', 'Marca'],
    ['volumen', 'Volumen'],
    ['graduacion', 'Alcohol'],
    ['talla', 'Talla'],
    ['color', 'Color'],
    ['cantidad', 'Cantidad'],
    ['ingresos', 'Ingresos'],
    ['ganancia', 'Ganancia'],
    ['margen', 'Margen'],
  ],
  salesByCategory: [
    ['categoria', 'Categoría'],
    ['ventas', 'Ventas'],
    ['ingresos', 'Ingresos'],
    ['ganancia', 'Ganancia'],
    ['margen', 'Margen'],
    ['porcentaje', '% Total'],
  ],
  salesByPayment: [
    ['metodo', 'Método'],
    ['tipo', 'Tipo'],
    ['transacciones', 'Transacciones'],
    ['monto', 'Monto Total'],
    ['ticketPromedio', 'Ticket Promedio'],
    ['porcentaje', '% Total'],
  ],
  salesBySeller: [
    ['vendedor', 'Vendedor'],
    ['ventas', 'Ventas'],
    ['ingresos', 'Ingresos'],
    ['ticketPromedio', 'Ticket Promedio'],
    ['articulos', 'Artículos'],
  ],
  inventoryStockStatus: [
    ['producto', 'Producto'],
    ['sku', 'SKU'],
    ['unidad', 'Unidad'],
    ['stock_actual', 'Stock actual'],
    ['stock_minimo', 'Stock mínimo'],
    ['costo', 'Costo promedio'],
    ['valor_stock', 'Valor en inventario'],
    ['estado', 'Estado'],
    ['categoria', 'Categoría'],
    ['marca', 'Marca'],
  ],
  inventoryMovements: [
    ['fecha', 'Fecha'],
    ['producto', 'Producto'],
    ['tipo', 'Tipo'],
    ['cantidad', 'Cantidad'],
    ['stock_anterior', 'Stock anterior'],
    ['stock_nuevo', 'Stock nuevo'],
    ['razon', 'Razón'],
    ['usuario', 'Usuario'],
  ],
  inventoryRotation: [
    ['producto', 'Producto'],
    ['sku', 'SKU'],
    ['stock_actual', 'Stock actual'],
    ['total_vendido', 'Vendidos'],
    ['tasa_rotacion', 'Tasa de rotación'],
    ['dias_inventario', 'Días en inventario'],
    ['clasificacion', 'Clasificación'],
    ['categoria', 'Categoría'],
    ['marca', 'Marca'],
  ],
  inventoryValuation: [
    ['producto', 'Producto'],
    ['sku', 'SKU'],
    ['stock_actual', 'Stock actual'],
    ['costo_promedio', 'Costo promedio'],
    ['valor_total', 'Valor total'],
    ['categoria', 'Categoría'],
    ['marca', 'Marca'],
  ],
  financialProfitLoss: [
    ['periodo', 'Período'],
    ['ingresos', 'Ingresos'],
    ['costo', 'Costo'],
    ['ganancia_bruta', 'Ganancia Bruta'],
    ['gastos_operacion', 'Gastos de operación'],
    ['ganancia_neta', 'Ganancia Neta'],
  ],
  financialCashFlow: [
    ['periodo', 'Período'],
    ['entradas', 'Entradas'],
    ['salidas', 'Salidas'],
    ['flujo_neto', 'Flujo Neto'],
  ],
  financialProfitability: [
    ['producto', 'Producto'],
    ['unidades', 'Unidades'],
    ['ingresos', 'Ingresos'],
    ['costo', 'Costo'],
    ['ganancia', 'Ganancia'],
    ['margen', 'Margen'],
  ],
  customersTop: [
    ['cliente', 'Cliente'],
    ['email', 'Email'],
    ['compras', 'Compras'],
    ['total', 'Total Gastado'],
    ['ticket_promedio', 'Ticket Promedio'],
    ['frecuencia', 'Frecuencia'],
    ['ultima_compra', 'Última Compra'],
  ],
  customersSegments: [
    ['segmento', 'Segmento'],
    ['clientes', 'Clientes'],
    ['ingresos', 'Ingresos'],
    ['promedio_gastado', 'Promedio Gastado'],
    ['porcentaje', '% Ingresos'],
  ],
  customersRetention: [
    ['segmento', 'Segmento'],
    ['clientes', 'Clientes'],
    ['porcentaje', '% Total'],
    ['promedio_gastado', 'Promedio Gastado'],
    ['dias_ultima_compra', 'Días Última Compra (promedio)'],
  ],
};

test('las columnas y encabezados de los 15 reportes salen en este orden (#630)', () => {
  assert.deepEqual(
    Object.entries(REPORT_COLUMNS).map(([report, columns]) => [report, Object.entries(columns)]),
    Object.entries(EXPECTED_COLUMNS)
  );
});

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

test('el Excel de Valorización del inventario llama Costo promedio al costo de cada producto (#598)', async (t) => {
  const file = await exportAndRead(
    t,
    [
      {
        producto: 'Arroz',
        sku: 'ARZ-500',
        stock_actual: 20,
        costo_promedio: '$ 1.200',
        valor_total: '$ 24.000',
        categoria: 'Despensa',
        marca: 'La Granja',
      },
    ],
    { filename: 'valoracion', columns: REPORT_COLUMNS.inventoryValuation, includeDate: false }
  );

  assert.deepEqual(file.rows, [
    ['Producto', 'SKU', 'Stock actual', 'Costo promedio', 'Valor total', 'Categoría', 'Marca'],
    ['Arroz', 'ARZ-500', 20, '$ 1.200', '$ 24.000', 'Despensa', 'La Granja'],
  ]);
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
        assert.match(header, /^(%|SKU|\p{Lu})/u);
        assert.doesNotMatch(header, /_|\p{Ll}\p{Lu}/u);
      }
    });
  }
});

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

test('el Excel se descarga solo después de que la Bitácora registra la exportación (#601)', async (t) => {
  const order: string[] = [];
  const record = async () => {
    order.push('registro');
    return { status: 201, message: 'Exportación registrada en la Bitácora' };
  };
  await deliverAfterRecord(record, async () => {
    const file = await exportAndRead(t, [{ vendedor: 'Ana', ventas: 1, ingresos: '$ 1', ticketPromedio: '$ 1', articulos: 1 }], {
      filename: 'ventas',
      columns: REPORT_COLUMNS.salesBySeller,
    });
    order.push(file.filename);
  });
  assert.deepEqual(order, ['registro', 'ventas.xlsx']);
});

test('si el registro de la exportación falla, no hay archivo (#601)', async (t) => {
  const created = t.mock.method(URL, 'createObjectURL', () => 'blob:test');
  for (const failed of [
    { status: 500, message: EXPORT_NOT_RECORDED_MESSAGE },
    { status: 403, message: 'No autorizado' },
    { status: 404, message: '' },
  ]) {
    await assert.rejects(
      deliverAfterRecord(async () => failed, () => generateExcel([{ producto: 'Café' }], { filename: 'x', columns: { producto: 'Producto' } })),
      new RegExp(failed.message || 'Bitácora')
    );
  }
  await assert.rejects(
    deliverAfterRecord(
      async () => {
        throw new Error('sin conexión');
      },
      () => generateExcel([{ producto: 'Café' }], { filename: 'x', columns: { producto: 'Producto' } })
    ),
    /sin conexión/
  );
  assert.equal(created.mock.callCount(), 0);
});
