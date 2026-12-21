const expoPreset = require('jest-expo/jest-preset');

/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  testTimeout: 30000,
  workerIdleMemoryLimit: '1GB',
  transform: { '\\.mjs$': expoPreset.transform['\\.[jt]sx?$'] },
  testMatch: ['<rootDir>/src/**/*.test.tsx'],
  setupFilesAfterEnv: ['<rootDir>/test/setup-screens.ts'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^@pos/api-client$': '<rootDir>/../packages/api-client/dist/index.js',
  },
  transformIgnorePatterns: [
    'node_modules/(?!(\\.pnpm/[^/]+/node_modules/)?((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@pos/.*|openapi-fetch|better-auth|@better-auth/.*|@better-fetch/.*|nanostores|jose|zod|defu|uncrypto|standard-navigation))',
  ],
};
