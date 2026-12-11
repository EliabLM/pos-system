import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Applies to every test, but only the web-API parity tests (#359) import the
    // web's code: the API's own code never uses `@/`, so the alias changes nothing else.
    alias: [{ find: /^@\//, replacement: fileURLToPath(new URL('../pos-system-client/src/', import.meta.url)) }],
  },
  test: {
    environment: 'node',
    globals: false,
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/server.ts', 'src/generated/**'],
      thresholds: {
        // Thresholds apply to the use-case ring (see node-clean-architecture).
        // Tighten as modules land in Fase 2+.
        lines: 60,
        statements: 60,
      },
    },
  },
});
