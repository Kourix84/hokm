import { defineConfig } from '@playwright/test';

/** End-to-end checks run against the production build in the installed Google Chrome. */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  workers: 3,
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4173',
    channel: 'chrome',
    viewport: { width: 1366, height: 768 },
    launchOptions: { args: ['--ignore-gpu-blocklist', '--enable-gpu'] },
    screenshot: 'only-on-failure',
  },
  webServer: { command: 'npm run preview -- --port 4173 --strictPort', port: 4173, reuseExistingServer: true },
});
