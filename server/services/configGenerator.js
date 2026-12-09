/**
 * configGenerator.js
 *
 * Generates a Playwright config for exactly ONE (testFile, browser, device)
 * execution. The framework now runs executions one at a time (a queue),
 * so each Playwright process only ever needs a single project + single
 * test file — this removes the ambiguity that caused duplicate/incorrectly
 * matched results under the old "one big multi-project config" model.
 *
 * NOTE ON BROWSER MAPPING (bug fix):
 * The previous version of this file mapped every browser name
 * (Chrome/Firefox/Safari/Edge) to Playwright's `chromium` engine, so
 * selecting "Firefox" or "Safari" silently ran Chromium instead. This
 * version mirrors the (correct) mapping already used in utils/devices.ts.
 */

const path = require('path');
const fs = require('fs');
const sectionDetector = require('./sectionDetector');

// ─── Browser Engine → Playwright engine mapping ───

const BROWSER_MAP = {
  'Chromium': { browserName: 'chromium' },
  'Firefox':  { browserName: 'firefox' },
  'WebKit':   { browserName: 'webkit' },
  // Fallbacks for legacy/backwards compatibility
  'Chrome':   { browserName: 'chromium' },
  'Safari':   { browserName: 'webkit' },
  'Edge':     { browserName: 'chromium' },
};

// ─── Platform → viewport / Playwright device mapping ───

const DEVICE_MAP = {
  'Desktop': {
    type: 'desktop',
    viewport: { width: 1920, height: 1080 },
    resolution: '1920x1080',
  },
  'Android': {
    type: 'mobile',
    playwrightDevice: 'Pixel 5',
    resolution: '393x851',
  },
  'iOS': {
    type: 'mobile',
    playwrightDevice: 'iPhone 14',
    resolution: '390x844',
  },
  // Fallback for legacy requests
  'iPhone 14': {
    type: 'mobile',
    playwrightDevice: 'iPhone 14',
    resolution: '390x844',
  },
};

// A Contact Us challenge plus the portal round-trip needs more than the dashboard's
// 60s default; the reCAPTCHA extension usually clears a grid in well under a minute.
const CONTACT_US_MIN_TEST_TIMEOUT = 180_000;

/**
 * Build the Playwright config source for a single execution.
 *
 * @param {Object} options
 * @param {string} options.testFile - Spec filename relative to configured test directory
 * @param {string} options.browser - One of BROWSER_MAP keys
 * @param {string} options.device - One of DEVICE_MAP keys
 * @param {number} options.retries - Max retries for this execution
 * @param {boolean} options.headless - Headless mode (also exported as PLAYWRIGHT_HEADLESS;
 *   the browser itself is launched by the baseTest context fixture so the reCAPTCHA
 *   extension can be side-loaded, which requires a persistent context)
 * @param {Object} [options.timeouts] - Configurable timeouts (testTimeout, actionTimeout, navigationTimeout, assertionTimeout)
 * @param {string[]|string} [options.disabledSections] - List of section names whose test blocks should be skipped
 * @param {string[]|string} [options.enabledSections] - List of section names that are enabled
 * @returns {string} Config file source
 */
/**
 * A spec file name is interpolated into generated config source, so it must not be able
 * to close the string literal / inject extra config keys. Only plain file names (optionally
 * with a relative sub-directory) are accepted; traversal and quote/backtick characters are not.
 */
const SAFE_SPEC_FILE = /^[A-Za-z0-9][A-Za-z0-9 ._\/-]*$/;

function assertSafeSpecFile(testFile) {
  const normalized = String(testFile).trim().replace(/\\/g, '/');
  if (!normalized || !SAFE_SPEC_FILE.test(normalized) || normalized.includes('..')) {
    throw new Error(`Invalid test file name: ${JSON.stringify(String(testFile))}`);
  }
  return normalized;
}

function clampRetries(value) {
  const parsed = parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.min(10, parsed);
}

