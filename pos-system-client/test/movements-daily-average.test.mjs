import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { resolve } from 'node:path';

const compiled = await build({
  entryPoints: [resolve('src/app/dashboard/reports/inventory/movements/daily-average.ts')],
  bundle: true, platform: 'node', format: 'esm', write: false,
});
const { formatDailyAverage } = await import(
  'data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64')
);

const range = (start, end) => ({ startDate: new Date(start), endDate: new Date(end) });
const average = (totalMovements, dateRange, movements = []) =>
  formatDailyAverage({ totalMovements, dateRange, movements });
const week = range('2026-12-01T15:00:00.000Z', '2026-12-07T15:00:00.000Z');

test('14 movimientos en 7 días son 2 por día', () => {
  assert.equal(average(14, week), '2');
});

test('un rango de un solo día divide entre 1', () => {
  assert.equal(average(9, range('2026-12-01T15:00:00.000Z', '2026-12-01T15:00:00.000Z')), '9');
});

test('un promedio menor que 1 se muestra con un decimal', () => {
  assert.equal(average(3, week), '0,4');
  assert.equal(average(0, week), '0');
});

test('un promedio que no llega a 0,1 no se muestra como 0', () => {
  assert.equal(average(1, range('2026-01-01T15:00:00.000Z', '2026-12-31T15:00:00.000Z')), '<0,1');
});

for (const tz of ['UTC', 'America/Bogota', 'Asia/Tokyo']) {
  test(`los días del rango son los de Colombia (TZ=${tz})`, () => {
    process.env.TZ = tz;
    assert.equal(average(10, range('2026-12-02T04:59:00.000Z', '2026-12-02T05:00:00.000Z')), '5');
  });
}

test('sin fechas en el filtro divide entre los días del primer al último movimiento', () => {
  const movements = [
    { date: new Date('2026-12-10T15:00:00.000Z') },
    { date: new Date('2026-12-06T15:00:00.000Z') },
    { date: new Date('2026-12-08T15:00:00.000Z') },
  ];

  assert.equal(average(10, undefined, movements), '2');
  assert.equal(average(0, undefined, []), '0');
});
