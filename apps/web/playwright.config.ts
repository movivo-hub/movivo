import { defineConfig, devices } from '@playwright/test';

const PORT = 3000;
const baseURL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : [['list']],
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'node e2e/mock-dashboard-api.mjs',
      url: 'http://127.0.0.1:3101/api/v1/health',
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      command: 'pnpm run serve:e2e',
      url: baseURL,
      env: {
        MOVIVO_API_URL: 'http://127.0.0.1:3101/api/v1',
        NEXT_PUBLIC_API_URL: 'http://127.0.0.1:3101/api/v1',
      },
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
    },
  ],
});
