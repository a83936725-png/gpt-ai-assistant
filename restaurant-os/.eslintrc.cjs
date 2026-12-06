// 餐廳營運中樞是不經打包的瀏覽器腳本；不套用 bot 的 airbnb/node 規則。
module.exports = {
  root: true,
  env: { browser: true, es2022: true },
  parserOptions: { ecmaVersion: 'latest', sourceType: 'script' },
  globals: { OS: 'writable' },
  rules: {},
  overrides: [
    { files: ['tests/**/*.cjs', 'anim/**/*.cjs'], env: { node: true, browser: false } },
    // 伺服器的 API 測試（jest）是 Node 跑的 ES module
    { files: ['tests/**/*.test.js'], parserOptions: { sourceType: 'module' }, env: { node: true, jest: true, browser: false } },
  ],
};
