// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    // eslint-plugin-react 7.37 (bundled by eslint-config-expo) crashes on
    // eslint 10 while auto-detecting the React version. Declaring it skips
    // that code path. Remove once the plugin supports eslint 10.
    settings: { react: { version: require('react/package.json').version } },
  },
  {
    ignores: ['dist/*', '.expo/*', '.expo-shared/*'],
  },
]);
