import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

const useLocalChrome =
  !process.env.CI && existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: 'http://localhost:3100',
    ...(useLocalChrome ? { channel: 'chrome' } : {}),
    trace: 'on-first-retry',
  },
  webServer: [
    {
      command:
        'PORT=8100 OPS_AGENT_MODE=demo DEMO_STREAM_DELAY_MS=5 REQUIRE_AUTH=true AGENT_LOCAL_TOKEN=e2e-token node apps/agent/dist/server.js',
      url: 'http://localhost:8100/health',
      reuseExistingServer: !process.env.CI,
      timeout: 15_000,
    },
    {
      command:
        'PORT=3100 AGENT_URL=http://localhost:8100 AGENT_AUTH_MODE=dev AGENT_LOCAL_TOKEN=e2e-token node apps/web/dist-bff/server.js',
      url: 'http://localhost:3100/health',
      reuseExistingServer: !process.env.CI,
      timeout: 15_000,
    },
  ],
});
