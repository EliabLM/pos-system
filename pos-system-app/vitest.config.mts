import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const stub = (name: string) => fileURLToPath(new URL(`./test/stubs/${name}.ts`, import.meta.url));

// Logic tests run in Node: only the native modules that the session code reaches
// (through @better-auth/expo) are replaced.
export default defineConfig({
  resolve: {
    alias: {
      'react-native': stub('react-native'),
      'expo-constants': stub('expo-constants'),
      'expo-linking': stub('expo-linking'),
      'expo-network': stub('expo-network'),
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
    // Inlined so that the aliases also apply to its imports.
    server: { deps: { inline: ['@better-auth/expo'] } },
  },
});
