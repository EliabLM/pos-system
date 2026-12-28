import { describe, expect, it } from 'vitest';
import {
  collectionLinkOf,
  collectionMessageOf,
  collectionPhoneOf,
  collectionRepeatWarning,
  collectionScheduleWarning,
  colombianHolidays,
} from '@pos/core/collection-message';

const at = (local: string) => new Date(`${local}-05:00`);

describe('cobrar por WhatsApp: el celular', () => {
  it.each([
    ['3004821937', '573004821937'],
    ['300 482 1937', '573004821937'],
    ['+57 300-482-1937', '573004821937'],
    ['(300) 482.1937', '573004821937'],
    ['573004821937', '573004821937'],
    ['0057 300 482 1937', '573004821937'],
  ])('%s lleva el indicativo 57, sin espacios ni signos', (phone, expected) => {
    expect(collectionPhoneOf(phone)).toBe(expected);
  });

  it.each([null, undefined, '', '   ', '30048219', '30048219371', '6012345678', '1234567890', '+1 300 482 1937', 'llamar a Marta'])(
    '%s no es un celular colombiano válido',
    (phone) => {
      expect(collectionPhoneOf(phone)).toBeNull();
    },
  );
});

describe('cobrar por WhatsApp: los festivos de Colombia', () => {
  const list = (year: number) => [...colombianHolidays(year).keys()];

  it('2026, con los lunes de la ley Emiliani y la Semana Santa', () => {
    expect(list(2026)).toEqual([
      '2026-01-01',
      '2026-01-12',
      '2026-03-23',
      '2026-04-02',
      '2026-04-03',
      '2026-05-01',
      '2026-05-18',
      '2026-06-08',
      '2026-06-15',
      '2026-06-29',
      '2026-07-20',
      '2026-08-07',
      '2026-08-17',
      '2026-10-12',
      '2026-11-02',
      '2026-11-16',
      '2026-12-08',
      '2026-12-25',
    ]);
  });

  it('2027', () => {
    expect(list(2027)).toEqual([
      '2027-01-01',
      '2027-01-11',
      '2027-03-22',
      '2027-03-25',
      '2027-03-26',
      '2027-05-01',
      '2027-05-10',
      '2027-05-31',
      '2027-06-07',
      '2027-07-05',
      '2027-07-20',
      '2027-08-07',
      '2027-08-16',
      '2027-10-18',
      '2027-11-01',
      '2027-11-15',
      '2027-12-08',
      '2027-12-25',
    ]);
  });
});

describe('cobrar por WhatsApp: el horario de la Ley 2300 de 2023', () => {
  it('un lunes a media mañana no advierte', () => {
    expect(collectionScheduleWarning(at('2026-12-28T10:00'))).toBeNull();
  });

  it.each([
    ['2026-12-28T07:00', false],
    ['2026-12-28T18:59', false],
    ['2026-12-28T06:59', true],
    ['2026-12-28T19:00', true],
    ['2026-12-25T10:00', true],
    ['2026-12-26T08:00', false],
    ['2026-12-26T14:59', false],
    ['2026-12-26T07:59', true],
    ['2026-12-26T15:00', true],
  ])('%s, advertir: %s', (local, warns) => {
    expect(collectionScheduleWarning(at(local)) !== null).toBe(warns);
  });

  it('un sábado en la tarde advierte con la hora y el horario', () => {
    expect(collectionScheduleWarning(at('2026-12-26T16:20'))).toEqual({
      kind: 'OUT_OF_HOURS',
      title: 'Es sábado, 4:20 p. m.',
      detail:
        'La ley de cobranza (Ley 2300 de 2023) permite cobrar de lunes a viernes de 7:00 a. m. a 7:00 p. m. y los sábados de 8:00 a. m. a 3:00 p. m. Puedes abrirlo y enviarlo más tarde.',
    });
  });

  it('un lunes antes de las 7 de la mañana dice el día y la hora', () => {
    expect(collectionScheduleWarning(at('2026-12-28T06:05'))?.title).toBe('Es lunes, 6:05 a. m.');
  });

  it('un domingo advierte aunque sea mediodía', () => {
    expect(collectionScheduleWarning(at('2026-12-27T12:00'))).toEqual({
      kind: 'SUNDAY',
      title: 'Hoy es domingo.',
      detail: 'La ley de cobranza no permite cobrar domingos ni festivos. Puedes abrirlo y enviarlo el próximo día hábil.',
    });
  });

  it('un festivo advierte con su fecha, un viernes a mediodía', () => {
    expect(collectionScheduleWarning(at('2027-01-01T12:00'))).toEqual({
      kind: 'HOLIDAY',
      title: 'Hoy es festivo (1 de enero).',
      detail: 'La ley de cobranza no permite cobrar domingos ni festivos. Puedes abrirlo y enviarlo el próximo día hábil.',
    });
  });

  it('el festivo se cuenta con el día de Colombia, no el de UTC', () => {
    expect(collectionScheduleWarning(new Date('2027-01-01T04:30:00.000Z'))?.kind).toBe('OUT_OF_HOURS');
    expect(collectionScheduleWarning(new Date('2027-01-02T03:30:00.000Z'))?.kind).toBe('HOLIDAY');
  });
});

