import { jest } from '@jest/globals';

// The phone's secure store, in memory, shared by the whole test file.
jest.mock('expo-secure-store', () =>
  jest.requireActual<typeof import('./stubs/fake-api')>('./stubs/fake-api').memoryStorage(),
);

/** Every request goes to the fake API the test installed with `serveWith()`. */
const holder = globalThis as unknown as { fakeFetch?: typeof fetch };
globalThis.fetch = (input, init) => {
  if (!holder.fakeFetch) throw new Error('Sin API simulada: llama a serveWith() en la prueba');
  return holder.fakeFetch(input, init);
};
