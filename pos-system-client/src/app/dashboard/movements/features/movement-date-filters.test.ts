import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { movementDateFilters } from './movement-date-filters';

const originalTimeZone = process.env.TZ;
afterEach(() => {
  process.env.TZ = originalTimeZone;
});

for (const timeZone of ['America/Bogota', 'UTC', 'Asia/Tokyo']) {
  test(`«Desde» y «Hasta» el mismo día cubren ese día de Colombia con el navegador en ${timeZone}`, () => {
    process.env.TZ = timeZone;
    const { dateFrom, dateTo } = movementDateFilters('2026-12-20', '2026-12-20');

    assert.equal(dateFrom?.toISOString(), '2026-12-20T05:00:00.000Z');
    assert.equal(dateTo?.toISOString(), '2026-12-21T04:59:59.999Z');
  });
}

test('sin fechas no filtra, y una sola filtra solo ese extremo', () => {
  assert.deepEqual(movementDateFilters('', ''), {});
  assert.deepEqual(Object.keys(movementDateFilters('2026-12-20', '')), ['dateFrom']);
  assert.deepEqual(Object.keys(movementDateFilters('', '2026-12-20')), ['dateTo']);
});

test('un año de más de cuatro cifras a medio escribir no rompe la pantalla', () => {
  assert.deepEqual(movementDateFilters('202600-12-20', '202600-12-20'), {});
});
