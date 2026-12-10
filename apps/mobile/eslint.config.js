// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*'],
  },
  {
    rules: {
      // Screens load data in effects and set state after an await. The React Compiler rule
      // can't see the await through a callback, so it flags these; keep it visible as a warning.
      'react-hooks/set-state-in-effect': 'warn',
    },
  },
]);
