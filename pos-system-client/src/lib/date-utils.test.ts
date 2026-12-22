import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { formatBusinessDateTime } from './date-utils';

const originalTimeZone = process.env.TZ;
afterEach(() => {
  process.env.TZ = originalTimeZone;
});

const NINE_PM_BOGOTA = '2026-12-21T02:00:00.000Z';

for (const timeZone of ['America/Bogota', 'UTC', 'Asia/Tokyo', 'Pacific/Honolulu']) {
  test(`un hecho de las 9:00 p. m. en Colombia muestra el día 20 con el navegador en ${timeZone}`, () => {
    process.env.TZ = timeZone;

    assert.equal(formatBusinessDateTime(NINE_PM_BOGOTA, 'numericDay'), '20/12/2026');
    assert.equal(formatBusinessDateTime(new Date(NINE_PM_BOGOTA), 'shortDay'), '20 de dic de 2026');
    assert.equal(formatBusinessDateTime(NINE_PM_BOGOTA, 'time'), '9:00 p. m.');
    assert.equal(formatBusinessDateTime(NINE_PM_BOGOTA, 'numericDateTime'), '20/12/2026, 9:00 p. m.');
    assert.equal(formatBusinessDateTime(NINE_PM_BOGOTA, 'longDateTime'), '20 de diciembre de 2026 a las 9:00 p. m.');
    assert.equal(formatBusinessDateTime(NINE_PM_BOGOTA, 'shortDateTime'), '20/12/26, 9:00 p. m.');
  });

  test(`una fecha sin hora muestra el mismo día con el navegador en ${timeZone}`, () => {
    process.env.TZ = timeZone;

    assert.equal(formatBusinessDateTime('2026-12-20', 'longDay'), '20 de diciembre de 2026');
    assert.equal(formatBusinessDateTime('2026-12-20', 'numericDay'), '20/12/2026');
    assert.equal(formatBusinessDateTime('2026-12-20', 'numericDateTime'), '20/12/2026');
  });
}

test('un valor vacío o inválido muestra una raya', () => {
  assert.equal(formatBusinessDateTime(null, 'numericDay'), '—');
  assert.equal(formatBusinessDateTime(undefined, 'time'), '—');
  assert.equal(formatBusinessDateTime('no es fecha', 'time'), '—');
});
