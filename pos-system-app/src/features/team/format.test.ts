import { describe, expect, it } from 'vitest';

import { lastAccessOf } from './format';

const NOW = new Date('2026-12-21T15:00:00.000Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('último acceso', () => {
  it.each([
    [null, 'Nunca entró'],
    [ago(20_000), 'Último acceso ahora'],
    [ago(MINUTE), 'Último acceso hace 1 minuto'],
    [ago(45 * MINUTE), 'Último acceso hace 45 minutos'],
    [ago(2 * HOUR), 'Último acceso hace 2 horas'],
    [ago(DAY), 'Último acceso hace 1 día'],
    [ago(5 * DAY), 'Último acceso hace 5 días'],
    [ago(21 * DAY), 'Último acceso hace 3 semanas'],
    [ago(45 * DAY), 'Último acceso hace 1 mes'],
    [ago(200 * DAY), 'Último acceso hace 6 meses'],
    [ago(362 * DAY), 'Último acceso hace 12 meses'],
    [ago(800 * DAY), 'Último acceso hace 2 años'],
  ])('%s se lee «%s»', (lastLoginAt, expected) => {
    expect(lastAccessOf(lastLoginAt, NOW)).toBe(expected);
  });
});
