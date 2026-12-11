import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Only the web-API parity tests (#359) reach the web's code, with its `@/` paths.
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
