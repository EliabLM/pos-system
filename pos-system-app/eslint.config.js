// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const { commentPolicy } = require('../scripts/lint/no-comments.mjs');

const typescriptParser = expoConfig.find(({ files }) => files?.includes('**/*.ts')).languageOptions.parser;

module.exports = defineConfig([
  expoConfig,
  {
    // eslint-plugin-react 7.37 (bundled by eslint-config-expo) crashes on
    // eslint 10 while auto-detecting the React version. Declaring it skips
    // that code path. Remove once the plugin supports eslint 10.
    settings: { react: { version: require('react/package.json').version } },
  },
  commentPolicy(),
  {
    files: ['**/*.mts', '**/*.cts'],
    languageOptions: { parser: typescriptParser },
  },
  {
    ignores: ['dist/*', '.expo/*', '.expo-shared/*', 'android/*', 'ios/*', 'expo-env.d.ts'],
  },
]);
