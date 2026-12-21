import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chartCohort, cohortColumns } from './cohorts';

const MONTHS = [
  '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12',
  '2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06', '2027-07', '2027-08', '2027-09', '2027-10', '2027-11', '2027-12',
];

const cohort = (first: number, rates: number[]) => ({
  cohortMonth: MONTHS[first],
  retentionByMonth: Array.from({ length: 13 }, (_, month) => ({
    month,
    calendarMonth: MONTHS[first + month],
    retentionRate: rates[month] ?? 0,
  })),
});

const newestFirst = [
  cohort(11, [100]),
  cohort(10, [100, 45]),
  cohort(9, [100, 57, 43]),
  cohort(8, [100, 64, 50, 41]),
  cohort(7, [100, 68, 58, 47, 47]),
  cohort(6, [100, 72, 0, 55, 51, 48]),
  cohort(5, [100, 80, 70, 60, 50, 40, 30]),
];

test('la gráfica sigue la cohorte con más meses entre las 6 de la tabla', () => {
  const chart = chartCohort(newestFirst, '2026-12');
  assert.equal(chart?.cohortMonth, '2026-07');
  assert.deepEqual(
    chart?.months.map((month) => month.retentionRate),
    [100, 72, 0, 55, 51, 48],
  );
});

test('la gráfica no dibuja meses que aún no pasan', () => {
  const chart = chartCohort([cohort(11, [100]), cohort(10, [100, 45])], '2026-12');
  assert.equal(chart?.cohortMonth, '2026-11');
  assert.deepEqual(
    chart?.months.map((month) => month.calendarMonth),
    ['2026-11', '2026-12'],
  );
});

test('sin cohortes no hay gráfica', () => {
  assert.equal(chartCohort([], '2026-12'), undefined);
});

test('en la tabla un mes que aún no pasa no tiene cifra', () => {
  assert.deepEqual(
    cohortColumns(cohort(10, [100, 45]), '2026-12').map((column) => column.retentionRate),
    [100, 45, null, null, null, null],
  );
});

test('en la tabla un mes ya transcurrido sin compras sigue en 0', () => {
  assert.deepEqual(
    cohortColumns(cohort(9, [100]), '2026-12').map((column) => column.retentionRate),
    [100, 0, 0, null, null, null],
  );
});
