/**
 * playwright.config.ts
 *
 * Default Playwright configuration.
 * Used when running `npx playwright test` directly from CLI.
 *
 * NOTE: When running from the Web Dashboard, a temporary
 * config (.temp-run-config.mjs) is generated dynamically
 * with only the selected browsers/devices/tests.
 *
 * This file is kept for manual/debug usage.
 */

import { defineConfig, devices } from '@playwright/test';
import * as fs from 'fs';

// Ensure browser cache path is set if running in container environment
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync('/ms-playwright')) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = '/ms-playwright';
}

const isLinux = process.platform === 'linux';

const getContainerLaunchArgs = () => {
  if (isLinux) {
    return ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu'];
  }
  return [];
};

export default defineConfig({
  testDir: './tests/spec',

  // Match all spec files
  testMatch: '**/*.spec.{ts,js}',

  // Run all tests in parallel
  fullyParallel: true,

  // Don't allow test.only in CI
  forbidOnly: !!process.env.CI,

  // Retry failed tests once (default 1; the runner passes its own value per session)
  retries: 1,

  // Auto-detect workers based on CPU cores
  workers: process.env.CI ? 1 : undefined,

  // Use list reporter for clean console output
  reporter: 'list',

  // Global timeout per test (2 minutes default for multi-stage direct URL verifications)
  timeout: 120_000,

  // Expect assertions timeout (15 seconds)
  expect: {
    timeout: 15_000,
  },

  // Global action & navigation timeouts
  use: {
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    screenshot: { mode: 'only-on-failure', fullPage: true },
    trace: 'retain-on-failure',
    // Sit like a real person: an ordinary Chrome UA, no `webdriver` marker, and a
    // realistic viewport/centre-click pattern. reCAPTCHA issues a token for a normal
    // browser profile and only serves challenges for automation profiles.
    userAgent:
      process.env.PLAYWRIGHT_USER_AGENT ||
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    locale: 'en-US',
    // A normal viewport matches the profile Google scores as a person sitting at a desk.
    viewport: { width: 1920, height: 1080 },
  },

  // Don't fail on unhandled console errors (visa sites are noisy)
  ignoreHTTPSErrors: true,

  // Projects: all browser × device combinations
  projects: [
    // ─── Desktop ───
    {
      name: 'Desktop-Chromium',
      use: {
        viewport: { width: 1920, height: 1080 },
        browserName: 'chromium',
        // The browser is launched by the baseTest context fixture (a persistent bundled
        // Chromium with the reCAPTCHA solver extension), so no channel/launchOptions here.
      },
    },
    {
      name: 'Desktop-Chrome',
      use: {
        viewport: { width: 1920, height: 1080 },
        browserName: 'chromium',
        launchOptions: {
          args: getContainerLaunchArgs(),
        },
      },
    },
    {
      name: 'Desktop-Firefox',
      use: {
        viewport: { width: 1920, height: 1080 },
        browserName: 'firefox',
        launchOptions: {
          args: getContainerLaunchArgs(),
        },
      },
    },
    {
      name: 'Desktop-Safari',
      use: {
        viewport: { width: 1920, height: 1080 },
        browserName: 'webkit',
        launchOptions: {
          args: getContainerLaunchArgs(),
        },
      },
    },
    {
      name: 'Desktop-Edge',
      use: {
        viewport: { width: 1920, height: 1080 },
        browserName: 'chromium',
        launchOptions: {
          args: getContainerLaunchArgs(),
        },
      },
    },

    // ─── iPhone 14 ───
    {
      name: 'iPhone 14-Chrome',
      use: {
        ...devices['iPhone 14'],
        browserName: 'chromium',
        launchOptions: {
          args: getContainerLaunchArgs(),
        },
      },
    },
    {
      name: 'iPhone 14-Firefox',
      use: {
        ...devices['iPhone 14'],
        browserName: 'firefox',
        launchOptions: {
          args: getContainerLaunchArgs(),
        },
      },
    },
    {
      name: 'iPhone 14-Safari',
      use: {
        ...devices['iPhone 14'],
        browserName: 'webkit',
        launchOptions: {
          args: getContainerLaunchArgs(),
        },
      },
    },
    {
      name: 'iPhone 14-Edge',
      use: {
        ...devices['iPhone 14'],
        browserName: 'chromium',
        launchOptions: {
          args: getContainerLaunchArgs(),
        },
      },
    },

    // ─── Android (Pixel 5) ───
    {
      name: 'Android-Chrome',
      use: {
        ...devices['Pixel 5'],
        browserName: 'chromium',
        launchOptions: {
          args: getContainerLaunchArgs(),
        },
      },
    },
    {
      name: 'Android-Firefox',
      use: {
        ...devices['Pixel 5'],
        browserName: 'firefox',
        launchOptions: {
          args: getContainerLaunchArgs(),
        },
      },
    },
    {
      name: 'Android-Safari',
      use: {
        ...devices['Pixel 5'],
        browserName: 'webkit',
        launchOptions: {
          args: getContainerLaunchArgs(),
        },
      },
    },
    {
      name: 'Android-Edge',
      use: {
        ...devices['Pixel 5'],
        browserName: 'chromium',
        launchOptions: {
          args: getContainerLaunchArgs(),
        },
      },
    },
  ],
});