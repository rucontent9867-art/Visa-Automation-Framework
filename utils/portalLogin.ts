/**
 * portalLogin.ts
 *
 * Opt-in per-portal login registry and pluggable authentication runner.
 *
 * Design:
 *   - Not all visa portals have a login feature yet. A spec opts in by calling
 *     `registerPortalLogin({ ... })` at top level (right below its PORTAL constant).
 *   - In normal Guest mode (TEST_ON_LOGIN !== 'true'), registrations are a no-op.
 *   - In Logged-In mode (TEST_ON_LOGIN === 'true'), baseTest.ts authenticates ONCE per
 *     worker using the active strategy ('credentials' | 'storageState' | 'cookies')
 *     and shares that authenticated BrowserContext across Application Flow, Status
 *     Check, and Contact Us.
 *   - Specs without a `registerPortalLogin(...)` call are skipped cleanly rather than
 *     crashing or silently running as a guest.
 */

import { BrowserContext, Page } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { waitForCaptcha } from './captcha/captchaHelper';
import { captureDom, captureScreenshot, waitForCaptchaToClear } from './screenshot';

export type PortalAuthMode = 'credentials' | 'storageState' | 'cookies';

export interface PortalLoginCredentials {
  email: string;
  password: string;
}

export interface PortalCookieInput {
  name: string;
  value: string;
  domain?: string;
  path?: string;
  url?: string;
  expires?: number;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: 'Strict' | 'Lax' | 'None';
}

export interface PortalStorageStateInput {
  cookies?: PortalCookieInput[];
  origins?: Array<{
    origin: string;
    localStorage?: Array<{ name: string; value: string }>;
  }>;
}

export interface PortalLoginCustomArgs {
  page: Page;
  context: BrowserContext;
  credentials: PortalLoginCredentials;
  waitForCaptcha: typeof waitForCaptcha;
}

export interface PortalLoginConfig {
  /** Login page URL (must be http:// or https://). Used for credentials login and default cookie origin. */
  loginUrl: string;
  /** Optional URL to visit when verifying cookie/session-state authentication (defaults to loginUrl origin). */
  verifyUrl?: string;
  /** Optional trigger selector to open a login modal before filling credentials. */
  openLoginSelector?: string;
  /** Optional CSS selector for the email/username field. Auto-detected if omitted. */
  emailSelector?: string;
  /** Optional CSS selector for the password field. Auto-detected if omitted. */
  passwordSelector?: string;
  /** Optional CSS selector for a login captcha input. */
  captchaSelector?: string;
  /** Optional CSS selector for the submit button. Auto-detected if omitted. */
  submitSelector?: string;
  /** Optional CSS selector visible only when authenticated (e.g. logout link or user menu). */
  loggedInSelector?: string;
  /** Optional URL pattern that confirms post-login navigation succeeded. */
  loggedInUrlPattern?: RegExp | string;
  /** Optional custom verification callback returning true if the user is authenticated. */
  verifyLoggedIn?: (page: Page, context: BrowserContext) => Promise<boolean>;
  /** Optional custom login flow for portals with unique multi-step or modal login UI. */
  login?: (args: PortalLoginCustomArgs) => Promise<void>;
  /** Optional per-portal auth mode override. */
  authMode?: PortalAuthMode;
}

export interface RuntimeLoginSettings {
  authMode: PortalAuthMode;
  sharedEmail: string;
  sharedPassword: string;
  autoSaveStorageState: boolean;
  storageState: PortalStorageStateInput | null;
  cookies: PortalCookieInput[];
}

export interface PortalLoginExecutionResult {
  status: 'PASS' | 'FAIL' | 'SKIPPED';
  authMode: PortalAuthMode;
  error: string;
  failureScreenshotPath: string;
  failureDomPath: string;
  failureUrl: string;
  sessionStorageOrigins: Record<string, Array<[string, string]>>;
}

// Per-worker registry: specKey (e.g. "ecuador-evisa") -> PortalLoginConfig.
// Also keep the most recently registered config as a fallback if a single spec is loaded.
const portalLoginRegistry = new Map<string, PortalLoginConfig>();
let latestRegisteredLogin: PortalLoginConfig | null = null;

function sanitizeSpecKey(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\.(spec|test)\.(ts|js)$/i, '')
    .replace(/[^A-Za-z0-9._-]/g, '');
}

