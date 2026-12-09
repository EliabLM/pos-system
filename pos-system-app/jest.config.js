// Screen tests (`*.test.tsx`) with React Native Testing Library. The logic
// tests (`*.test.ts`) stay on vitest, in Node.
const expoPreset = require('jest-expo/jest-preset');

/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  // Better Auth ships `.mjs`: compiled like the rest of the code.
  transform: { '\\.mjs$': expoPreset.transform['\\.[jt]sx?$'] },
  testMatch: ['<rootDir>/src/**/*.test.tsx'],
  setupFilesAfterEnv: ['<rootDir>/test/setup-screens.ts'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    // Only an `import` entry: jest resolves with `require`.
    '^@pos/api-client$': '<rootDir>/../packages/api-client/dist/index.js',
  },
  // pnpm keeps packages under node_modules/.pnpm: the ESM ones are transformed too.
  transformIgnorePatterns: [
    'node_modules/(?!(\\.pnpm/[^/]+/node_modules/)?((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@pos/.*|openapi-fetch|better-auth|@better-auth/.*|@better-fetch/.*|nanostores|jose|zod|defu|uncrypto|standard-navigation))',
  ],
};
