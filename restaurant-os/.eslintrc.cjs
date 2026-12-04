// 餐廳營運中樞是不經打包的瀏覽器腳本；不套用 bot 的 airbnb/node 規則。
module.exports = {
  root: true,
  env: { browser: true, es2022: true },
  parserOptions: { ecmaVersion: 'latest', sourceType: 'script' },
  globals: { OS: 'writable' },
  rules: {},
  overrides: [
    { files: ['tests/**/*.cjs'], env: { node: true, browser: false } },
  ],
};