function assertSafeHttpUrl(rawUrl: string, label: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error(`Invalid ${label}: expected a valid http(s) URL`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsafe ${label}: only http:// and https:// URLs are allowed`);
  }
  return parsed;
}

/**
 * Derive the calling spec filename from the Error stack so specs only need to call
 * `registerPortalLogin({ loginUrl: ... })` without repeating their own filename.
 */
function inferCallerSpecKey(): string {
  const stack = new Error().stack || '';
  const lines = stack.split('\n');
  for (const line of lines) {
    const match = line.match(/([^/\\()\s:]+\.(?:spec|test)\.(?:ts|js))/i);
    if (match) {
      return sanitizeSpecKey(match[1]);
    }
  }
  return '';
}

/**
 * Opt this spec file into Logged-In Mode ("Test on Login").
 * Call once near the top of a portal spec that has a login feature.
 */
export function registerPortalLogin(config: PortalLoginConfig, explicitSpecKey?: string): void {
  if (!config || typeof config !== 'object') {
    throw new Error('registerPortalLogin requires a configuration object');
  }
  assertSafeHttpUrl(config.loginUrl, 'loginUrl');
  if (config.verifyUrl) {
    assertSafeHttpUrl(config.verifyUrl, 'verifyUrl');
  }

  const key = sanitizeSpecKey(explicitSpecKey || inferCallerSpecKey() || process.env.CURRENT_SPEC_KEY || '');
  latestRegisteredLogin = config;
  if (key) {
    portalLoginRegistry.set(key.toLowerCase(), config);
  }
}

export function getRegisteredPortalLogin(specKey?: string): PortalLoginConfig | null {
  const normalized = sanitizeSpecKey(specKey || process.env.CURRENT_SPEC_KEY || '').toLowerCase();
  if (normalized && portalLoginRegistry.has(normalized)) {
    return portalLoginRegistry.get(normalized) || null;
  }
  if (portalLoginRegistry.size === 0 && latestRegisteredLogin) {
    return latestRegisteredLogin;
  }
  return null;
}

export function clearPortalLoginRegistry(): void {
  portalLoginRegistry.clear();
  latestRegisteredLogin = null;
}

function getLoginConfigFilePath(): string {
  if (process.env.PORTAL_LOGIN_CONFIG_PATH) {
    return path.resolve(process.env.PORTAL_LOGIN_CONFIG_PATH);
  }
  return path.join(process.cwd(), 'data', 'login-config.json');
}

function getStorageStatesDir(): string {
  return path.resolve(process.cwd(), '.auth', 'storage-states');
}

function resolvePortalStorageStatePath(specKey: string): string | null {
  const safeKey = sanitizeSpecKey(specKey);
  if (!safeKey) return null;
  const baseDir = getStorageStatesDir();
  const target = path.resolve(baseDir, `${safeKey}.json`);
  if (!target.startsWith(baseDir + path.sep)) return null;
  return target;
}

function normalizeAuthMode(raw: unknown): PortalAuthMode {
  const value = String(raw || '').trim();
  if (value === 'storageState' || value === 'cookies' || value === 'credentials') {
    return value;
  }
  return 'credentials';
}

export function loadRuntimeLoginSettings(): RuntimeLoginSettings {
  const filePath = getLoginConfigFilePath();
  let fileData: Record<string, any> = {};
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        fileData = parsed;
      }
    } catch {
      fileData = {};
    }
  }

  const authMode = normalizeAuthMode(process.env.PORTAL_AUTH_MODE || fileData.authMode);
  const sharedEmail = String(process.env.PORTAL_LOGIN_EMAIL ?? fileData.sharedEmail ?? '').trim();
  const sharedPassword = String(process.env.PORTAL_LOGIN_PASSWORD ?? fileData.sharedPassword ?? '');
  const autoSaveStorageState = Boolean(fileData.autoSaveStorageState);
  const storageState =
    fileData.storageState && typeof fileData.storageState === 'object' && !Array.isArray(fileData.storageState)
      ? (fileData.storageState as PortalStorageStateInput)
      : null;
  const cookies = Array.isArray(fileData.cookies) ? (fileData.cookies as PortalCookieInput[]) : [];

  return {
    authMode,
    sharedEmail,
    sharedPassword,
    autoSaveStorageState,
    storageState,
    cookies,
  };
}

function redactSecret(message: string, secret: string): string {
  let out = String(message || '');
  if (secret && secret.length >= 2) {
    out = out.split(secret).join('***');
  }
  return out;
}

