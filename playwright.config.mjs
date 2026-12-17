import { defineConfig, devices } from '@playwright/test';

// Gegen die veröffentlichte App testen: BASE_URL=https://.../ npm run test:e2e
const BASE_URL = process.env.BASE_URL;
const PROXY = process.env.HTTPS_PROXY || process.env.https_proxy;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 180000,
  expect: { timeout: 15000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: BASE_URL || 'http://localhost:4173/',
    ...(BASE_URL && PROXY ? { proxy: { server: PROXY }, ignoreHTTPSErrors: true } : {}),
    channel: 'chrome',
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    acceptDownloads: true,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'iPhone', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium', channel: 'chrome' } },
  ],
  webServer: BASE_URL ? undefined : { command: 'node tests/server.mjs 4173', url: 'http://localhost:4173', reuseExistingServer: true },
});
