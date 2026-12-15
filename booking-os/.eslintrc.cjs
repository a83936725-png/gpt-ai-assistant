// 預約成交中樞是不經打包的瀏覽器腳本；不套用 bot 的 airbnb/node 規則。
module.exports = {
  root: true,
  env: { browser: true, es2022: true },
  parserOptions: { ecmaVersion: 'latest', sourceType: 'script' },
  globals: { BK: 'writable', BKDemo: 'writable', module: 'readonly' },
  rules: {},
  overrides: [
    { files: ['tests/**/*.test.js'], parserOptions: { sourceType: 'module' }, env: { node: true, jest: true, browser: false } },
  ],
};
