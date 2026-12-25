import { createApp } from './app.js';
import { env } from './config/env.js';
import type { Server } from 'node:http';
import { pino } from 'pino';
import { scheduleDueNotices } from './notices/due-notice-job.js';
import { emailSenderFromEnv } from './notices/resend.js';

function startDueNotices(): () => void {
  const logger = pino({ level: env.LOG_LEVEL });
  const sender = emailSenderFromEnv(env);
  if (!sender) {
    logger.warn('Avisos por correo: falta RESEND_API_KEY. No se envía ningún correo');
    return () => undefined;
  }
  return scheduleDueNotices({ sender, webUrl: env.WEB_URL, logger });
}

function start(): Server {
  const app = createApp();
  const server = app.listen(env.PORT, () => {
    // eslint-disable-next-line no-console -- startup banner only
    console.log(`pos-system-server listening on :${env.PORT} (${env.NODE_ENV})`);
  });

  const stopDueNotices = startDueNotices();

  const shutdown = (signal: string) => {
    stopDueNotices();
    // eslint-disable-next-line no-console
    console.log(`${signal} received, closing server…`);
    server.close(() => {
      // eslint-disable-next-line no-console
      console.log('Server closed.');
      process.exit(0);
    });
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  return server;
}

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  start();
}
