import os from 'node:os';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env['E2E_PORT'] ?? 3100);
const baseURL = `http://127.0.0.1:${port}`;
// A fresh database per run, so the first-run setup test always starts from an empty instance.
const dataDir = path.join(os.tmpdir(), `open-timing-e2e-${Date.now()}`);
process.env['OT_E2E_DATA_DIR'] = dataDir;

/**
 * Browser end-to-end tests. They run against the built API (which serves `apps/web/dist`), so
 * `npm run build` and `npx playwright install chromium` are prerequisites (see CONTRIBUTING.md).
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['github'], ['list']] : 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  globalTeardown: './e2e/global-teardown.ts',
  webServer: {
    command: 'node apps/api/dist/main.js',
    url: `${baseURL}/health`,
    reuseExistingServer: !process.env['CI'],
    timeout: 120_000,
    env: {
      HOST: '127.0.0.1',
      PORT: String(port),
      DATA_DIR: dataDir,
      PUBLIC_URL: baseURL,
      LOG_LEVEL: 'warn',
      // A fake commit for the footer, so the E2E tests can assert the commit link.
      REVISION: 'e2e0123456789abcdef0123456789abcdef0123',
    },
  },
});