const DEFAULT_EMAIL_SELECTORS = [
  'input[type="email"]',
  'input[name*="email" i]',
  'input[id*="email" i]',
  'input[name*="user" i]',
  'input[id*="user" i]',
  'input[autocomplete="username"]',
  'input[placeholder*="email" i]',
];

const DEFAULT_PASSWORD_SELECTORS = [
  'input[type="password"]',
  'input[name*="pass" i]',
  'input[id*="pass" i]',
  'input[autocomplete="current-password"]',
];

const DEFAULT_SUBMIT_SELECTORS = [
  'button[type="submit"]',
  'input[type="submit"]',
  'button:has-text("Log in")',
  'button:has-text("Login")',
  'button:has-text("Sign in")',
  'button:has-text("Sign In")',
  '#login_btn',
  '#btn-login',
];

const DEFAULT_LOGGED_IN_SELECTORS = [
  'a[href*="logout" i]',
  'button:has-text("Logout")',
  'button:has-text("Log out")',
  'button:has-text("Sign out")',
  'a:has-text("Logout")',
  'a:has-text("Log out")',
  'a:has-text("Sign out")',
  'a[href*="my-account" i]',
  'a[href*="dashboard" i]',
  '[data-logged-in="true"]',
];

async function findFirstVisible(page: Page, selectors: string[], timeoutMs = 2000) {
  for (const selector of selectors) {
    if (!selector) continue;
    const loc = page.locator(selector).first();
    if (await loc.isVisible({ timeout: timeoutMs }).catch(() => false)) {
      return loc;
    }
  }
  return null;
}

function normalizeCookiesForContext(
  cookies: PortalCookieInput[],
  defaultUrl: string,
  restrictToTargetHost = false
): Array<Parameters<BrowserContext['addCookies']>[0][number]> {
  const parsedDefault = assertSafeHttpUrl(defaultUrl, 'cookie default URL');
  const targetHost = parsedDefault.hostname.toLowerCase();
  const out: Array<Parameters<BrowserContext['addCookies']>[0][number]> = [];

  for (const raw of cookies) {
    if (!raw || typeof raw !== 'object') continue;
    const name = String(raw.name || '').trim();
    const value = String(raw.value ?? '');
    if (!name) continue;
    if (restrictToTargetHost) {
      let cookieHost = '';
      if (raw.url) {
        try { cookieHost = new URL(String(raw.url)).hostname.toLowerCase(); } catch { continue; }
      } else if (raw.domain) {
        cookieHost = String(raw.domain).trim().replace(/^\./, '').toLowerCase();
      }
      if (cookieHost) {
        const matches = targetHost === cookieHost || targetHost.endsWith('.' + cookieHost) || cookieHost.endsWith('.' + targetHost);
        if (!matches) continue;
      }
    }

    const entry: Record<string, any> = { name, value };
    if (raw.url) {
      assertSafeHttpUrl(raw.url, 'cookie url');
      entry.url = raw.url;
    } else if (raw.domain) {
      entry.domain = String(raw.domain).trim();
      entry.path = String(raw.path || '/').trim() || '/';
    } else {
      entry.url = `${parsedDefault.origin}/`;
    }

    if (typeof raw.expires === 'number' && Number.isFinite(raw.expires)) {
      entry.expires = raw.expires;
    }
    if (typeof raw.httpOnly === 'boolean') entry.httpOnly = raw.httpOnly;
    if (typeof raw.secure === 'boolean') entry.secure = raw.secure;
    if (raw.sameSite === 'Strict' || raw.sameSite === 'Lax' || raw.sameSite === 'None') {
      entry.sameSite = raw.sameSite;
    }
    out.push(entry as Parameters<BrowserContext['addCookies']>[0][number]);
  }

  return out;
}

