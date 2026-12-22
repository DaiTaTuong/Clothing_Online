import { defineConfig } from 'vitest/config';

export default defineConfig({
  esbuild: {
    jsx: 'automatic',
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['frontend/src/**/*.test.{js,jsx}'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      reportsDirectory: 'docs/tuan-15/evidence/tests/fe-coverage',
      include: [
        'frontend/src/app/api.js',
        'frontend/src/components/ui/index.jsx',
        'frontend/src/features/fitting-room/jobs.js',
        'frontend/src/features/shop/Account.jsx',
        'shared/contracts/index.mjs',
      ],
      exclude: ['**/*.test.{js,jsx}'],
    },
  },
});
