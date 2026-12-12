import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { resolve } from 'node:path';

const compiled = await build({
  entryPoints: [resolve('src/app/dashboard/reports/inventory/movements/chart-data.ts')],
  bundle: true, platform: 'node', format: 'esm', write: false,
});
const { buildMovementsChartData } = await import(
  'data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64')
);

const movement = (iso, type, quantity) => ({ date: new Date(iso), type, quantity });
const bar = (date, entradas, salidas, ajustes) => ({ date, entradas, salidas, ajustes });

test('la gráfica de movimientos va del día más antiguo al más reciente', () => {
  const chart = buildMovementsChartData([
    movement('2026-12-10T15:00:00.000Z', 'OUT', 2),
    movement('2026-12-09T15:00:00.000Z', 'IN', 5),
    movement('2026-12-09T14:00:00.000Z', 'ADJUSTMENT', -3),
    movement('2026-12-08T15:00:00.000Z', 'IN', 1),
  ]);

  assert.deepEqual(chart, [bar('08 dic', 1, 0, 0), bar('09 dic', 5, 0, 3), bar('10 dic', 0, 2, 0)]);
});

test('el mismo día de dos años son dos barras, con el año a la vista', () => {
  const chart = buildMovementsChartData([
    movement('2026-12-09T15:00:00.000Z', 'IN', 4),
    movement('2025-12-09T15:00:00.000Z', 'IN', 7),
  ]);

  assert.deepEqual(chart, [bar('09 dic 2025', 7, 0, 0), bar('09 dic 2026', 4, 0, 0)]);
});

for (const tz of ['UTC', 'America/Bogota', 'Asia/Tokyo', 'America/Los_Angeles']) {
  test(`los movimientos se agrupan por día de Colombia (TZ=${tz})`, () => {
    process.env.TZ = tz;
    const chart = buildMovementsChartData([
      movement('2026-12-10T05:00:00.000Z', 'IN', 1),
      movement('2026-12-10T04:59:00.000Z', 'IN', 2),
      movement('2026-12-09T05:00:00.000Z', 'IN', 4),
    ]);

    assert.deepEqual(chart, [bar('09 dic', 6, 0, 0), bar('10 dic', 1, 0, 0)]);
  });
}

test('con más de 30 días con movimientos quedan los 30 más recientes', () => {
  const newestFirst = Array.from({ length: 31 }, (_, index) =>
    movement(new Date(Date.UTC(2026, 11, 31 - index, 15)).toISOString(), 'IN', 1),
  );

  const chart = buildMovementsChartData(newestFirst);

  assert.equal(chart.length, 30);
  assert.equal(chart[0].date, '02 dic');
  assert.equal(chart[29].date, '31 dic');
});
