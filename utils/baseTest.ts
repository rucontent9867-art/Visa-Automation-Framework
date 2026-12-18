/**
 * baseTest.ts
 *
 * Extended Playwright test fixture.
 * Provides:
 *   - Automatic screenshot capture on test end (pass or fail)
 *   - Payment URL capture (page.url() on pass)
 *   - Result JSON written to .temp-results/ for report generation
 *   - Captcha helper re-exported for convenience
 *
 * Each Playwright worker is a separate process, so module-level
 * variables are isolated per worker — no concurrency issues.
 */

import {
  test as base,
  expect,
  chromium,
  firefox,
  webkit,
  Browser,
  BrowserContext,
  Page,
  TestInfo,
} from '@playwright/test';
import { waitForCaptcha } from './captcha/captchaHelper';
import { waitForPageLoad, WaitForPageLoadOptions } from './pageLoad';
import { submitContactUsForm } from './contactUs';
import {
  captureScreenshot as rawCaptureScreenshot,
  setSpecKey,
  captureDom,
  getCapturedScreenshots,
  clearCapturedScreenshots,
  waitForCaptchaToClear,
} from './screenshot';
import {
  setupUrlTracker,
  trackUrl,
  recordCustomUrl,
  getTrackedUrls,
  getCapturedUrls,
  clearTrackedUrls,
  TrackedUrlRecord,
} from './urlTracker';
import {
  verifyDirectUrls,
  extractOrderId,
  drainVerificationResults,
  VerificationRecord,
  DirectUrlVerificationOptions,
  DirectUrlVerificationResult,
} from './directUrlVerifier';
import {
  registerPortalLogin,
  getRegisteredPortalLogin,
  performPortalLogin,
  PortalLoginConfig,
  PortalAuthMode,
  PortalLoginExecutionResult,
} from './portalLogin';
import {
  registerPopupCheck,
  recordPopupTarget,
  recordPopupCredentials,
  recordStageUrlFromCapture,
  clearCapturedPopupContext,
  runPopupCredentialVerification,
  verifySinglePopupTarget,
  PopupCheckConfig,
  PopupCheckSummary,
  PopupTargetResult,
  PopupTargetKind,
} from './popupCredentialVerifier';
import path from 'path';
import fs from 'fs';
import os from 'os';

export async function captureScreenshot(
  page: Page,
  screenshotName: string,
  specKeyOverride?: string
): Promise<string | null> {
  try {
    if (page && !page.isClosed()) {
      recordStageUrlFromCapture(screenshotName, page.url());
    }
  } catch {
    /* best-effort stage URL tracking */
  }
  return rawCaptureScreenshot(page, screenshotName, specKeyOverride);
}

export {
  captureScreenshot as capturescreenshot,
  setSpecKey,
  setSpecKey as setSpecKeyFn,

  verifyDirectUrls,
  extractOrderId,
  trackUrl,
  recordCustomUrl,
  getTrackedUrls,
  getCapturedUrls,
  clearTrackedUrls,
  setupUrlTracker,
  registerPortalLogin,
  registerPopupCheck,
  recordPopupTarget,
  recordPopupCredentials,
  verifySinglePopupTarget,
  runPopupCredentialVerification,
};
export type {
  TrackedUrlRecord,
  DirectUrlVerificationOptions,
  DirectUrlVerificationResult,
  PortalLoginConfig,
  PortalAuthMode,
  PopupCheckConfig,
  PopupCheckSummary,
  PopupTargetResult,
  PopupTargetKind,
};

// ─── Result data structure ───

export interface TestResultData {
  testScript: string;
  testName: string;
  device: string;
  deviceType: string;
  browser: string;
  viewport: string;
  status: 'PASS' | 'FAIL' | 'RETRY_PASS' | 'SKIPPED';
  retries: number;
  duration: number;
  paymentUrl: string;
  capturedUrls: string[];
  urlHistory: TrackedUrlRecord[];
  screenshotPath: string;
  screenshots: string[];
  failureUrl: string;
  failureDomPath: string;
  contactUsEnabled: boolean;
  contactUsStatus: string;
  contactUsScreenshot: string;
  contactUsReason: string;
  visaStatusUrl: string;
  visaStatusScreenshot: string;
  completePartiallyUrl: string;
  completePartiallyScreenshot: string;
  directUrlVerifications: VerificationRecord[];
  testOnLogin?: boolean;
  loginAuthMode?: string;
  loginStatus?: 'PASS' | 'FAIL' | 'SKIPPED';
  loginError?: string;
  popupCheckEnabled?: boolean;
  popupCheckStatus?: 'PASS' | 'FAIL' | 'SKIPPED';
  popupCheckReason?: string;
  popupCheckResults?: PopupTargetResult[];
  error: string;
  failedStep: string;
  startTime: string;
  endTime: string;
}

// ─── Fixture types ───

function getFallbackTimestamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = now.getFullYear();
  const mm = pad(now.getMonth() + 1);
  const dd = pad(now.getDate());
  const hh = pad(now.getHours());
  const min = pad(now.getMinutes());
  const ss = pad(now.getSeconds());
  return `${yyyy}-${mm}-${dd}_${hh}-${min}-${ss}`;
}

export function getUploadFile(): string {
  const uploadCandidates = [
    path.resolve(process.cwd(), 'tests', 'assets', '10kb.jpg'),
    path.resolve(process.cwd(), 'debug-chromium-desktop.png'),
  ];
  return uploadCandidates.find(c => fs.existsSync(c)) || uploadCandidates[0];
}

type SharedLoggedInSession = {
  context: BrowserContext;
  loginAttempted: boolean;
  loginResult: PortalLoginExecutionResult | null;
};

type MyWorkerFixtures = {
  _sharedLoggedInSession: SharedLoggedInSession | null;
};

type MyFixtures = {
  page: Page;
  /** Re-exported captcha helper for convenient import */
  waitForCaptcha: typeof waitForCaptcha;
  /** Wait until the page is fully loaded (non-throwing) */
  waitForPageLoad: (options?: WaitForPageLoadOptions) => Promise<void>;
  getUploadFile: typeof getUploadFile;
  /** Utility method to track / label URL changes explicitly in spec */
  trackUrl: (customLabel?: string) => Promise<string>;
  /** Utility to record an arbitrary custom URL */
  recordUrl: (url: string, customLabel?: string) => void;
  /** Utility to get full URL change history for this test */
  getTrackedUrls: () => TrackedUrlRecord[];
};

// ─── Chromium profile with the reCAPTCHA solver extension ───

/**
 * Google reCAPTCHA is cleared by the free "Free AI ReCaptcha Solver" extension, which is
 * shipped unpacked in extensions/free-ai-recaptcha (restore with `npm run captcha:extension`).
 *
 * Extensions only load through a persistent context AND only in the Chromium build bundled
 * with Playwright - branded Chrome ignores --load-extension from Chrome 137 on.
 */
