import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      reporter: ['text', 'text-summary', 'lcov', 'json-summary'],
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.spec.ts'],
      thresholds: {
        autoUpdate: (atual) => Math.floor(atual),
        statements: 63,
        branches: 54,
        functions: 64,
        lines: 63,
      },
    },
  },
});