describe('cobrar por WhatsApp: un segundo mensaje el mismo día', () => {
  it('dice a qué hora y quién lo abrió', () => {
    expect(collectionRepeatWarning({ firstName: 'Marta', openedAt: at('2026-12-28T09:40'), openedBy: 'Luisa' })).toEqual({
      kind: 'ALREADY_OPENED',
      title: 'Hoy ya se abrió un mensaje para Marta.',
      detail: 'A las 9:40 a. m. (Luisa). La ley permite cobrar una vez al día.',
    });
  });

  it('a las 12 y a la 1 de la tarde usa p. m.', () => {
    expect(collectionRepeatWarning({ firstName: 'Ana', openedAt: at('2026-12-28T12:05'), openedBy: 'Luis' }).detail).toBe(
      'A las 12:05 p. m. (Luis). La ley permite cobrar una vez al día.',
    );
    expect(collectionRepeatWarning({ firstName: 'Ana', openedAt: at('2026-12-28T13:00'), openedBy: 'Luis' }).detail).toBe(
      'A las 1:00 p. m. (Luis). La ley permite cobrar una vez al día.',
    );
  });
});

describe('cobrar por WhatsApp: el mensaje', () => {
  const base = { business: 'Variedades Doña Luisa', firstName: 'Marta' };

  it('con algo vencido dice el saldo y desde cuándo', () => {
    expect(
      collectionMessageOf({ ...base, balance: 250_000, overdue: 80_000, overdueSince: '2026-12-12', nextDue: '2027-01-02' }),
    ).toBe('Hola, Marta. Le escribimos de Variedades Doña Luisa. Tiene un saldo de $250.000; $80.000 están vencidos desde el 12 de diciembre.');
  });

  it('con lo del administrador, solo su parte', () => {
    expect(
      collectionMessageOf({ ...base, balance: 130_000, overdue: 80_000, overdueSince: '2026-12-12', nextDue: '2027-01-20' }),
    ).toBe('Hola, Marta. Le escribimos de Variedades Doña Luisa. Tiene un saldo de $130.000; $80.000 están vencidos desde el 12 de diciembre.');
  });

  it('sin nada vencido dice cuándo vence el próximo pago', () => {
    expect(
      collectionMessageOf({ ...base, balance: 170_000, overdue: 0, overdueSince: null, nextDue: '2027-01-02' }),
    ).toBe('Hola, Marta. Le escribimos de Variedades Doña Luisa. Tiene un saldo de $170.000; el próximo pago vence el 2 de enero.');
  });

  it('sin vencimientos solo dice el saldo', () => {
    expect(collectionMessageOf({ ...base, balance: 1_250_000, overdue: 0, overdueSince: null, nextDue: null })).toBe(
      'Hola, Marta. Le escribimos de Variedades Doña Luisa. Tiene un saldo de $1.250.000.',
    );
  });

  it('el enlace abre WhatsApp con el celular y el texto codificado', () => {
    expect(collectionLinkOf('573004821937', 'Hola, Marta. Tiene $80.000 & más')).toBe(
      'https://wa.me/573004821937?text=Hola%2C%20Marta.%20Tiene%20%2480.000%20%26%20m%C3%A1s',
    );
  });
});
