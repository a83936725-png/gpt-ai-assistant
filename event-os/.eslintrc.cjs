// 活動企劃營運系統是不經打包的瀏覽器腳本；不套用 bot 的 airbnb/node 規則。
module.exports = {
  root: true,
  env: { browser: true, es2022: true },
  parserOptions: { ecmaVersion: 'latest', sourceType: 'script' },
  globals: { EOS: 'writable' },
  rules: {},
  overrides: [
    { files: ['tests/**/*.cjs'], env: { node: true, browser: false } },
    // 規則與伺服器 API 的測試（jest）是 Node 跑的 ES module
    { files: ['tests/**/*.test.js'], parserOptions: { sourceType: 'module' }, env: { node: true, jest: true, browser: false } },
  ],
};
