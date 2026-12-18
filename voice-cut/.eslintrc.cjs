// 語音剪輯是不經打包的瀏覽器 ES module，沿用專案的 airbnb 規則，只改成瀏覽器環境。
module.exports = {
  env: { browser: true, es2022: true, node: false },
  parserOptions: { ecmaVersion: 'latest', sourceType: 'module' },
  rules: {
    'no-restricted-syntax': 'off',
    'no-plusplus': 'off',
    'no-bitwise': 'off',
    'no-mixed-operators': 'off',
    'no-nested-ternary': 'off',
    'no-alert': 'off',
    'max-classes-per-file': 'off',
    'class-methods-use-this': 'off',
    'object-curly-newline': 'off',
    'import/prefer-default-export': 'off',
    'no-await-in-loop': 'off',
    'no-continue': 'off',
    'no-use-before-define': ['error', { functions: false }],
  },
  overrides: [
    { files: ['tests/**/*.js'], env: { node: true, jest: true, browser: false } },
    // Playwright 腳本：page.evaluate 裡面跑在瀏覽器；playwright 是環境裡預先裝好的，不在 package.json
    { files: ['tests/**/*.cjs'], env: { node: true, browser: true }, parserOptions: { sourceType: 'script' }, rules: { 'import/no-unresolved': 'off', 'prefer-destructuring': 'off', 'no-console': 'off' } },
    // 背景執行緒（Web Worker）裡全域物件就叫 self
    { files: ['js/*-worker.js'], env: { worker: true, browser: false }, rules: { 'no-restricted-globals': 'off' } },
  ],
};