function generateSingleExecutionConfig({ testFile, browser, device, retries, headless, timeouts, disabledSections, enabledSections, contactUs = false }) {
  const browserCfg = BROWSER_MAP[browser];
  const deviceCfg = DEVICE_MAP[device];

  if (!browserCfg) throw new Error(`Unknown browser: ${browser}`);
  if (!deviceCfg) throw new Error(`Unknown device: ${device}`);
  if (!testFile) throw new Error('testFile is required');

  // Reject anything that could break out of the generated string literals below.
  const safeTestFile = assertSafeSpecFile(testFile);
  const safeRetries = clampRetries(retries);

  const configuredTestTimeout = typeof timeouts?.testTimeout === 'number' && timeouts.testTimeout > 0 ? timeouts.testTimeout : 300000;
  const testTimeout = contactUs ? Math.max(configuredTestTimeout, CONTACT_US_MIN_TEST_TIMEOUT) : configuredTestTimeout;
  const actionTimeout = typeof timeouts?.actionTimeout === 'number' && timeouts.actionTimeout > 0 ? timeouts.actionTimeout : 15000;
  const navigationTimeout = typeof timeouts?.navigationTimeout === 'number' && timeouts.navigationTimeout > 0 ? timeouts.navigationTimeout : 30000;
  const assertionTimeout = typeof timeouts?.assertionTimeout === 'number' && timeouts.assertionTimeout > 0 ? timeouts.assertionTimeout : 15000;

  const projectName = `${device}-${browser}`;
  const testDir = process.env.TEST_DIR || './tests/spec';
  const normalizedTestDir = testDir.replace(/\\/g, '/').replace(/'/g, '');
  const normalizedTestFile = safeTestFile;

  // Compute Playwright grepInvert patterns for test blocks in disabled sections
  let grepInvertCode = '';
  if (disabledSections && (Array.isArray(disabledSections) ? disabledSections.length > 0 : !!disabledSections)) {
    const patterns = sectionDetector.getGrepInvertPatterns(testFile, disabledSections);
    if (patterns && patterns.length > 0) {
      grepInvertCode = `\n  grepInvert: [${patterns.map((p) => `/${p}/i`).join(', ')}],`;
    }
  }

  const useLines = [];
  if (deviceCfg.playwrightDevice) {
    useLines.push(`...devices['${deviceCfg.playwrightDevice}'],`);
  } else if (deviceCfg.viewport) {
    useLines.push(`viewport: { width: ${deviceCfg.viewport.width}, height: ${deviceCfg.viewport.height} },`);
  }
  useLines.push(`browserName: '${browserCfg.browserName}',`);
  useLines.push(`actionTimeout: ${actionTimeout},`);
  useLines.push(`navigationTimeout: ${navigationTimeout},`);
  useLines.push(`screenshot: { mode: 'only-on-failure', fullPage: true },`);

  return `/**
 * Auto-generated single-execution Playwright config
 * Created: ${new Date().toISOString()}
 * File: ${testFile}
 * Project: ${projectName}
 */

import { defineConfig, devices } from '@playwright/test';
import * as fs from 'fs';

if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync('/ms-playwright')) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = '/ms-playwright';
}

export default defineConfig({
  testDir: '${normalizedTestDir}',
  testMatch: '**/${normalizedTestFile}',${grepInvertCode}
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: ${safeRetries},
  workers: 1,
  reporter: 'list',
  timeout: ${testTimeout},
  expect: {
    timeout: ${assertionTimeout},
  },
  projects: [
    {
      name: '${projectName}',
      use: {
        ${useLines.join('\n        ')}
      },
    },
  ],
});
`;
}

/**
 * Write a generated config string to a uniquely-named temp file so that
 * sequential (or, in theory, overlapping) executions never collide on
 * the same config path.
 */
function writeConfig(configStr, filename) {
  const configPath = path.join(process.cwd(), filename);
  fs.writeFileSync(configPath, configStr, 'utf8');
  return configPath;
}

function cleanupConfig(configPath) {
  try {
    if (configPath && fs.existsSync(configPath)) {
      fs.unlinkSync(configPath);
    }
  } catch (err) {
    console.error('[configGenerator] Cleanup failed:', err.message);
  }
}

module.exports = {
  BROWSER_MAP,
  DEVICE_MAP,
  generateSingleExecutionConfig,
  writeConfig,
  cleanupConfig,
};