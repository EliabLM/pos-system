import { describe, expect, it } from 'vitest';

import { dayLabel, monthGrid, monthLabel, periodDays, periodLabel, presetDays, rangeLabel, rangeProblem, readRange, todayKey } from './report-range';

const label = (from: string, to: string) => rangeLabel({ from, to });

describe('días de Colombia', () => {
  it('a las 10:30 p. m. de Colombia sigue siendo el mismo día aunque en UTC ya sea mañana', () => {
    expect(todayKey(new Date('2026-12-21T03:30:00Z'))).toBe('2026-12-20');
    expect(todayKey(new Date('2026-12-21T05:00:00Z'))).toBe('2026-12-21');
  });
});

describe('filtros rápidos', () => {
  it('terminan hoy, salvo Mes pasado, que va completo', () => {
    expect(presetDays('today', '2026-12-20')).toEqual({ from: '2026-12-20', to: '2026-12-20' });
    expect(presetDays('week', '2026-12-20')).toEqual({ from: '2026-12-14', to: '2026-12-20' });
    expect(presetDays('month', '2026-12-20')).toEqual({ from: '2026-12-01', to: '2026-12-20' });
    expect(presetDays('last-month', '2026-12-20')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
  });

  it('cruzan el año y febrero bisiesto', () => {
    expect(presetDays('week', '2027-01-03')).toEqual({ from: '2026-12-28', to: '2027-01-03' });
    expect(presetDays('last-month', '2027-01-15')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(presetDays('last-month', '2028-03-01')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  });
});

describe('los 12 meses de Retención', () => {
  it('empiezan el mismo día del año pasado, como en la web', () => {
    expect(periodDays({ lastMonths: 12 }, '2026-12-20')).toEqual({ from: '2025-12-20', to: '2026-12-20' });
    expect(periodDays({ lastMonths: 12 }, '2028-02-29')).toEqual({ from: '2027-02-28', to: '2028-02-29' });
  });

  it('un mes de cohorte se escribe corto y con su año', () => {
    expect(monthLabel('2026-07')).toBe('jul 2026');
  });
});

describe('cómo se lee un rango', () => {
  it('no repite el mes ni el año cuando son los mismos', () => {
    expect(label('2026-12-20', '2026-12-20')).toBe('20 dic 2026');
    expect(label('2026-12-01', '2026-12-20')).toBe('1 – 20 dic 2026');
    expect(label('2026-11-28', '2026-12-03')).toBe('28 nov – 3 dic 2026');
    expect(label('2025-12-28', '2026-01-03')).toBe('28 dic 2025 – 3 ene 2026');
    expect(dayLabel('2026-12-05')).toBe('5 dic 2026');
  });

  it('en el botón va sin el año, salvo que lo cruce', () => {
    expect(readRange({ from: '2026-12-01', to: '2026-12-15' }, ' al ')).toBe('1 al 15 dic');
    expect(readRange({ from: '2026-12-15', to: '2026-12-15' }, ' al ')).toBe('15 dic');
    expect(readRange({ from: '2025-12-28', to: '2026-01-03' }, ' al ')).toBe('28 dic 2025 al 3 ene 2026');
  });
});

describe('rango escogido a mano', () => {
  it('acepta hasta los 366 días que lee la API', () => {
    expect(rangeProblem({ from: '2025-12-19', to: '2026-12-20' })).toBeNull();
    expect(rangeProblem({ from: '2025-12-18', to: '2026-12-20' })).toMatch(/366 días/);
  });

  it('el calendario empieza en lunes y completa las semanas', () => {
    const december = monthGrid('2026-12');
    expect(december[0]).toBe('2026-11-30');
    expect(december).toContain('2026-12-31');
    expect(december.at(-1)).toBe('2027-01-03');
    expect(december.length % 7).toBe(0);
    expect(monthGrid('2027-02')).toHaveLength(28);
  });
});

describe('la etiqueta de cada periodo de una tendencia', () => {
  const month = { from: '2026-12-01', to: '2026-12-20' };

  it('por día hasta 8 días', () => {
    expect(periodLabel('2026-12-15', { from: '2026-12-13', to: '2026-12-20' })).toBe('15 dic');
  });

  it('por semana recortada a las fechas escogidas hasta 61 días', () => {
    expect(periodLabel('2026-11-30', month)).toBe('1–6 dic');
    expect(periodLabel('2026-12-14', month)).toBe('14–20 dic');
    expect(periodLabel('2026-11-30', { from: '2026-11-01', to: '2026-12-20' })).toBe('30 nov–6 dic');
  });

  it('por mes hasta 366 días, con el año si el rango cambia de año', () => {
    expect(periodLabel('2026-10-01', { from: '2026-09-01', to: '2026-12-20' })).toBe('oct');
    expect(periodLabel('2026-01-01', { from: '2025-12-01', to: '2026-03-01' })).toBe('ene 2026');
  });

  it('por año con 367 días', () => {
    expect(periodLabel('2026-01-01', { from: '2025-12-20', to: '2026-12-21' })).toBe('2026');
  });
});
