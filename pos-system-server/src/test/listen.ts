import type { AddressInfo } from 'node:net';
import type { Express } from 'express';

/** The app on a free port, for what talks real HTTP to it. */
export async function listen(app: Express) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, close: () => new Promise((resolve) => server.close(resolve)) };
}
