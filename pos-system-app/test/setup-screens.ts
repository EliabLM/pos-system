import { jest } from '@jest/globals';

jest.mock('expo-secure-store', () =>
  jest.requireActual<typeof import('./stubs/fake-api')>('./stubs/fake-api').memoryStorage(),
);

const holder = globalThis as unknown as { fakeFetch?: typeof fetch };
globalThis.fetch = (input, init) => {
  if (!holder.fakeFetch) throw new Error('Sin API simulada: llama a serveWith() en la prueba');
  return holder.fakeFetch(input, init);
};
