const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const { commentPolicy } = require('../scripts/lint/no-comments.mjs');
const { rereadPolicy } = require('../scripts/lint/reread.mjs');

const typescriptParser = expoConfig.find(({ files }) => files?.includes('**/*.ts')).languageOptions.parser;

module.exports = defineConfig([
  expoConfig,
  {
    settings: { react: { version: require('react/package.json').version } },
  },
  commentPolicy(),
  rereadPolicy(),
  {
    files: ['**/*.mts', '**/*.cts'],
    languageOptions: { parser: typescriptParser },
  },
  {
    ignores: ['dist/*', '.expo/*', '.expo-shared/*', 'android/*', 'ios/*', 'expo-env.d.ts'],
  },
]);
