import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node', env: { TZ: 'UTC' } },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      // server-only 在測試環境不需要阻擋
      'server-only': path.resolve(__dirname, 'tests/unit/stubs/server-only.ts'),
    },
  },
});
