import { describe, expect, it } from 'vitest';
import { startDueNotices, type ScheduleDueNotices } from './start-due-notices.js';

const recorder = () => {
  const warnings: string[] = [];
  const logger = { info: () => undefined, warn: (message: string) => void warnings.push(message), error: () => undefined };
  const scheduled: string[] = [];
  const schedule: ScheduleDueNotices = ({ webUrl }) => {
    scheduled.push(webUrl);
    return () => undefined;
  };
  return { warnings, logger: logger as unknown as Parameters<typeof startDueNotices>[1], scheduled, schedule };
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
});