const CAPTCHA_EXTENSION_DIR =
  process.env.CAPTCHA_EXTENSION_DIR || path.resolve(process.cwd(), 'extensions', 'free-ai-recaptcha');

const REAL_CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// ─── Extend test ───

function findHeadlessShellExecutable(): string | null {
  const explicit = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  if (explicit && fs.existsSync(explicit)) return explicit;

  const direct = '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';
  if (fs.existsSync(direct)) return direct;

  const cacheRoot = process.env.PLAYWRIGHT_BROWSERS_PATH || '/ms-playwright';
  try {
    if (fs.existsSync(cacheRoot)) {
      const entries = fs.readdirSync(cacheRoot).filter((d) => d.startsWith('chromium_headless_shell-')).sort().reverse();
      for (const dir of entries) {
        const candidate = path.join(cacheRoot, dir, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  } catch {
    /* ignore lookup failure and let Playwright report the missing browser */
  }
  return null;
}

async function launchExecutionContext(workerInfo: any): Promise<{
  context: BrowserContext;
  cleanup: () => Promise<void>;
}> {
  const projectUse = (workerInfo.project?.use || {}) as Record<string, any>;
  const projectName = workerInfo.project?.name || '';
  const targetBrowserName = (projectUse.browserName || 'chromium') as 'chromium' | 'firefox' | 'webkit';
  const isMobileDevice = Boolean(projectUse.isMobile) || /iphone|ipad|android|ios|pixel|mobile/i.test(projectName);
  const isDesktopChromium = targetBrowserName === 'chromium' && !isMobileDevice;

  const linuxSandboxArgs = process.platform === 'linux'
    ? ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
    : [];

  let hasFullChromium = false;
  try {
    const defaultBin = chromium.executablePath();
    hasFullChromium = Boolean(defaultBin && fs.existsSync(defaultBin));
  } catch {
    hasFullChromium = false;
  }
  const headlessShell = hasFullChromium ? null : findHeadlessShellExecutable();

  if (isDesktopChromium) {
    // One profile per execution (the dashboard passes the spec key); worker index alone is
    // not enough because every dashboard execution runs in its own process.
    const hasExplicitProfileId = Boolean(process.env.PLAYWRIGHT_PROFILE_ID);
    const profileId = process.env.PLAYWRIGHT_PROFILE_ID || `w${workerInfo.workerIndex}`;
    const userDataDir = path.resolve(process.cwd(), '.auth', `chrome-profile-${profileId}`);
    fs.mkdirSync(userDataDir, { recursive: true });

    const hasExtensionDir = fs.existsSync(path.join(CAPTCHA_EXTENSION_DIR, 'manifest.json'));
    const useExtension = hasFullChromium && hasExtensionDir;

    const launchArgs = [
      ...linuxSandboxArgs,
      ...(useExtension
        ? [
            `--disable-extensions-except=${CAPTCHA_EXTENSION_DIR}`,
            `--load-extension=${CAPTCHA_EXTENSION_DIR}`,
          ]
        : []),
      // navigator.webdriver === true is reCAPTCHA's strongest bot signal.
      '--disable-blink-features=AutomationControlled',
    ];

    const context = await chromium.launchPersistentContext(userDataDir, {
      ...(headlessShell
        ? { executablePath: headlessShell, headless: true }
        : { channel: 'chromium', headless: process.env.PLAYWRIGHT_HEADLESS === 'true' }),
      viewport: projectUse.viewport || { width: 1920, height: 1080 },
      locale: projectUse.locale || 'en-US',
      // Deterministic rendering for visual comparison: no reduced-motion animations and a
      // fixed light colour scheme, so captures do not depend on OS preferences.
      reducedMotion: 'reduce',
      colorScheme: 'light',
      ignoreHTTPSErrors: projectUse.ignoreHTTPSErrors ?? true,
      userAgent: projectUse.userAgent || process.env.PLAYWRIGHT_USER_AGENT || REAL_CHROME_UA,
      args: launchArgs,
    });

    return {
      context,
      cleanup: async () => {
        await context.close().catch(() => {});
        if (hasExplicitProfileId) {
          fs.rmSync(userDataDir, { recursive: true, force: true });
        }
      },
    };
  }

  // Non-Desktop-Chromium projects (Firefox, WebKit, Android, iOS):
  // Launch the requested browser engine with genuine device emulation options.
  const browserType = targetBrowserName === 'firefox' ? firefox : targetBrowserName === 'webkit' ? webkit : chromium;
  let launchedBrowser: Browser;

  if (targetBrowserName === 'chromium') {
    launchedBrowser = await browserType.launch({
      ...(headlessShell
        ? { executablePath: headlessShell, headless: true }
        : { headless: process.env.PLAYWRIGHT_HEADLESS === 'true' }),
      args: [...linuxSandboxArgs, '--disable-blink-features=AutomationControlled'],
    });
  } else {
    launchedBrowser = await browserType.launch({
      headless: process.env.PLAYWRIGHT_HEADLESS === 'true',
    });
  }

  const contextOptions: Parameters<Browser['newContext']>[0] = {
    viewport: projectUse.viewport || { width: 1920, height: 1080 },
    locale: projectUse.locale || 'en-US',
    reducedMotion: 'reduce',
    colorScheme: 'light',
    ignoreHTTPSErrors: projectUse.ignoreHTTPSErrors ?? true,
  };
  if (projectUse.userAgent) contextOptions.userAgent = projectUse.userAgent;
  if (typeof projectUse.deviceScaleFactor === 'number') contextOptions.deviceScaleFactor = projectUse.deviceScaleFactor;
  if (typeof projectUse.hasTouch === 'boolean') contextOptions.hasTouch = projectUse.hasTouch;
  // Playwright's Firefox engine does not support the `isMobile` context option.
  if (typeof projectUse.isMobile === 'boolean' && targetBrowserName !== 'firefox') {
    contextOptions.isMobile = projectUse.isMobile;
  }

  const context: BrowserContext = await launchedBrowser.newContext(contextOptions);
  return {
    context,
    cleanup: async () => {
      await context.close().catch(() => {});
      await launchedBrowser.close().catch(() => {});
    },
  };
}

export const test = base.extend<MyFixtures, MyWorkerFixtures>({
  _sharedLoggedInSession: [
    async ({}, use, workerInfo) => {
      if (process.env.TEST_ON_LOGIN !== 'true') {
        await use(null);
        return;
      }

      const { context, cleanup } = await launchExecutionContext(workerInfo);
      // Keep at least one blank keeper page open in persistent Chromium so closing
      // an individual test's tab never terminates the shared browser context.
      let keeperPage: Page | null = null;
      if (context.pages().length === 0) {
        keeperPage = await context.newPage().catch(() => null);
      }

      const session: SharedLoggedInSession = {
        context,
        loginAttempted: false,
        loginResult: null,
      };

      try {
        await use(session);
      } finally {
        if (keeperPage && !keeperPage.isClosed()) {
          await keeperPage.close().catch(() => {});
        }
        await cleanup();
      }
    },
    { scope: 'worker' },
  ],
  context: async ({ _sharedLoggedInSession }, use, workerInfo) => {
    if (_sharedLoggedInSession) {
      await use(_sharedLoggedInSession.context);
      return;
    }

    const { context, cleanup } = await launchExecutionContext(workerInfo);
    try {
      await use(context);
    } finally {
      await cleanup();
    }
  },
  page: async ({ page }, use) => {
    // Automatically setup URL tracker to capture all navigations & redirects
    setupUrlTracker(page);

    // Configurable timeouts passed from Dashboard execution session
    const envActionTimeout = process.env.PLAYWRIGHT_ACTION_TIMEOUT ? parseInt(process.env.PLAYWRIGHT_ACTION_TIMEOUT, 10) : NaN;
    const envNavTimeout = process.env.PLAYWRIGHT_NAVIGATION_TIMEOUT ? parseInt(process.env.PLAYWRIGHT_NAVIGATION_TIMEOUT, 10) : NaN;

    const actionTimeout = (!isNaN(envActionTimeout) && envActionTimeout > 0) ? envActionTimeout : 15_000;
    const navTimeout = (!isNaN(envNavTimeout) && envNavTimeout > 0) ? envNavTimeout : 30_000;

    page.setDefaultTimeout(actionTimeout); // Configurable wait for all actions (click, fill, select, locator waits)
    page.setDefaultNavigationTimeout(navTimeout); // Configurable wait for page navigations and redirects
    await use(page);
  },
  waitForCaptcha: async ({}, use) => {
    await use(waitForCaptcha);
  },
  waitForPageLoad: async ({ page }, use) => {
    await use((options?: WaitForPageLoadOptions) => waitForPageLoad(page, options));
  },
  getUploadFile: async ({}, use) => {
    await use(getUploadFile);
  },
  trackUrl: async ({ page }, use) => {
    await use((customLabel?: string) => trackUrl(page, customLabel));
  },
  recordUrl: async ({ page }, use) => {
    await use((url: string, customLabel?: string) => recordCustomUrl(page, url, customLabel));
  },
  getTrackedUrls: async ({ page }, use) => {
    await use(() => getTrackedUrls(page));
  },
});

// Re-export expect for convenience
export { expect };

// ─── BeforeEach: Auto-skip disabled sections + run one-time portal login when Test on Login is enabled ───
test.beforeEach(async ({ page, _sharedLoggedInSession }, testInfo: TestInfo) => {
  // Direct CLI runs do not get CURRENT_SPEC_KEY from the dashboard runner, which used to
  // file verifier screenshots under screenshots/<timestamp>/general/. Derive it here so
  // evidence always lands under the spec's own folder. Store on the Page via a WeakMap so
  // concurrent tests in the same worker never overwrite each other's spec key.
  let specKey = process.env.CURRENT_SPEC_KEY || '';
  if (testInfo.file) {
    specKey = path
      .basename(testInfo.file)
      .replace(/\.(spec|test)\.(ts|js)$/i, '');
    process.env.CURRENT_SPEC_KEY = specKey;
    try {
      setSpecKey(page, specKey);
    } catch {
      /* ignore */
    }
  }

  clearCapturedScreenshots();
  drainVerificationResults();
  clearTrackedUrls(page);
  clearCapturedPopupContext();
  delete process.env.PAYMENT_PAGE_URL;
  delete process.env.VISA_STATUS_PAGE_URL;
  delete process.env.VISA_STATUS_SCREENSHOT;
  delete process.env.COMPLETE_PARTIALLY_URL;
  delete process.env.COMPLETE_PARTIALLY_SCREENSHOT;

  const disabledSectionsEnv = process.env.DISABLED_SECTIONS;
  if (disabledSectionsEnv) {
    const disabledList = disabledSectionsEnv
      .split('|||')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (disabledList.length > 0) {
      const fullTitle = (Array.isArray(testInfo.titlePath) && testInfo.titlePath.length > 0
        ? testInfo.titlePath.join(' ')
        : (testInfo.title || '')
      ).toLowerCase();

      const matchesDisabledSection = (titleText: string, disabled: string): boolean => {
        if (!disabled) return false;
        if (titleText.includes(disabled)) return true;
        if (/contact/.test(disabled)) return /\b(contact\s*(us|form)|inquiry|enquiry)\b/i.test(titleText);
        if (/status/.test(disabled)) return /\b(status|track\s*application|complete\s*partially)\b/i.test(titleText);
        if (/watch/.test(disabled)) return /\b(watch\s*page|comment\s*on\s*(the\s*)?video|submitwatchpagecomment)\b/i.test(titleText);
        if (/application/.test(disabled)) return /\b(application|apply|submission|registration|general\s*details|document\s*upload)\b/i.test(titleText);
        return false;
      };

      for (const disabled of disabledList) {
        if (matchesDisabledSection(fullTitle, disabled)) {
          test.skip(true, `Test block skipped because section "${disabled}" is disabled`);
          return;
        }
      }
    }
  }

  // Logged-In Mode ("Test on Login"): authenticate ONCE per worker and share that context
  // across Application Flow, Status Check, and Contact Us.
  if (process.env.TEST_ON_LOGIN === 'true' && _sharedLoggedInSession) {
    const registration = getRegisteredPortalLogin(specKey);
    if (!registration) {
      _sharedLoggedInSession.loginAttempted = true;
      _sharedLoggedInSession.loginResult = {
        status: 'SKIPPED',
        authMode: (process.env.PORTAL_AUTH_MODE as PortalAuthMode) || 'credentials',
        error: 'Login is not set up for this website yet',
        failureScreenshotPath: 'N/A',
        failureDomPath: 'N/A',
        failureUrl: 'N/A',
        sessionStorageOrigins: {},
      };
      test.skip(true, 'Login is not set up for this website yet');
      return;
    }

    const runScopeId = (process.env.PLAYWRIGHT_EXECUTION_ID || `ppid-${process.ppid}`).replace(/[^A-Za-z0-9_-]/g, '-');
    const safeKeyForMarker = (specKey || 'portal').replace(/[^A-Za-z0-9._-]/g, '-');
    const loginFailMarkerPath = path.join(os.tmpdir(), `pw-login-fail-${runScopeId}-${safeKeyForMarker}.json`);

    if (!_sharedLoggedInSession.loginAttempted && fs.existsSync(loginFailMarkerPath)) {
      try {
        const cachedFail = JSON.parse(fs.readFileSync(loginFailMarkerPath, 'utf8'));
        if (cachedFail && cachedFail.status === 'FAIL') {
          _sharedLoggedInSession.loginAttempted = true;
          _sharedLoggedInSession.loginResult = cachedFail;
        }
      } catch {
        /* ignore unreadable marker */
      }
    }

    if (!_sharedLoggedInSession.loginAttempted) {
      const projectName = testInfo.project.name || 'Desktop-Chromium';
      const lastHyphen = projectName.lastIndexOf('-');
      const device = lastHyphen > 0 ? projectName.substring(0, lastHyphen) : projectName;
      const browser = lastHyphen > 0 ? projectName.substring(lastHyphen + 1) : 'Chromium';

      _sharedLoggedInSession.loginAttempted = true;
      _sharedLoggedInSession.loginResult = await performPortalLogin(
        _sharedLoggedInSession.context,
        registration,
        {
          specKey: specKey || 'portal',
          device,
          browser,
        }
      );

      if (_sharedLoggedInSession.loginResult?.status === 'FAIL') {
        try {
          fs.writeFileSync(loginFailMarkerPath, JSON.stringify(_sharedLoggedInSession.loginResult), 'utf8');
        } catch {
          /* best-effort fail-fast marker */
        }
      }
    }

    if (_sharedLoggedInSession.loginResult?.status === 'FAIL') {
      throw new Error(`Portal login failed: ${_sharedLoggedInSession.loginResult.error || 'Authentication unsuccessful'}`);
    }
  }
});

// ─── AfterEach: Capture results ───

test.afterEach(async ({ page, _sharedLoggedInSession }, testInfo: TestInfo) => {
  // Extract device and browser from project name
  // Project name format: "Desktop-Chrome", "iPhone 14-Safari", etc.
  const projectName = testInfo.project.name || 'Unknown-Unknown';
  const lastHyphen = projectName.lastIndexOf('-');
  const device = lastHyphen > 0 ? projectName.substring(0, lastHyphen) : projectName;
  const browser = lastHyphen > 0 ? projectName.substring(lastHyphen + 1) : 'Unknown';

  const scriptName = path.basename(testInfo.file || 'unknown.spec.ts');
  const testName = testInfo.title;
  const isPassed = testInfo.status === 'passed';
  const isRetried = testInfo.retry > 0;

  // Determine final status
  let status: TestResultData['status'];
  if (testInfo.status === 'skipped') {
    status = 'SKIPPED';
  } else if (isPassed && isRetried) {
    status = 'RETRY_PASS';
  } else if (isPassed) {
    status = 'PASS';
  } else {
    status = 'FAIL';
  }

  // Format duration
  const durationMs = testInfo.duration;
  const durationSec = (durationMs / 1000).toFixed(1);

  // Timestamps
  const startTime = new Date(
    Date.now() - durationMs
  ).toISOString().replace('T', ' ').substring(0, 19);
  const endTime = new Date().toISOString().replace('T', ' ').substring(0, 19);

  // Get viewport info
  let viewportStr = 'N/A';
  try {
    if (page && !page.isClosed()) {
      const vp = page.viewportSize();
      if (vp) viewportStr = `${vp.width} x ${vp.height}`;
    }
  } catch {}

  // ─── Track and Collect all URLs encountered during test execution ───
  const trackedUrlRecords: TrackedUrlRecord[] = [...getTrackedUrls(page)];
  let latestPageUrl = 'N/A';
  try {
    if (page && !page.isClosed()) {
      const cur = page.url();
      if (cur && !cur.startsWith('about:') && !cur.startsWith('chrome-error:')) {
        latestPageUrl = cur;
        const lastRec = trackedUrlRecords[trackedUrlRecords.length - 1];
        if (!lastRec || lastRec.url !== cur) {
          trackedUrlRecords.push({
            url: cur,
            timestamp: new Date().toISOString().replace('T', ' ').substring(0, 19),
            label: isPassed ? 'Final / Payment Page' : 'Page URL at finish',
          });
        }
      }
    }
  } catch {}

  const capturedUrls: string[] = [];
  const seenUrls = new Set<string>();
  for (const rec of trackedUrlRecords) {
    if (rec.url && !seenUrls.has(rec.url)) {
      seenUrls.add(rec.url);
      capturedUrls.push(rec.url);
    }
  }
  if (latestPageUrl !== 'N/A' && !seenUrls.has(latestPageUrl)) {
    capturedUrls.push(latestPageUrl);
  }

  // Primary URL (backward compatible with paymentUrl)
  let paymentUrl = 'N/A';
  if (latestPageUrl !== 'N/A') {
    paymentUrl = latestPageUrl;
  } else if (capturedUrls.length > 0) {
    paymentUrl = capturedUrls[capturedUrls.length - 1];
  }

  let capturedUrlScreenshot: string | null = null;
  let failureScreenshotPath: string | null = null;
  let failureUrl = 'N/A';
  let failureDomPath = 'N/A';

  const sessionTimestamp = process.env.SESSION_TIMESTAMP || getFallbackTimestamp();
  const testKey = scriptName.replace(/\.(spec|test)\.(ts|js)$/, '');

  const isScreenshotEnabled = process.env.ENABLE_SCREENSHOT_CAPTURE === 'true';
  const isNonFlowBlock =
    /contact\s*(us|form)|inquiry|enquiry|status\s*(check|verification)|checks each order id|asserts the status|watch\s*page|comment on\s*(the\s*)?video/i.test(testName) ||
    /contact\s*(us|form)|status\s*(check|verification)|watch\s*page/i.test(testInfo.titlePath.join(' '));

  // Guide §3.5: the payment/final stage shot already shows this page. Shoot a trailing
  // "final landing" image only when screenshots are enabled, the run is an application-flow
  // block, a real HTTP(S) page is open, and the flow never produced one.
  const alreadyCapturedFinalPage = getCapturedScreenshots().some((p) =>
    /09-payment-page|payment-page|09b-final-landing/i.test(p)
  );

  if (isPassed && isScreenshotEnabled && !isNonFlowBlock && !alreadyCapturedFinalPage) {
    try {
      if (page && !page.isClosed()) {
        const curPageUrl = page.url();
        if (/^https?:\/\//i.test(curPageUrl)) {
          paymentUrl = curPageUrl;

          // Automatically capture screenshot of the page whose URL was captured
          try {
            const sanitizedTestName = testName.toLowerCase().replace(/[^a-z0-9\-_.]/g, '-');
            const cleanName = `${testKey}-${sanitizedTestName}-${device}-${browser}-09b-final-landing.png`
              .toLowerCase()
              .replace(/[^a-z0-9\-_.]/g, '-');

            const relativeDir = path.join('screenshots', sessionTimestamp, testKey);
            const fullDir = path.join(process.cwd(), relativeDir);
            fs.mkdirSync(fullDir, { recursive: true });

            const fullPath = path.join(fullDir, cleanName);
            const relativePath = `/screenshots/${sessionTimestamp}/${testKey}/${cleanName}`.replace(/\\/g, '/');

            // Also mirror to reports/screenshots/ for standalone report viewing
            const reportsDir = path.join(process.cwd(), 'reports', 'screenshots', sessionTimestamp, testKey);
            fs.mkdirSync(reportsDir, { recursive: true });
            const reportsFullPath = path.join(reportsDir, cleanName);

            // Never photograph a captcha overlay: wait for the solver extension, and skip the
            // capture if the challenge never clears (a dimmed frame is not useful evidence).
            const landingCaptchaCleared = await waitForCaptchaToClear(page);
            if (!landingCaptchaCleared) {
              console.warn(`[baseTest] Skipped final landing capture for ${scriptName}: captcha challenge still on screen`);
            } else {
              await page.screenshot({
                path: fullPath,
                fullPage: true,
                timeout: 5000,
              });

              if (fs.existsSync(fullPath)) {
                fs.copyFileSync(fullPath, reportsFullPath);
              }

              try {
                const sidecar = path.join(fullDir, 'captures.json');
                let byName: Record<string, string> = {};
                if (fs.existsSync(sidecar)) {
                  try { byName = JSON.parse(fs.readFileSync(sidecar, 'utf8')); } catch { byName = {}; }
                }
                byName[cleanName] = curPageUrl;
                fs.writeFileSync(sidecar, JSON.stringify(byName, null, 2), 'utf8');
              } catch {}

              capturedUrlScreenshot = relativePath;
            }
          } catch (screenshotErr: any) {
            console.warn(
              `[baseTest] Failed to capture screenshot of URL page for ${scriptName}:`,
              screenshotErr?.message || screenshotErr
            );
          }
        }
      }
    } catch {}
  } else if (!isPassed && status !== 'SKIPPED') {
    // ─── GUARANTEED FAILURE SCREENSHOT CAPTURE (Locator errors, timeouts, network, assertions, etc.) ───
    // Only a real failure gets a `-failed.png`. A PASS that already captured the payment page
    // used to fall into this branch and be labelled/illustrated as a failure.
    try {
      const sanitizedTestName = testName.toLowerCase().replace(/[^a-z0-9\-_.]/g, '-');
      const cleanFailureName = `${testKey}-${sanitizedTestName}-${device}-${browser}-failed.png`
        .toLowerCase()
        .replace(/[^a-z0-9\-_.]/g, '-');

      const relativeDir = path.join('screenshots', sessionTimestamp, testKey);
      const fullDir = path.join(process.cwd(), relativeDir);
      fs.mkdirSync(fullDir, { recursive: true });

      const fullPath = path.join(fullDir, cleanFailureName);
      const relativePath = `/screenshots/${sessionTimestamp}/${testKey}/${cleanFailureName}`.replace(/\\/g, '/');

      const reportsDir = path.join(process.cwd(), 'reports', 'screenshots', sessionTimestamp, testKey);
      fs.mkdirSync(reportsDir, { recursive: true });
      const reportsFullPath = path.join(reportsDir, cleanFailureName);

      let saved = false;

      // 1. If page is open, capture full screen immediately (with fallback if fullPage times out).
      // Wait for a captcha overlay first; on failure evidence outweighs a clean frame, so the
      // capture still happens if the challenge never clears (with a warning).
      if (page && !page.isClosed()) {
        try {
          if (!(await waitForCaptchaToClear(page))) {
            console.warn(`[baseTest] Capturing failure screenshot for ${scriptName} while a captcha challenge is still on screen`);
          }
          await page.screenshot({
            path: fullPath,
            fullPage: true,
            timeout: 5000,
          });
          saved = fs.existsSync(fullPath);
        } catch (fullPageErr: any) {
          try {
            await page.screenshot({
              path: fullPath,
              fullPage: false,
              timeout: 3000,
            });
            saved = fs.existsSync(fullPath);
          } catch (pageErr: any) {
            console.warn(`[baseTest] Direct failure screenshot attempt error for ${scriptName}:`, pageErr?.message || pageErr);
          }
        }
      }

      // 2. Check Playwright's native attachment (from screenshot: 'only-on-failure')
      if (!saved && testInfo.attachments && testInfo.attachments.length > 0) {
        const screenshotAtt = testInfo.attachments.find(
          (att) =>
            (att.name === 'screenshot' || att.contentType?.startsWith('image/')) &&
            att.path &&
            fs.existsSync(att.path)
        );
        if (screenshotAtt?.path) {
          try {
            fs.copyFileSync(screenshotAtt.path, fullPath);
            saved = true;
          } catch (_) {}
        }
      }

      if (saved && fs.existsSync(fullPath)) {
        try {
          fs.copyFileSync(fullPath, reportsFullPath);
        } catch (_) {}
        failureScreenshotPath = relativePath;
      }

      // DOM of the exact failure state + the URL it happened on. Both are what the fix is
      // written against, so no new live application is needed just to inspect the page.
      if (page && !page.isClosed()) {
        failureUrl = page.url();
        failureDomPath = (await captureDom(page, `${testKey}-${device}-${browser}-failed`)) || 'N/A';
      }
    } catch (failErr: any) {
      console.warn(`[baseTest] Failed to capture failure screenshot for ${scriptName}:`, failErr?.message || failErr);
    }
  }

  const loginResult = _sharedLoggedInSession?.loginResult || null;
  if (
    !isPassed &&
    status !== 'SKIPPED' &&
    loginResult &&
    loginResult.status === 'FAIL'
  ) {
    if (loginResult.failureScreenshotPath && loginResult.failureScreenshotPath !== 'N/A') {
      failureScreenshotPath = loginResult.failureScreenshotPath;
    }
    if (loginResult.failureUrl && loginResult.failureUrl !== 'N/A') {
      failureUrl = loginResult.failureUrl;
    }
    if (loginResult.failureDomPath && loginResult.failureDomPath !== 'N/A') {
      failureDomPath = loginResult.failureDomPath;
    }
  }

  // Evaluate captured screenshots
  let finalScreenshotPath = 'N/A';
  // Every named screenshot of this execution (stages, direct-URL checks, failure) - the
  // reports link all of them, not just the last one.
  const capturedShotList = isScreenshotEnabled ? [...getCapturedScreenshots()] : [];

  if (failureScreenshotPath) {
    finalScreenshotPath = failureScreenshotPath;
  } else if (capturedUrlScreenshot) {
    finalScreenshotPath = capturedUrlScreenshot;
  } else if (isScreenshotEnabled) {
    const captured = getCapturedScreenshots();
    if (captured && captured.length > 0) {
      finalScreenshotPath = captured[captured.length - 1];
      if (!finalScreenshotPath.startsWith('/')) {
        finalScreenshotPath = '/' + finalScreenshotPath;
      }
    }
  }
  const screenshots = Array.from(
    new Set(
      [...capturedShotList, ...(finalScreenshotPath !== 'N/A' ? [finalScreenshotPath] : [])]
        .filter(Boolean)
        .map((shot) => (shot.startsWith('/') ? shot : '/' + shot))
    )
  );
  clearCapturedScreenshots();

  // Extract error info
  let errorMessage = '';
  let failedStep = '';
  if (!isPassed && status !== 'SKIPPED' && testInfo.error) {
    errorMessage = testInfo.error.message || '';
    // Extract a readable failing step from Playwright's locator message, e.g.
    // `getByRole('link', { name: '4' })` -> `link "4"`, `locator('[id^="x"]')` -> `locator [id^="x"]`.
    // The previous single regex returned only the locator kind ("link", "heading", "[id^=").
    const describeFailedStep = (message: string): string => {
      const role = message.match(/getByRole\(\s*['"]([^'"]+)['"]\s*,\s*\{\s*name:\s*(?:\/)?['"]([^'"]+)['"]/i);
      if (role) return `${role[1]} "${role[2]}"`;
      const byText = message.match(/getBy(?:Text|Label|Placeholder|AltText|Title)\(\s*(?:\/)?['"]([^'"]+)['"]/i);
      if (byText) return byText[1];
      const locator = message.match(/locator\(\s*(['"])(.*?)\1\s*\)/i);
      if (locator) return `locator ${locator[2].replace(/\\(['"])/g, '$1')}`;
      const waiting = message.match(/waiting for (.+?)(?:\s+to be visible|\s*$)/im);
      if (waiting) return waiting[1].trim().slice(0, 120);
      const firstLine = message.split('\n')[0].trim();
      return firstLine ? firstLine.slice(0, 120) : 'Unknown';
    };
    failedStep = describeFailedStep(errorMessage);
    // Truncate very long errors
    if (errorMessage.length > 500) {
      errorMessage = errorMessage.substring(0, 500) + '... (truncated)';
    }
  }

  // Read optional post-payment URLs/screenshots set by specs & reset for next test in worker
  const visaStatusUrl = process.env.VISA_STATUS_PAGE_URL || 'N/A';
  const visaStatusScreenshot = process.env.VISA_STATUS_SCREENSHOT || 'N/A';
  const completePartiallyUrl = process.env.COMPLETE_PARTIALLY_URL || 'N/A';
  const completePartiallyScreenshot = process.env.COMPLETE_PARTIALLY_SCREENSHOT || 'N/A';
  // Every /visa-status/ and /complete-partially/ check this test performed (verdict + proof)
  const directUrlVerifications = drainVerificationResults();
  if (process.env.PAYMENT_PAGE_URL && /^https?:\/\//i.test(process.env.PAYMENT_PAGE_URL)) {
    paymentUrl = process.env.PAYMENT_PAGE_URL;
  }
  delete process.env.PAYMENT_PAGE_URL;
  delete process.env.VISA_STATUS_PAGE_URL;
  delete process.env.VISA_STATUS_SCREENSHOT;
  delete process.env.COMPLETE_PARTIALLY_URL;
  delete process.env.COMPLETE_PARTIALLY_SCREENSHOT;

  // Optional Contact Us verification when enabled from dashboard (runs independently of visa pass/fail,
  // skipping only if the test itself was skipped or is already a dedicated Contact Us test block)
  const contactUsEnabled = process.env.CONTACT_US_ENABLED === 'true';
  let contactUsStatus = 'SKIPPED';
  let contactUsScreenshot = 'N/A';
  let contactUsReason = '';

  const isInlineContactBlock =
    /contact\s*(us|form)|\b(inquiry|enquiry)\b/i.test(testName) ||
    /contact\s*(us|form)|\b(inquiry|enquiry)\b/i.test(testInfo.titlePath.join(' '));

  if (isInlineContactBlock) {
    // A network-level reCAPTCHA block is not a broken form: classify it separately so the
    // dashboard shows "blocked" instead of another red failure to chase.
    const captchaBlockedMessage = /reCAPTCHA hard-blocked|CAPTCHA_BLOCKED|reCAPTCHA challenge could not be bypassed/i.test(
      errorMessage
    );
    contactUsStatus =
      status === 'PASS' || status === 'RETRY_PASS'
        ? 'PASS'
        : status === 'SKIPPED'
          ? 'SKIPPED'
          : captchaBlockedMessage
            ? 'CAPTCHA_BLOCKED'
            : 'FAIL';
    contactUsScreenshot = finalScreenshotPath;
    contactUsReason = isPassed ? '' : errorMessage;
  } else if (contactUsEnabled && testInfo.status !== 'skipped') {
    test.setTimeout(Math.max(testInfo.timeout, testInfo.duration) + 60_000);
    try {
      if (page && !page.isClosed()) {
        const cuRes = await submitContactUsForm(page, testKey);
        contactUsStatus = cuRes.status || 'SKIPPED';
        if (cuRes.screenshotPath) {
          contactUsScreenshot = cuRes.screenshotPath.startsWith('/') ? cuRes.screenshotPath : '/' + cuRes.screenshotPath;
        }
        contactUsReason = cuRes.reason || '';
      } else {
        contactUsStatus = 'FAIL';
        contactUsReason = 'The Playwright page was closed before Contact Us verification could run.';
      }
    } catch (cuErr: any) {
      contactUsStatus = 'FAIL';
      contactUsReason = cuErr?.message || 'Contact Us check failed.';
    } finally {
      clearCapturedScreenshots();
    }
  }

  // Optional Phase 2: Private Link Credential Popup Check (RUN_POPUP_TEST=true)
  // Opens captured Preview & Document URLs in a brand-new isolated browser context,
  // asserts the Order ID / Passport Number popup appears, fills & submits it, and
  // asserts the popup disappears and the full page becomes visible.
  const popupCheckEnabled = process.env.RUN_POPUP_TEST === 'true';
  let popupCheckStatus: 'PASS' | 'FAIL' | 'SKIPPED' = 'SKIPPED';
  let popupCheckReason = '';
  let popupCheckResults: PopupTargetResult[] = [];
  let popupFailureToThrow = '';

  if (popupCheckEnabled && !isNonFlowBlock && testInfo.status !== 'skipped') {
    if (isPassed) {
      test.setTimeout(Math.max(testInfo.timeout, testInfo.duration) + 180_000);
      try {
        const vp = page && !page.isClosed() ? page.viewportSize() : null;
        const summary = await runPopupCredentialVerification({
          specKey: testKey,
          browserName: browser,
          viewport: vp,
          urlHistory: trackedUrlRecords,
        });
        popupCheckStatus = summary.status;
        popupCheckReason = summary.reason || '';
        popupCheckResults = summary.results || [];

        const popupShots: string[] = [];
        for (const r of popupCheckResults) {
          if (r.promptScreenshot && r.promptScreenshot !== 'N/A') popupShots.push(r.promptScreenshot);
          if (r.unlockedScreenshot && r.unlockedScreenshot !== 'N/A') popupShots.push(r.unlockedScreenshot);
        }
        if (popupShots.length > 0) {
          for (const s of popupShots) {
            const norm = s.startsWith('/') ? s : '/' + s;
            if (!screenshots.includes(norm)) screenshots.push(norm);
          }
        }

        if (popupCheckStatus === 'FAIL') {
          status = 'FAIL';
          popupFailureToThrow = `Link Credential Popup check failed: ${popupCheckReason || 'Verification unsuccessful'}`;
          errorMessage = errorMessage
            ? `${errorMessage}\n\n[Link Credential Popup] ${popupCheckReason}`
            : `[Link Credential Popup] ${popupCheckReason}`;
          failedStep = failedStep || 'Link Credential Popup';
          const failedTarget = popupCheckResults.find((r) => r.status === 'FAIL');
          if (failedTarget) {
            if (failedTarget.unlockedScreenshot && failedTarget.unlockedScreenshot !== 'N/A') {
              finalScreenshotPath = failedTarget.unlockedScreenshot;
            } else if (failedTarget.promptScreenshot && failedTarget.promptScreenshot !== 'N/A') {
              finalScreenshotPath = failedTarget.promptScreenshot;
            }
            if (failedTarget.finalUrl && failedTarget.finalUrl !== 'N/A') {
              failureUrl = failedTarget.finalUrl;
            }
          }
        }
      } catch (popupErr: any) {
        popupCheckStatus = 'FAIL';
        popupCheckReason = popupErr?.message || 'Link Credential Popup check failed.';
        status = 'FAIL';
        popupFailureToThrow = `Link Credential Popup check failed: ${popupCheckReason}`;
        errorMessage = errorMessage
          ? `${errorMessage}\n\n[Link Credential Popup] ${popupCheckReason}`
          : `[Link Credential Popup] ${popupCheckReason}`;
        failedStep = failedStep || 'Link Credential Popup';
      } finally {
        clearCapturedScreenshots();
      }
    } else {
      popupCheckStatus = 'SKIPPED';
      popupCheckReason = 'Skipped because Application Flow did not pass.';
    }
  }

  // Build result object
  const result: TestResultData = {
    testScript: scriptName,
    testName: testName,
    device: device,
    deviceType: (device === 'Desktop') ? 'Desktop' : 'Mobile',
    browser: browser,
    viewport: viewportStr,
    status: status,
    retries: testInfo.retry,
    duration: parseFloat(durationSec),
    paymentUrl: paymentUrl,
    capturedUrls: capturedUrls,
    urlHistory: trackedUrlRecords,
    screenshotPath: finalScreenshotPath,
    screenshots,
    failureUrl,
    failureDomPath,
    contactUsEnabled,
    contactUsStatus,
    contactUsScreenshot,
    contactUsReason,
    visaStatusUrl,
    visaStatusScreenshot,
    completePartiallyUrl,
    completePartiallyScreenshot,
    directUrlVerifications,
    testOnLogin: process.env.TEST_ON_LOGIN === 'true',
    loginAuthMode: loginResult?.authMode || (process.env.TEST_ON_LOGIN === 'true' ? (process.env.PORTAL_AUTH_MODE || 'credentials') : ''),
    loginStatus: process.env.TEST_ON_LOGIN === 'true' ? (loginResult?.status || 'SKIPPED') : 'SKIPPED',
    loginError: loginResult?.error || '',
    popupCheckEnabled,
    popupCheckStatus,
    popupCheckReason,
    popupCheckResults,
    error: errorMessage,
    failedStep: failedStep,
    startTime: startTime,
    endTime: endTime,
  };

  // Write result JSON to .temp-results/
  // Keyed by executionId when triggered via dashboard so concurrent runs never collide.
  const resultDir = path.join(process.cwd(), '.temp-results');
  fs.mkdirSync(resultDir, { recursive: true });

  const safeExecId = process.env.PLAYWRIGHT_EXECUTION_ID
    ? process.env.PLAYWRIGHT_EXECUTION_ID.replace(/[^A-Za-z0-9_-]/g, '-')
    : '';
  const resultFileName = safeExecId
    ? `${testKey}__${device}__${browser}__${safeExecId}.json`
    : `${testKey}__${device}__${browser}.json`;
  const resultFilePath = path.join(resultDir, resultFileName);

  let existingBlocks: any[] = [];
  let existingResult: any = null;

  if (fs.existsSync(resultFilePath)) {
    try {
      existingResult = JSON.parse(fs.readFileSync(resultFilePath, 'utf8'));
      if (existingResult && Array.isArray(existingResult.testBlocks)) {
        existingBlocks = existingResult.testBlocks;
      } else if (existingResult && existingResult.testName) {
        existingBlocks = [{
          title: existingResult.testName,
          status: existingResult.status,
          duration: existingResult.duration,
          error: existingResult.error,
          failedStep: existingResult.failedStep,
          screenshotPath: existingResult.screenshotPath,
        }];
      }
    } catch (_) {}
  }

  // Current test block item
  const currentBlock = {
    title: testName,
    status: status,
    duration: parseFloat(durationSec),
    error: errorMessage,
    failedStep: failedStep,
    screenshotPath: finalScreenshotPath,
    screenshots,
  };

  // Upsert current test block
  const existingIdx = existingBlocks.findIndex((b: any) => b.title === testName);
  if (existingIdx >= 0) {
    existingBlocks[existingIdx] = currentBlock;
  } else {
    existingBlocks.push(currentBlock);
  }

  // Calculate composite status:
  // If ANY test block failed -> overall status is FAIL
  // If all are PASS or RETRY_PASS -> PASS
  // If all are SKIPPED -> SKIPPED
  const hasFail = existingBlocks.some((b: any) => b.status === 'FAIL');
  const hasRetryPass = existingBlocks.some((b: any) => b.status === 'RETRY_PASS');
  const allSkipped = existingBlocks.every((b: any) => b.status === 'SKIPPED');
  const anyPass = existingBlocks.some((b: any) => b.status === 'PASS' || b.status === 'RETRY_PASS');

  let compositeStatus: TestResultData['status'] = 'PASS';
  if (hasFail) {
    compositeStatus = 'FAIL';
  } else if (hasRetryPass) {
    compositeStatus = 'RETRY_PASS';
  } else if (allSkipped) {
    compositeStatus = 'SKIPPED';
  } else if (anyPass) {
    compositeStatus = 'PASS';
  }

  // Composite error: if tests failed, specify which test failed
  let compositeError = errorMessage;
  if (hasFail) {
    const failedBlocks = existingBlocks.filter((b: any) => b.status === 'FAIL');
    compositeError = failedBlocks
      .map((b: any) => `[${b.title}] ${b.error || 'Failed'}`)
      .join('\n\n');
  }

  // Total duration
  const totalDuration = existingBlocks.reduce((acc: number, b: any) => acc + (b.duration || 0), 0);

  // Merge captured URLs
  let allCapturedUrls = capturedUrls;
  if (existingResult && Array.isArray(existingResult.capturedUrls)) {
    allCapturedUrls = Array.from(new Set([...existingResult.capturedUrls, ...capturedUrls]));
  }

  // Merge full URL history across all test blocks in this spec
  let allUrlHistory: TrackedUrlRecord[] = trackedUrlRecords;
  if (existingResult && Array.isArray(existingResult.urlHistory)) {
    const seenHist = new Set<string>();
    allUrlHistory = [];
    for (const h of [...existingResult.urlHistory, ...trackedUrlRecords]) {
      const key = `${h.url}_${h.label}`;
      if (!seenHist.has(key)) {
        seenHist.add(key);
        allUrlHistory.push(h);
      }
    }
  }

  // Screenshot: prioritize failure screenshot if any test block failed
  let compositeScreenshot = finalScreenshotPath;
  const failedWithScreenshot = existingBlocks.find((b: any) => b.status === 'FAIL' && b.screenshotPath && b.screenshotPath !== 'N/A');
  if (failedWithScreenshot) {
    compositeScreenshot = failedWithScreenshot.screenshotPath;
  } else if (existingResult && existingResult.screenshotPath && existingResult.screenshotPath !== 'N/A' && compositeScreenshot === 'N/A') {
    compositeScreenshot = existingResult.screenshotPath;
  }

  const finalContactUsEnabled = contactUsEnabled || Boolean(existingResult?.contactUsEnabled);
  let finalContactUsStatus = contactUsStatus;
  let finalContactUsScreenshot = contactUsScreenshot;
  let finalContactUsReason = contactUsReason;
  if (finalContactUsStatus === 'SKIPPED' && existingResult?.contactUsStatus && existingResult.contactUsStatus !== 'SKIPPED') {
    finalContactUsStatus = existingResult.contactUsStatus;
    finalContactUsScreenshot = existingResult.contactUsScreenshot || 'N/A';
    finalContactUsReason = existingResult.contactUsReason || '';
  }

  const finalPopupCheckEnabled = popupCheckEnabled || Boolean(existingResult?.popupCheckEnabled);
  let finalPopupCheckStatus: 'PASS' | 'FAIL' | 'SKIPPED' = popupCheckStatus;
  let finalPopupCheckReason = popupCheckReason;
  let finalPopupCheckResults: PopupTargetResult[] = popupCheckResults;
  if (
    finalPopupCheckStatus === 'SKIPPED' &&
    existingResult?.popupCheckStatus &&
    existingResult.popupCheckStatus !== 'SKIPPED'
  ) {
    finalPopupCheckStatus = existingResult.popupCheckStatus;
    finalPopupCheckReason = existingResult.popupCheckReason || '';
    finalPopupCheckResults = Array.isArray(existingResult.popupCheckResults)
      ? existingResult.popupCheckResults
      : [];
  }

  // Secondary blocks (Contact Us, Status Check, Watch Page) in the same spec must not overwrite
  // the application flow's final URL or attach a spurious paymentUrl when running alone.
  const isSecondaryBlock =
    /contact|\b(inquiry|enquiry)\b|status\s*(check|verification)|checks each order id|asserts the status|watch\s*page|comment on\s*(the\s*)?video/i.test(testName) ||
    /contact\s*(us|form)|status\s*(check|verification)|watch\s*page/i.test(testInfo.titlePath.join(' '));
  const flowPaymentUrl = isSecondaryBlock
    ? (existingResult?.paymentUrl && /^https?:\/\//i.test(existingResult.paymentUrl) ? existingResult.paymentUrl : 'N/A')
    : paymentUrl;

  const finalResult: TestResultData & { testBlocks: any[]; passCount: number; failCount: number; skipCount: number } = {
    ...result,
    paymentUrl: flowPaymentUrl,
    status: compositeStatus,
    duration: parseFloat(totalDuration.toFixed(1)),
    error: compositeError,
    screenshotPath: compositeScreenshot,
    contactUsEnabled: finalContactUsEnabled,
    contactUsStatus: finalContactUsStatus,
    contactUsScreenshot: finalContactUsScreenshot,
    contactUsReason: finalContactUsReason,
    popupCheckEnabled: finalPopupCheckEnabled,
    popupCheckStatus: finalPopupCheckStatus,
    popupCheckReason: finalPopupCheckReason,
    popupCheckResults: finalPopupCheckResults,
    capturedUrls: allCapturedUrls,
    urlHistory: allUrlHistory,
    directUrlVerifications: (() => {
      // A stage that was re-verified in this run replaces its older evidence entirely:
      // stale entries from a previous (wrong-URL) attempt must not keep failing in the report.
      const stagesThisRun = new Set(directUrlVerifications.map((v) => v.stage));
      const previous = (existingResult?.directUrlVerifications || []).filter(
        (v: VerificationRecord) => !stagesThisRun.has(v.stage)
      );
      const merged = [...previous, ...directUrlVerifications];
      const seen = new Set<string>();
      const out: VerificationRecord[] = [];
      for (let i = merged.length - 1; i >= 0; i--) {
        const v = merged[i];
        if (!v || !v.url) continue;
        const key = `${v.stage}|${v.url}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.unshift(v);
      }
      return out;
    })(),
    // Keep the failing block's evidence only when a block is still failing; once a retry
    // turns a failed attempt into RETRY_PASS, stale `-failed.png` / failureUrl must drop.
    failureUrl:
      failureUrl !== 'N/A'
        ? failureUrl
        : (hasFail && existingResult?.failureUrl && existingResult.failureUrl !== 'N/A' ? existingResult.failureUrl : 'N/A'),
    failureDomPath:
      failureDomPath !== 'N/A'
        ? failureDomPath
        : (hasFail && existingResult?.failureDomPath && existingResult.failureDomPath !== 'N/A' ? existingResult.failureDomPath : 'N/A'),
    screenshots: Array.from(
      new Set(
        existingBlocks.flatMap((b: any) => {
          const blockShots = Array.isArray(b.screenshots) ? b.screenshots : [];
          const primary = b.screenshotPath && b.screenshotPath !== 'N/A' ? [b.screenshotPath] : [];
          return [...blockShots, ...primary];
        })
      )
    ),
    testBlocks: existingBlocks,
    passCount: existingBlocks.filter((b: any) => b.status === 'PASS' || b.status === 'RETRY_PASS').length,
    failCount: existingBlocks.filter((b: any) => b.status === 'FAIL').length,
    skipCount: existingBlocks.filter((b: any) => b.status === 'SKIPPED').length,
  };

  try {
    fs.writeFileSync(resultFilePath, JSON.stringify(finalResult, null, 2), 'utf8');
  } catch (writeError) {
    console.error(`[baseTest] Failed to write result JSON for ${testKey}:`, writeError);
  }

  if (popupFailureToThrow) {
    throw new Error(popupFailureToThrow);
  }
});