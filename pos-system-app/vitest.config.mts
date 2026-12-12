import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const stub = (name: string) => fileURLToPath(new URL(`./test/stubs/${name}.ts`, import.meta.url));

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
    server: { deps: { inline: ['@better-auth/expo'] } },
  },
});