async function applyOriginStorageInitScript(
  context: BrowserContext,
  localStorageByOrigin: Record<string, Array<[string, string]>>,
  sessionStorageByOrigin: Record<string, Array<[string, string]>>
): Promise<void> {
  const hasLocal = Object.keys(localStorageByOrigin).length > 0;
  const hasSession = Object.keys(sessionStorageByOrigin).length > 0;
  if (!hasLocal && !hasSession) return;

  await context.addInitScript(
    ({ lsMap, ssMap }: {
      lsMap: Record<string, Array<[string, string]>>;
      ssMap: Record<string, Array<[string, string]>>;
    }) => {
      try {
        const origin = window.location.origin;
        const lsEntries = lsMap[origin];
        if (Array.isArray(lsEntries)) {
          for (const [k, v] of lsEntries) {
            if (window.localStorage.getItem(k) === null) {
              window.localStorage.setItem(k, v);
            }
          }
        }
        const ssEntries = ssMap[origin];
        if (Array.isArray(ssEntries)) {
          for (const [k, v] of ssEntries) {
            if (window.sessionStorage.getItem(k) === null) {
              window.sessionStorage.setItem(k, v);
            }
          }
        }
      } catch {
        // Cross-origin or sandboxed frame — ignore cleanly.
      }
    },
    { lsMap: localStorageByOrigin, ssMap: sessionStorageByOrigin }
  );
}

async function verifyAuthenticatedPage(
  page: Page,
  context: BrowserContext,
  registration: PortalLoginConfig,
  preLoginUrl: string,
  preLoginCookieCount: number,
  checkedPasswordFieldBefore: boolean
): Promise<boolean> {
  if (typeof registration.verifyLoggedIn === 'function') {
    return Boolean(await registration.verifyLoggedIn(page, context));
  }

  if (registration.loggedInSelector) {
    const loc = page.locator(registration.loggedInSelector).first();
    return await loc.isVisible({ timeout: 10_000 }).catch(() => false);
  }

  if (registration.loggedInUrlPattern) {
    const pattern =
      registration.loggedInUrlPattern instanceof RegExp
        ? registration.loggedInUrlPattern
        : new RegExp(registration.loggedInUrlPattern, 'i');
    if (pattern.test(page.url())) return true;
  }

  // Generic positive check: visible logout / account element
  const loggedInEl = await findFirstVisible(page, DEFAULT_LOGGED_IN_SELECTORS, 1500);
  if (loggedInEl) return true;

  // Generic negative + transition check: password field gone and URL moved or cookies added
  const currentUrl = page.url();
  const passwordStillVisible = await page
    .locator('input[type="password"]')
    .first()
    .isVisible({ timeout: 500 })
    .catch(() => false);

  if (checkedPasswordFieldBefore && !passwordStillVisible && currentUrl !== preLoginUrl) {
    return true;
  }

  const cookiesAfter = await context.cookies().catch(() => []);
  if (checkedPasswordFieldBefore && !passwordStillVisible && cookiesAfter.length > preLoginCookieCount) {
    return true;
  }

  return false;
}

async function captureLoginFailureEvidence(
  page: Page | null,
  specKey: string,
  device: string,
  browser: string
): Promise<{ screenshotPath: string; domPath: string; failureUrl: string }> {
  const sessionTimestamp =
    process.env.SESSION_TIMESTAMP || new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19);
  const safeKey = sanitizeSpecKey(specKey) || 'portal';
  const cleanName = `${safeKey}-portal-login-${device}-${browser}-failed.png`
    .toLowerCase()
    .replace(/[^a-z0-9\-_.]/g, '-');

  let screenshotPath = 'N/A';
  let domPath = 'N/A';
  let failureUrl = 'N/A';

  if (!page || page.isClosed()) {
    return { screenshotPath, domPath, failureUrl };
  }

  try {
    failureUrl = page.url();
    const relDir = path.join('screenshots', sessionTimestamp, safeKey);
    const fullDir = path.join(process.cwd(), relDir);
    fs.mkdirSync(fullDir, { recursive: true });
    const fullPath = path.join(fullDir, cleanName);

    const reportsDir = path.join(process.cwd(), 'reports', 'screenshots', sessionTimestamp, safeKey);
    fs.mkdirSync(reportsDir, { recursive: true });
    const reportsFullPath = path.join(reportsDir, cleanName);

    await waitForCaptchaToClear(page).catch(() => false);
    try {
      await page.screenshot({ path: fullPath, fullPage: true, timeout: 5000 });
    } catch {
      await page.screenshot({ path: fullPath, fullPage: false, timeout: 3000 });
    }
    if (fs.existsSync(fullPath)) {
      try {
        fs.copyFileSync(fullPath, reportsFullPath);
      } catch {
        /* ignore copy failure */
      }
      screenshotPath = `/screenshots/${sessionTimestamp}/${safeKey}/${cleanName}`.replace(/\\/g, '/');
    }
    domPath = (await captureDom(page, `${safeKey}-portal-login-${device}-${browser}-failed`)) || 'N/A';
  } catch {
    /* failure evidence is best-effort */
  }

  return { screenshotPath, domPath, failureUrl };
}

