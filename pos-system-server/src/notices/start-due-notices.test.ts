import { describe, expect, it } from 'vitest';
import { startDueNotices, type ScheduleDueNotices } from './start-due-notices.js';

const recorder = () => {
  const warnings: string[] = [];
  const logger = { info: () => undefined, warn: (message: string) => void warnings.push(message), error: () => undefined };
  const scheduled: string[] = [];
  const limits: number[] = [];
  const schedule: ScheduleDueNotices = ({ webUrl, dailyLimit }) => {
    scheduled.push(webUrl);
    limits.push(dailyLimit);
    return () => undefined;
  };
  return { warnings, logger: logger as unknown as Parameters<typeof startDueNotices>[1], scheduled, limits, schedule };
};

describe('arranque del Aviso de vencimientos', () => {
  it('sin llave de Resend no programa la tarea y lo avisa', () => {
    const { warnings, logger, scheduled, schedule } = recorder();
    startDueNotices({ WEB_URL: 'https://pos.ejemplo.test' }, logger, schedule);
    startDueNotices({ WEB_URL: 'https://pos.ejemplo.test', RESEND_API_KEY: '  ' }, logger, schedule);
    expect(scheduled).toEqual([]);
    expect(warnings).toEqual([
      'Avisos por correo: falta RESEND_API_KEY. No se envía ningún correo',
      'Avisos por correo: falta RESEND_API_KEY. No se envía ningún correo',
    ]);
  });

  it('con la llave programa la tarea con la web de los enlaces', () => {
    const { warnings, logger, scheduled, schedule } = recorder();
    startDueNotices({ WEB_URL: 'https://pos.ejemplo.test', RESEND_API_KEY: 're_prueba' }, logger, schedule);
    expect(scheduled).toEqual(['https://pos.ejemplo.test']);
    expect(warnings).toEqual([]);
  });

  it('el tope de correos al día es 80 y se cambia con EMAIL_DAILY_LIMIT', () => {
    const { logger, limits, schedule } = recorder();
    const env = { WEB_URL: 'https://pos.ejemplo.test', RESEND_API_KEY: 're_prueba' };
    startDueNotices(env, logger, schedule);
    startDueNotices({ ...env, EMAIL_DAILY_LIMIT: 5 }, logger, schedule);
    expect(limits).toEqual([80, 5]);
  });
});
