import { after, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import {
  environmentManager,
  focusManager,
  onlineManager,
  QueryClient,
  QueryObserver,
} from '@tanstack/react-query';
import { liveQuery, updatedAgo } from './refresh';

// TanStack skips refetch intervals on the server; these tests stand for the browser.
environmentManager.setIsServer(() => false);
after(() => environmentManager.setIsServer(() => typeof window === 'undefined'));

const settle = () => new Promise((resolve) => setImmediate(resolve));

/** Mounts a live query with the app defaults and counts the requests it makes. */
const watch = async (t: TestContext) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  focusManager.setFocused(true);
  onlineManager.setOnline(true);

  // Same default as app/providers: focus refetch is off unless a query turns it on.
  const client = new QueryClient({
    defaultOptions: { queries: { refetchOnWindowFocus: false } },
  });
  client.mount();
  let requests = 0;
  const observer = new QueryObserver(client, {
    queryKey: ['live'],
    queryFn: async () => ++requests,
    ...liveQuery('dashboard'),
  });
  const unsubscribe = observer.subscribe(() => {});
  t.after(() => {
    unsubscribe();
    client.unmount();
    client.clear();
    focusManager.setFocused(undefined);
  });
  await settle();

  return {
    requests: () => requests,
    wait: async (ms: number) => {
      t.mock.timers.tick(ms);
      await settle();
    },
  };
};

test('el dashboard vuelve a pedir los datos a los 30 segundos', async (t) => {
  const query = await watch(t);
  await query.wait(29_000);
  assert.equal(query.requests(), 1);
  await query.wait(1_000);
  assert.equal(query.requests(), 2);
});

test('al volver a la pestaña se ponen al día sin esperar el intervalo', async (t) => {
  const query = await watch(t);
  focusManager.setFocused(false);
  await query.wait(1_000);
  focusManager.setFocused(true);
  await settle();
  assert.equal(query.requests(), 2);
});

test('al recuperar internet se ponen al día sin esperar el intervalo', async (t) => {
  const query = await watch(t);
  onlineManager.setOnline(false);
  await query.wait(1_000);
  onlineManager.setOnline(true);
  await settle();
  assert.equal(query.requests(), 2);
});

test('con la pestaña en segundo plano no se hacen peticiones', async (t) => {
  const query = await watch(t);
  focusManager.setFocused(false);
  for (let elapsed = 0; elapsed < 5; elapsed++) await query.wait(30_000);
  assert.equal(query.requests(), 1);
});

test('la antigüedad de los datos se dice en segundos', () => {
  assert.equal(updatedAgo(1_000_000, 1_012_900), 'Actualizado hace 12 s');
});

// Only reachable after a long spell offline or with the tab in the background.
test('pasado un minuto se dice en minutos y pasada una hora en horas', () => {
  assert.equal(updatedAgo(0, 59_999), 'Actualizado hace 59 s');
  assert.equal(updatedAgo(0, 60_000), 'Actualizado hace 1 min');
  assert.equal(updatedAgo(0, 3_600_000), 'Actualizado hace 1 h');
});

test('un reloj atrasado respecto al dato nunca da tiempos negativos', () => {
  assert.equal(updatedAgo(5_000, 4_000), 'Actualizado hace 0 s');
});
