const { defineConfig } = require('eslint/config');
const expo = require('eslint-config-expo/flat');
module.exports = defineConfig([expo, {
  // Loading data in an effect is the pattern here; every setState comes after an await.
  rules: { 'react-hooks/set-state-in-effect': 'off' },
}, { ignores: ['dist*/*', 'node_modules/*', 'android/*', 'ios/*'] }]);