/**
 * Execute authentication ONCE on the shared worker BrowserContext.
 */
export async function performPortalLogin(
  context: BrowserContext,
  registration: PortalLoginConfig,
  options: {
    specKey: string;
    device: string;
    browser: string;
    settings?: RuntimeLoginSettings;
  }
): Promise<PortalLoginExecutionResult> {
  const settings = options.settings || loadRuntimeLoginSettings();
  let authMode: PortalAuthMode = registration.authMode || settings.authMode || 'credentials';
  const sessionStorageOrigins: Record<string, Array<[string, string]>> = {};

  let loginPage: Page | null = null;

  try {
    const loginUrlObj = assertSafeHttpUrl(registration.loginUrl, 'loginUrl');
    const verifyUrl = registration.verifyUrl
      ? assertSafeHttpUrl(registration.verifyUrl, 'verifyUrl').toString()
      : `${loginUrlObj.origin}/`;

    const screenshotsEnabled = process.env.ENABLE_SCREENSHOT_CAPTURE === 'true';
    const captureLoginBefore = async (): Promise<void> => {
      if (!screenshotsEnabled) return;
      let beforePage: Page | null = null;
      try {
        beforePage = await context.newPage();
        await beforePage.goto(registration.loginUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
        await beforePage.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});
        await captureScreenshot(beforePage, '00-login-dashboard-before', options.specKey);
      } catch {
        /* login screenshot is best-effort evidence */
      } finally {
        if (beforePage && !beforePage.isClosed()) await beforePage.close().catch(() => {});
      }
    };
    const captureLoginAfter = async (): Promise<void> => {
      if (!screenshotsEnabled) return;
      try {
        if (!loginPage || loginPage.isClosed()) {
          loginPage = await context.newPage();
          await loginPage.goto(verifyUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
          await loginPage.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});
        }
        await captureScreenshot(loginPage, '00-login-dashboard-signed-in', options.specKey);
      } catch {
        /* login screenshot is best-effort evidence */
      }
    };

    const snapshotSessionStorage = async (targetPage: Page): Promise<Record<string, Array<[string, string]>>> => {
      try {
        const origin = new URL(targetPage.url()).origin;
        const entries = await targetPage.evaluate(() => {
          const out: Array<[string, string]> = [];
          for (let i = 0; i < window.sessionStorage.length; i++) {
            const k = window.sessionStorage.key(i);
            if (k !== null) out.push([k, window.sessionStorage.getItem(k) ?? '']);
          }
          return out;
        });
        return entries.length > 0 ? { [origin]: entries } : {};
      } catch {
        return {};
      }
    };

    const persistStorageState = async (
      extraSessionStorage: Record<string, Array<[string, string]>> = {}
    ): Promise<void> => {
      if (!settings.autoSaveStorageState) return;
      const savePath = resolvePortalStorageStatePath(options.specKey);
      if (!savePath) return;
      try {
        fs.mkdirSync(path.dirname(savePath), { recursive: true });
        await context.storageState({ path: savePath });
        if (extraSessionStorage && Object.keys(extraSessionStorage).length > 0) {
          const savedJson = JSON.parse(fs.readFileSync(savePath, 'utf8'));
          savedJson.sessionStorageOrigins = extraSessionStorage;
          fs.writeFileSync(savePath, JSON.stringify(savedJson, null, 2));
        }
      } catch {
        /* best-effort session save */
      }
    };

    // Login-dashboard evidence: the signed-out login page before any session is applied.
    await captureLoginBefore();

    if (authMode === 'storageState') {
      // Check per-portal saved storageState first, then fall back to global storageState in settings
      let stateData: PortalStorageStateInput | null = null;
      let savedSessionStorage: Record<string, Array<[string, string]>> = {};
      const perPortalPath = resolvePortalStorageStatePath(options.specKey);
      if (perPortalPath && fs.existsSync(perPortalPath)) {
        try {
          const parsedFile = JSON.parse(fs.readFileSync(perPortalPath, 'utf8'));
          if (parsedFile && typeof parsedFile === 'object') {
            stateData = parsedFile as PortalStorageStateInput;
            if (parsedFile.sessionStorageOrigins && typeof parsedFile.sessionStorageOrigins === 'object') {
              savedSessionStorage = parsedFile.sessionStorageOrigins;
            }
          }
        } catch {
          stateData = null;
        }
      }
      if (!stateData) {
        stateData = settings.storageState;
      }

      const canFallbackToCredentials = Boolean(settings.sharedEmail && settings.sharedPassword);
      let stateProblem = '';

      if (!stateData || typeof stateData !== 'object') {
        stateProblem = 'No saved login session (storageState) is configured for this website.';
      } else {
        const rawCookies = Array.isArray(stateData.cookies) ? stateData.cookies : [];
        const normalizedCookies = normalizeCookiesForContext(rawCookies, registration.loginUrl);
        if (normalizedCookies.length > 0) {
          await context.addCookies(normalizedCookies);
        }

        const localStorageMap: Record<string, Array<[string, string]>> = {};
        if (Array.isArray(stateData.origins)) {
          for (const originItem of stateData.origins) {
            if (!originItem || typeof originItem.origin !== 'string' || !Array.isArray(originItem.localStorage)) {
              continue;
            }
            const originObj = assertSafeHttpUrl(originItem.origin, 'storageState origin');
            localStorageMap[originObj.origin] = originItem.localStorage
              .filter((entry) => entry && typeof entry.name === 'string')
              .map((entry) => [entry.name, String(entry.value ?? '')]);
          }
        }

        if (normalizedCookies.length === 0 && Object.keys(localStorageMap).length === 0) {
          stateProblem = 'Saved login session contains no cookies or localStorage entries.';
        } else {
          await applyOriginStorageInitScript(context, localStorageMap, savedSessionStorage);
          try {
            loginPage = await context.newPage();
            await loginPage.goto(verifyUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
            await loginPage.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
            const ok = await verifyAuthenticatedPage(loginPage, context, registration, verifyUrl, 0, false);
            if (ok) {
              const snap = await snapshotSessionStorage(loginPage);
              const merged = { ...savedSessionStorage, ...snap };
              for (const k of Object.keys(merged)) sessionStorageOrigins[k] = merged[k];
              if (Object.keys(merged).length > 0) await applyOriginStorageInitScript(context, {}, merged);
              await persistStorageState(merged);
              await captureLoginAfter();
              return {
                status: 'PASS',
                authMode,
                error: '',
                failureScreenshotPath: 'N/A',
                failureDomPath: 'N/A',
                failureUrl: 'N/A',
                sessionStorageOrigins,
              };
            }
            stateProblem = 'Saved login session was applied, but the portal did not show an authenticated user.';
          } catch (verifyErr: any) {
            stateProblem = verifyErr?.message || 'Saved login session could not be verified.';
          }
        }
      }

      if (stateProblem) {
        if (canFallbackToCredentials) {
          if (loginPage && !loginPage.isClosed()) await loginPage.close().catch(() => {});
          loginPage = null;
          await context.clearCookies().catch(() => {});
          authMode = 'credentials';
        } else {
          throw new Error(stateProblem);
        }
      }
    }

    if (authMode === 'cookies') {
      if (!Array.isArray(settings.cookies) || settings.cookies.length === 0) {
        throw new Error('No website cookies are configured in Login Settings.');
      }
      const normalizedCookies = normalizeCookiesForContext(settings.cookies, registration.loginUrl, true);
      if (normalizedCookies.length === 0) {
        throw new Error('Configured cookies list contains no valid cookie entries for this website.');
      }
      await context.addCookies(normalizedCookies);

      loginPage = await context.newPage();
      await loginPage.goto(verifyUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await loginPage.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
      const ok = await verifyAuthenticatedPage(loginPage, context, registration, verifyUrl, 0, false);
      if (!ok) {
        throw new Error('Cookies were injected, but the portal did not recognize the session as logged in.');
      }

      await captureLoginAfter();

      return {
        status: 'PASS',
        authMode,
        error: '',
        failureScreenshotPath: 'N/A',
        failureDomPath: 'N/A',
        failureUrl: 'N/A',
        sessionStorageOrigins,
      };
    }

    // Default: 'credentials' (shared email + password form login)
    if (!settings.sharedEmail || !settings.sharedPassword) {
      throw new Error('Shared email and password are not configured. Open Login Settings in the dashboard to add them.');
    }

    loginPage = await context.newPage();
    const cookiesBefore = await context.cookies().catch(() => []);

    if (typeof registration.login === 'function') {
      await registration.login({
        page: loginPage,
        context,
        credentials: {
          email: settings.sharedEmail,
          password: settings.sharedPassword,
        },
        waitForCaptcha,
      });
    } else {
      const captchaPromise = registration.captchaSelector ? waitForCaptcha(loginPage) : null;
      const response = await loginPage.goto(registration.loginUrl, {
        waitUntil: 'domcontentloaded',
        timeout: 30_000,
      });
      const status = response?.status() ?? 0;
      if (status >= 400 || status === 0) {
        throw new Error(`Login page returned HTTP ${status || 'unreachable'} (${registration.loginUrl})`);
      }
      await loginPage.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});

      if (registration.openLoginSelector) {
        await loginPage.locator(registration.openLoginSelector).first().click({ timeout: 10_000 });
      }

      const emailInput = await findFirstVisible(
        loginPage,
        registration.emailSelector ? [registration.emailSelector, ...DEFAULT_EMAIL_SELECTORS] : DEFAULT_EMAIL_SELECTORS,
        3000
      );
      if (!emailInput) {
        throw new Error(`Could not find an email/username input on ${loginPage.url()}`);
      }
      await emailInput.fill(settings.sharedEmail);

      const passwordInput = await findFirstVisible(
        loginPage,
        registration.passwordSelector
          ? [registration.passwordSelector, ...DEFAULT_PASSWORD_SELECTORS]
          : DEFAULT_PASSWORD_SELECTORS,
        3000
      );
      if (!passwordInput) {
        throw new Error(`Could not find a password input on ${loginPage.url()}`);
      }
      await passwordInput.fill(settings.sharedPassword);

      if (registration.captchaSelector && captchaPromise) {
        const captchaCode = await captchaPromise;
        if (captchaCode) {
          await loginPage.locator(registration.captchaSelector).first().fill(captchaCode);
        }
      }

      const submitBtn = await findFirstVisible(
        loginPage,
        registration.submitSelector
          ? [registration.submitSelector, ...DEFAULT_SUBMIT_SELECTORS]
          : DEFAULT_SUBMIT_SELECTORS,
        3000
      );
      if (!submitBtn) {
        throw new Error(`Could not find a login submit button on ${loginPage.url()}`);
      }

      await Promise.all([
        loginPage.waitForLoadState('domcontentloaded', { timeout: 15_000 }).catch(() => {}),
        submitBtn.click(),
      ]);
      await loginPage.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
      await loginPage.waitForTimeout(500);
    }

    const verified = await verifyAuthenticatedPage(
      loginPage,
      context,
      registration,
      registration.loginUrl,
      cookiesBefore.length,
      true
    );
    if (!verified) {
      throw new Error(`Portal login did not reach a signed-in state (ended on ${loginPage.url()}).`);
    }

    await captureLoginAfter();

    // Mirror sessionStorage into subsequent tabs in the same worker context so portals
    // storing auth tokens in sessionStorage stay signed in across Application Flow,
    // Status Check, and Contact Us.
    const snapedStorage = await snapshotSessionStorage(loginPage);
    for (const k of Object.keys(snapedStorage)) {
      sessionStorageOrigins[k] = snapedStorage[k];
    }
    if (Object.keys(sessionStorageOrigins).length > 0) {
      await applyOriginStorageInitScript(context, {}, sessionStorageOrigins);
    }

    // Optional: save freshly authenticated storageState for future fast reuse
    await persistStorageState(sessionStorageOrigins);

    return {
      status: 'PASS',
      authMode,
      error: '',
      failureScreenshotPath: 'N/A',
      failureDomPath: 'N/A',
      failureUrl: 'N/A',
      sessionStorageOrigins,
    };
  } catch (err: any) {
    const evidence = await captureLoginFailureEvidence(loginPage, options.specKey, options.device, options.browser);
    const rawMsg = err?.message || String(err || 'Portal login failed');
    const safeMsg = redactSecret(rawMsg, settings.sharedPassword);
    return {
      status: 'FAIL',
      authMode,
      error: safeMsg,
      failureScreenshotPath: evidence.screenshotPath,
      failureDomPath: evidence.domPath,
      failureUrl: evidence.failureUrl,
      sessionStorageOrigins,
    };
  } finally {
    if (loginPage && !loginPage.isClosed()) {
      await loginPage.close().catch(() => {});
    }
  }
}
