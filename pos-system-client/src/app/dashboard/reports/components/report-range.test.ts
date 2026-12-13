import assert from 'node:assert/strict';
import { test } from 'node:test';

import { daysToRange, matchingPresets, RANGE_PRESETS, rangeDays, rangeErrors, todayKey } from './report-range';

test('un rango propio cubre los dos días completos de Bogotá, sin importar la zona del navegador', (t) => {
  const zone = process.env.TZ;
  t.after(() => {
    process.env.TZ = zone;
  });

  for (const browser of ['UTC', 'Asia/Tokyo', 'Pacific/Honolulu']) {
    process.env.TZ = browser;
    const range = daysToRange({ from: '2026-03-01', to: '2026-03-03' });
    assert.equal(range.startDate.toISOString(), '2026-03-01T05:00:00.000Z', browser);
    assert.equal(range.endDate.toISOString(), '2026-03-04T04:59:59.999Z', browser);
    assert.deepEqual(rangeDays(range), { from: '2026-03-01', to: '2026-03-03' }, browser);
  }
});

const NIGHT_OF_13 = new Date('2026-03-14T04:30:00.000Z');

test('los períodos fijos cuentan días de Bogotá y ninguno termina después de hoy', () => {
  assert.deepEqual(
    RANGE_PRESETS.map(({ label, days }) => [label, days('2026-03-13')]),
    [
      ['Hoy', { from: '2026-03-13', to: '2026-03-13' }],
      ['Últimos 7 días', { from: '2026-03-07', to: '2026-03-13' }],
      ['Últimos 30 días', { from: '2026-02-12', to: '2026-03-13' }],
      ['Este mes', { from: '2026-03-01', to: '2026-03-13' }],
      ['Mes pasado', { from: '2026-02-01', to: '2026-02-28' }],
    ]
  );
  assert.equal(todayKey(NIGHT_OF_13), '2026-03-13');
});

test('un rango que coincide con un período fijo lo marca', () => {
  const marked = (from: string, to: string) => matchingPresets({ from, to }, '2026-03-13');

  assert.deepEqual(marked('2026-03-07', '2026-03-13'), ['Últimos 7 días']);
  assert.deepEqual(marked('2026-02-01', '2026-02-28'), ['Mes pasado']);
  assert.deepEqual(marked('2026-03-02', '2026-03-13'), []);
  assert.deepEqual(matchingPresets({ from: '2026-03-01', to: '2026-03-01' }, '2026-03-01'), ['Hoy', 'Este mes']);
});

test('cada campo dice por qué su fecha no sirve', () => {
  const errors = (from: string, to: string) => rangeErrors({ from, to }, '2026-03-13');

  assert.deepEqual(errors('2026-03-13', '2026-03-13'), {});
  assert.deepEqual(errors('2025-12-31', '2026-01-01'), {});
  assert.deepEqual(errors('2026-03-10', '2026-03-09'), { to: 'No puede ser anterior a la fecha inicial' });
  assert.deepEqual(errors('2026-03-10', '2026-03-14'), { to: 'No puede ser posterior a hoy' });
  assert.deepEqual(errors('', ''), { from: 'Elige la fecha inicial', to: 'Elige la fecha final' });
  assert.deepEqual(errors('0002-03-01', '2026-03-13'), { from: 'Escribe una fecha válida' });
});
