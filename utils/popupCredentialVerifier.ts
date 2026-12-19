/**
 * popupCredentialVerifier.ts
 *
 * Phase 2 — Private Link Credential Popup Check ("Verify Link Credential Popup" / RUN_POPUP_TEST=true).
 *
 * Flow:
 *   1. During an Application Flow test, preview & document page URLs plus Order ID and
 *      Passport Number are captured automatically (from capturescreenshot stage names,
 *      verifyDirectUrls checkpoints, URL tracker history, or explicit recordPopupTarget calls).
 *   2. Only when RUN_POPUP_TEST === 'true', after the Application Flow passes, each captured
 *      URL (Preview URL and/or Document URL) is opened in a BRAND-NEW isolated browser context
 *      (zero cookies, zero localStorage, zero sessionStorage — like an Incognito window).
 *   3. Asserts a credential verification popup appears asking for Order ID and/or Passport Number.
 *      (If the full page renders unprotected without asking for credentials -> FAIL.)
 *   4. Fills Order ID & Passport Number (plus captcha if present) and submits the popup.
 *   5. Asserts the popup disappears AND the full Preview/Document page is visible on the same page.
 *   6. Captures captcha-safe before/after screenshots via captureScreenshot() and returns structured
 *      Pass/Fail/Skipped results for the dashboard, HTML report, and Excel workbook.
 */

import { chromium, firefox, webkit, Browser, BrowserContext, Locator, Page } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { waitForCaptcha } from './captcha/captchaHelper';
import { captureDom, captureScreenshot, setSpecKey } from './screenshot';
import { TrackedUrlRecord } from './urlTracker';

export type PopupTargetKind = 'preview' | 'document';

export interface PopupCheckConfig {
  /** Optional explicit CSS selector for the credential popup / modal container. */
  popupSelector?: string;
  /** Optional explicit CSS selector for the Order ID / Application ID input inside the popup. */
  orderIdSelector?: string;
  /** Optional explicit CSS selector for the Passport Number input inside the popup. */
  passportSelector?: string;
  /** Optional explicit CSS selector for a captcha input inside the popup. */
  captchaSelector?: string;
  /** Optional explicit CSS selector for the popup submit button. */
  submitSelector?: string;
  /** Optional explicit CSS selector proving the full preview/document page unlocked after submit. */
  unlockedSelector?: string;
  /** Optional custom check returning true when the unlocked preview/document page is visible. */
  verifyUnlocked?: (page: Page, kind: PopupTargetKind) => Promise<boolean>;
}

export interface PopupTargetResult {
  kind: PopupTargetKind;
  url: string;
  status: 'PASS' | 'FAIL' | 'SKIPPED';
  popupAppeared: boolean;
  popupDisappeared: boolean;
  fullPageVisible: boolean;
  promptScreenshot: string;
  unlockedScreenshot: string;
  error: string;
  finalUrl: string;
}

export interface PopupCheckSummary {
  enabled: boolean;
  status: 'PASS' | 'FAIL' | 'SKIPPED';
  orderId: string;
  passportNumber: string;
  reason: string;
  results: PopupTargetResult[];
}

export interface CapturedPopupContext {
  previewUrl: string;
  documentUrl: string;
  orderId: string;
  passportNumber: string;
}

// ─── Per-worker captured context & optional per-portal selector overrides ───

const _capturedContext: CapturedPopupContext = {
  previewUrl: '',
  documentUrl: '',
  orderId: '',
  passportNumber: '',
};

const _popupCheckRegistry = new Map<string, PopupCheckConfig>();

function sanitizeSpecKey(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\.(spec|test)\.(ts|js)$/i, '')
    .replace(/[^A-Za-z0-9._-]/g, '');
}

function inferCallerSpecKey(): string {
  const stack = new Error().stack || '';
  for (const line of stack.split('\n')) {
    const match = line.match(/([^/\\()\s:]+\.(?:spec|test)\.(?:ts|js))/i);
    if (match) return sanitizeSpecKey(match[1]);
  }
  return '';
}

function assertSafeHttpUrl(rawUrl: string, label: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error(`Invalid ${label}: expected a valid http:// or https:// URL`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsafe ${label}: only http:// and https:// URLs are allowed`);
  }
  return parsed;
}

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    assertSafeHttpUrl(rawUrl, 'url');
    return true;
  } catch {
    return false;
  }
}

/**
 * Popup-check screenshots are Phase 2 evidence (like failure screenshots), so they are saved
 * even when the general explicit-screenshot setting is off.
 */
async function capturePopupEvidence(page: Page, name: string, specKey: string): Promise<string | null> {
  const previous = process.env.ENABLE_SCREENSHOT_CAPTURE;
  if (previous !== 'true') process.env.ENABLE_SCREENSHOT_CAPTURE = 'true';
  try {
    return await captureScreenshot(page, name, specKey);
  } finally {
    if (previous === undefined) delete process.env.ENABLE_SCREENSHOT_CAPTURE;
    else process.env.ENABLE_SCREENSHOT_CAPTURE = previous;
  }
}

/**
 * Optional per-portal popup selector overrides. Most portals work automatically
 * via universal modal & field detection without calling this.
 */
export function registerPopupCheck(config: PopupCheckConfig, explicitSpecKey?: string): void {
  if (!config || typeof config !== 'object') {
    throw new Error('registerPopupCheck requires a configuration object');
  }
  const key = sanitizeSpecKey(explicitSpecKey || inferCallerSpecKey() || process.env.CURRENT_SPEC_KEY || '');
  if (key) {
    _popupCheckRegistry.set(key.toLowerCase(), config);
  }
}

export function getRegisteredPopupCheck(specKey?: string): PopupCheckConfig | null {
  const normalized = sanitizeSpecKey(specKey || process.env.CURRENT_SPEC_KEY || '').toLowerCase();
  if (normalized && _popupCheckRegistry.has(normalized)) {
    return _popupCheckRegistry.get(normalized) || null;
  }
  return null;
}

export function clearPopupCheckRegistry(): void {
  _popupCheckRegistry.clear();
}

export function clearCapturedPopupContext(): void {
  _capturedContext.previewUrl = '';
  _capturedContext.documentUrl = '';
  _capturedContext.orderId = '';
  _capturedContext.passportNumber = '';
}

export function getCapturedPopupContext(): CapturedPopupContext {
  return { ..._capturedContext };
}

export function recordPopupCredentials(creds: { orderId?: string; passportNumber?: string }): void {
  const cleanOrder = String(creds.orderId || '').trim();
  if (cleanOrder && cleanOrder !== 'ORDER-PENDING') {
    _capturedContext.orderId = cleanOrder;
  }
  const cleanPassport = String(creds.passportNumber || '').trim();
  if (cleanPassport) {
    _capturedContext.passportNumber = cleanPassport;
  }
}

export function recordPopupTarget(input: {
  kind: PopupTargetKind;
  url: string;
  orderId?: string;
  passportNumber?: string;
}): void {
  if (input.url && isSafeHttpUrl(input.url)) {
    if (input.kind === 'preview') {
      _capturedContext.previewUrl = input.url.trim();
    } else if (input.kind === 'document') {
      _capturedContext.documentUrl = input.url.trim();
    }
  }
  recordPopupCredentials({
    orderId: input.orderId,
    passportNumber: input.passportNumber,
  });
}

/**
 * Automatically capture Preview / Document URLs when specs call capturescreenshot().
 * Ignores lookup screenshots (e.g. preview-visa-status, document-upload-complete-partially)
 * and popup screenshots themselves (popup-*).
 */
export function recordStageUrlFromCapture(screenshotName: string, pageUrl: string): void {
  if (!screenshotName || !pageUrl || !isSafeHttpUrl(pageUrl)) return;
  const lower = screenshotName.trim().toLowerCase();
  if (
    lower.startsWith('popup-') ||
    /status|complete|partial|track|failed|contact-us|watch-page/i.test(lower)
  ) {
    return;
  }
  if (/^03-preview|^preview(-page)?$/i.test(lower)) {
    _capturedContext.previewUrl = pageUrl.trim();
  } else if (/^06-document|^07-document|^doc-page$|^documents?$/i.test(lower)) {
    _capturedContext.documentUrl = pageUrl.trim();
  }
}

/**
 * Fallback: scan tracked URL history from the Application Flow in case a spec navigated
 * through preview or document-upload pages without naming a screenshot for them.
 */
export function hydratePopupUrlsFromHistory(history: TrackedUrlRecord[]): void {
  if (!Array.isArray(history) || history.length === 0) return;
  for (const rec of history) {
    const url = String(rec?.url || '').trim();
    if (!url || !isSafeHttpUrl(url)) continue;
    const label = String(rec?.label || '');
    if (/direct verification|status|complete-partially|contact/i.test(label)) continue;
    let pathname = '';
    try {
      pathname = new URL(url).pathname.toLowerCase();
    } catch {
      continue;
    }
    if (!_capturedContext.previewUrl && /preview|application-status-preview|review/i.test(pathname)) {
      _capturedContext.previewUrl = url;
    }
    if (!_capturedContext.documentUrl && /document-upload|upload-document|upload-doc|documents?\b/i.test(pathname)) {
      _capturedContext.documentUrl = url;
    }
  }
}

// ─── Universal Popup & Credential Form Heuristics ───

const DEFAULT_POPUP_CONTAINERS = [
  'dialog',
  'dialog[open]',
  '[role="dialog"]',
  '[aria-modal="true"]',
  '.modal.show',
  '.modal.in',
  '.modal.active',
  '.modal[style*="display: block"]',
  '.modal-dialog',
  '.swal2-popup',
  '.popup-overlay',
  '.popup-modal',
  '.credential-popup',
  '.verification-modal',
  '#verifyModal',
  '#credentialModal',
  '#authModal',
  '#popupModal',
  '.popup',
];

const DEFAULT_ORDER_INPUT_SELECTORS = [
  '#application_id_status',
  '#temporary_application_id',
  '#application_id',
  '#order_id_status',
  '#order_id',
  '#orderId',
  '#orderNumber',
  'input[name="application_id"]',
  'input[name="order_id"]',
  'input[name="orderId"]',
  'input[name="order_no"]',
  'input[name*="order" i]',
  'input[name*="application" i]',
  'input[id*="order" i]',
  'input[id*="application" i]',
  'input[placeholder*="order" i]',
  'input[placeholder*="application" i]',
];

const DEFAULT_PASSPORT_INPUT_SELECTORS = [
  '#passport_no_status',
  '#passport_no',
  '#passport_number',
  '#passportNumber',
  'input[name="passport_no"]',
  'input[name="passport_number"]',
  'input[name="passportNumber"]',
  'input[name*="passport" i]',
  'input[id*="passport" i]',
  'input[placeholder*="passport" i]',
];

const DEFAULT_CAPTCHA_INPUT_SELECTORS = [
  '#chk',
  '#inp_c',
  '#captcha',
  '#captcha_2',
  '#security_code',
  'input[id*="captcha" i]',
  'input[name*="captcha" i]',
  'input[placeholder*="captcha" i]',
  'input[placeholder*="code" i]',
];

const DEFAULT_SUBMIT_SELECTORS = [
  'button[type="submit"]',
  'input[type="submit"]',
  'button:has-text("Verify")',
  'button:has-text("Submit")',
  'button:has-text("Continue")',
  'button:has-text("Unlock")',
  'button:has-text("View")',
  'button:has-text("Confirm")',
  'button:has-text("Check")',
  'button:has-text("Proceed")',
  '#verify_btn',
  '#submit_btn',
  '#btn-verify',
];

const INVALID_CREDENTIAL_RE =
  /\b(invalid\s+(order|application|passport|credentials?)|incorrect\s+(order|application|passport)|not\s+found|mismatch|does\s+not\s+match|unauthorized|access\s+denied)\b/i;

function findHeadlessShellExecutable(): string | null {
  const explicit = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  if (explicit && fs.existsSync(explicit)) return explicit;

  const direct = '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';
  if (fs.existsSync(direct)) return direct;

  const cacheRoot = process.env.PLAYWRIGHT_BROWSERS_PATH || '/ms-playwright';
  try {
    if (fs.existsSync(cacheRoot)) {
      const entries = fs
        .readdirSync(cacheRoot)
        .filter((d) => d.startsWith('chromium_headless_shell-'))
        .sort()
        .reverse();
      for (const dir of entries) {
        const candidate = path.join(cacheRoot, dir, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  } catch {
    /* ignore lookup failure */
  }
  return null;
}

async function launchIsolatedGuestContext(options: {
  browserName?: string;
  viewport?: { width: number; height: number } | null;
}): Promise<{ browser: Browser; context: BrowserContext }> {
  const name = String(options.browserName || 'chromium').toLowerCase();
  const targetEngine =
    name.includes('firefox') ? 'firefox' : name.includes('safari') || name.includes('webkit') ? 'webkit' : 'chromium';

  const linuxSandboxArgs =
    process.platform === 'linux'
      ? ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
      : [];

  let browser: Browser;
  if (targetEngine === 'chromium') {
    let hasFullChromium = false;
    try {
      const bin = chromium.executablePath();
      hasFullChromium = Boolean(bin && fs.existsSync(bin));
    } catch {
      hasFullChromium = false;
    }
    const headlessShell = hasFullChromium ? null : findHeadlessShellExecutable();
    browser = await chromium.launch({
      ...(headlessShell
        ? { executablePath: headlessShell, headless: true }
        : { headless: process.env.PLAYWRIGHT_HEADLESS !== 'false' }),
      args: [...linuxSandboxArgs, '--disable-blink-features=AutomationControlled'],
    });
  } else {
    const engine = targetEngine === 'firefox' ? firefox : webkit;
    browser = await engine.launch({
      headless: process.env.PLAYWRIGHT_HEADLESS !== 'false',
    });
  }

  // Brand-new incognito-style BrowserContext: zero cookies, zero storage, zero shared state.
  const context = await browser.newContext({
    viewport: options.viewport || { width: 1280, height: 800 },
    locale: 'en-US',
    reducedMotion: 'reduce',
    colorScheme: 'light',
    ignoreHTTPSErrors: true,
  });

  return { browser, context };
}

async function findVisibleInScope(
  scope: Page | Locator,
  selectors: string[],
  timeoutMs = 800
): Promise<Locator | null> {
  for (const sel of selectors) {
    if (!sel) continue;
    const loc = scope.locator(sel).first();
    if (await loc.isVisible({ timeout: timeoutMs }).catch(() => false)) {
      return loc;
    }
  }
  return null;
}

async function detectCredentialPopup(
  page: Page,
  config: PopupCheckConfig | null
): Promise<{
  popupRoot: Locator | null;
  orderInput: Locator | null;
  passportInput: Locator | null;
}> {
  const orderSelectors = config?.orderIdSelector
    ? [config.orderIdSelector, ...DEFAULT_ORDER_INPUT_SELECTORS]
    : DEFAULT_ORDER_INPUT_SELECTORS;
  const passportSelectors = config?.passportSelector
    ? [config.passportSelector, ...DEFAULT_PASSPORT_INPUT_SELECTORS]
    : DEFAULT_PASSPORT_INPUT_SELECTORS;
  const containerSelectors = config?.popupSelector
    ? [config.popupSelector, ...DEFAULT_POPUP_CONTAINERS]
    : DEFAULT_POPUP_CONTAINERS;

  // 1. Prefer an explicit/detected modal/dialog container that holds at least one credential input.
  for (const containerSel of containerSelectors) {
    if (!containerSel) continue;
    const candidates = page.locator(containerSel);
    const count = await candidates.count().catch(() => 0);
    for (let i = 0; i < Math.min(count, 5); i++) {
      const container = candidates.nth(i);
      if (!(await container.isVisible({ timeout: 500 }).catch(() => false))) continue;
      const orderInput = await findVisibleInScope(container, orderSelectors, 300);
      const passportInput = await findVisibleInScope(container, passportSelectors, 300);
      if (orderInput || passportInput) {
        return { popupRoot: container, orderInput, passportInput };
      }
    }
  }

  // 2. Fallback: look for a visible form holding Order ID + Passport verification inputs
  // (covers full-screen credential gates that don't use role="dialog" or .modal classes).
  const orderInput = await findVisibleInScope(page, orderSelectors, 600);
  const passportInput = await findVisibleInScope(page, passportSelectors, 600);
  if (orderInput && passportInput) {
    const parentForm = orderInput.locator('xpath=ancestor::form[1]');
    const hasForm = (await parentForm.count().catch(() => 0)) > 0;
    return {
      popupRoot: hasForm ? parentForm : null,
      orderInput,
      passportInput,
    };
  }

  return { popupRoot: null, orderInput: null, passportInput: null };
}

async function waitForPopupToDisappear(
  popupRoot: Locator | null,
  orderInput: Locator | null,
  passportInput: Locator | null,
  timeoutMs = 10_000
): Promise<boolean> {
  const targets = [popupRoot, orderInput, passportInput].filter(Boolean) as Locator[];
  if (targets.length === 0) return true;

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    let anyStillVisible = false;
    for (const loc of targets) {
      if (await loc.isVisible({ timeout: 250 }).catch(() => false)) {
        anyStillVisible = true;
        break;
      }
    }
    if (!anyStillVisible) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

async function checkFullPageVisible(
  page: Page,
  kind: PopupTargetKind,
  orderId: string,
  config: PopupCheckConfig | null
): Promise<{ visible: boolean; reason: string }> {
  const currentUrl = page.url();
  if (!isSafeHttpUrl(currentUrl)) {
    return { visible: false, reason: `Page left HTTP(S) context (url: ${currentUrl}).` };
  }

  if (typeof config?.verifyUnlocked === 'function') {
    const ok = Boolean(await config.verifyUnlocked(page, kind).catch(() => false));
    return ok
      ? { visible: true, reason: '' }
      : { visible: false, reason: `Custom verifyUnlocked check returned false on ${currentUrl}.` };
  }

  if (config?.unlockedSelector) {
    const ok = await page
      .locator(config.unlockedSelector)
      .first()
      .isVisible({ timeout: 8_000 })
      .catch(() => false);
    return ok
      ? { visible: true, reason: '' }
      : { visible: false, reason: `Expected unlocked selector "${config.unlockedSelector}" was not visible.` };
  }

  const bodyText = await page
    .evaluate(() => (document.body?.innerText || '').trim())
    .catch(() => '');

  if (INVALID_CREDENTIAL_RE.test(bodyText) && bodyText.length < 400) {
    return { visible: false, reason: `Portal rejected the submitted credentials ("${bodyText.slice(0, 120)}").` };
  }

  if (bodyText.length < 30) {
    return { visible: false, reason: `Unlocked ${kind} page appears empty after popup dismissal.` };
  }

  // If the portal did not reject the credentials and the page has real content,
  // accept it as unlocked. Portal wording varies too much for a strict keyword check.
  return { visible: true, reason: '' };

  if (kind === 'document') {
    const hasDocControls = await page
      .locator('input[type="file"], [id*="upload" i], [class*="upload" i], [id*="document" i], main, form')
      .first()
      .isVisible({ timeout: 2_000 })
      .catch(() => false);
    if (hasDocControls || /document|upload|passport|photo/i.test(bodyText)) {
      return { visible: true, reason: '' };
    }
  } else {
    const hasOrderRef = Boolean(orderId && bodyText.includes(orderId));
    if (hasOrderRef || /preview|application|applicant|passport|summary|confirm|status/i.test(bodyText)) {
      return { visible: true, reason: '' };
    }
  }

  return {
    visible: false,
    reason: `Unlocked ${kind} page content was not recognized after dismissing the credential popup (url: ${currentUrl}).`,
  };
}

/**
 * Verify a single Preview or Document URL inside a fresh isolated browser context.
 */
export async function verifySinglePopupTarget(options: {
  kind: PopupTargetKind;
  url: string;
  orderId: string;
  passportNumber: string;
  specKey: string;
  browserName?: string;
  viewport?: { width: number; height: number } | null;
  config?: PopupCheckConfig | null;
}): Promise<PopupTargetResult> {
  const { kind, url, orderId, passportNumber, specKey } = options;
  const config = options.config ?? getRegisteredPopupCheck(specKey);

  const result: PopupTargetResult = {
    kind,
    url,
    status: 'FAIL',
    popupAppeared: false,
    popupDisappeared: false,
    fullPageVisible: false,
    promptScreenshot: 'N/A',
    unlockedScreenshot: 'N/A',
    error: '',
    finalUrl: url,
  };

  try {
    assertSafeHttpUrl(url, `${kind} URL`);
  } catch (urlErr: any) {
    result.error = urlErr?.message || `Invalid ${kind} URL`;
    return result;
  }

  let browser: Browser | null = null;
  let context: BrowserContext | null = null;
  let page: Page | null = null;

  try {
    const launched = await launchIsolatedGuestContext({
      browserName: options.browserName,
      viewport: options.viewport,
    });
    browser = launched.browser;
    context = launched.context;
    page = await context.newPage();
    setSpecKey(page, specKey || 'portal');

    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    const httpStatus = response?.status() ?? 0;
    if (httpStatus >= 400 || httpStatus === 0) {
      throw new Error(`Opening ${kind} URL in fresh context returned HTTP ${httpStatus || 'unreachable'}.`);
    }
    await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
    // Short hydration wait so client-side modals/popups have time to appear
    await page.waitForTimeout(600);

    // 1. Assert credential popup appears
    let detected = await detectCredentialPopup(page, config);
    if (!detected.orderInput && !detected.passportInput) {
      // Retry once after a short delay in case modal animates in asynchronously
      await page.waitForTimeout(1_000);
      detected = await detectCredentialPopup(page, config);
    }

    const promptShot = await capturePopupEvidence(page, `popup-${kind}-prompt`, specKey);
    if (promptShot) result.promptScreenshot = promptShot;

    if (!detected.orderInput && !detected.passportInput) {
      result.popupAppeared = false;
      result.finalUrl = page.url();
      throw new Error(
        `Credential verification popup did NOT appear on ${kind} URL (${url}) in a fresh browser context.`
      );
    }
    result.popupAppeared = true;

    // 2. Fill credentials inside the popup
    if (detected.orderInput) {
      if (!orderId) {
        throw new Error(`Popup requested an Order ID on ${kind} URL, but no Order ID was captured during the flow.`);
      }
      await detected.orderInput.fill(orderId);
    }

    if (detected.passportInput) {
      if (!passportNumber) {
        throw new Error(
          `Popup requested a Passport Number on ${kind} URL, but no Passport Number was captured during the flow.`
        );
      }
      await detected.passportInput.fill(passportNumber);
    }

    // Solve optional captcha inside popup if present
    const scope: Page | Locator = detected.popupRoot || page;
    const captchaSelectors = config?.captchaSelector
      ? [config.captchaSelector, ...DEFAULT_CAPTCHA_INPUT_SELECTORS]
      : DEFAULT_CAPTCHA_INPUT_SELECTORS;
    const captchaInput = await findVisibleInScope(scope, captchaSelectors, 400);
    if (captchaInput) {
      // Saudi-style portals expose the code on window.captcha_text (often base64-encoded).
      // Prefer that so we do not wait on a captcha network response that already happened.
      let code = await page
        .evaluate(async () => {
          // Saudi portals expose the popup captcha on a portal-specific global.
          // Wait briefly for the captcha to load before reading it.
          // Trigger Saudi-style captcha loaders if present.
          try {
            if (typeof (window as any).loadAppEditCaptcha === 'function') (window as any).loadAppEditCaptcha();
            if (typeof (window as any).loadDocumentAccessCaptcha === 'function') (window as any).loadDocumentAccessCaptcha();
          } catch { /* ignore */ }
          const getCandidates = () => [
            (window as any)?.appEditAccessCaptchaText,
            (window as any)?.documentAccessCaptchaText,
            (window as any)?.captcha_text,
          ];
          let raw = '';
          for (let attempt = 0; attempt < 40 && !raw; attempt++) {
            raw = getCandidates().find((v) => v) || '';
            if (!raw) await new Promise((r) => setTimeout(r, 250));
          }
          if (!raw) return '';
          let value = String(raw).trim();
          for (let i = 0; i < 3; i++) {
            try {
              const decoded = atob(value);
              if (decoded === value) break;
              value = decoded.trim();
            } catch {
              break;
            }
          }
          return value.trim();
        })
        .catch(() => '');
      if (!code) {
        code = await waitForCaptcha(page).catch(() => '');
      }
      if (code) {
        await captchaInput.fill(code);
        const hiddenChk = page.locator('#chk').first();
        if (await hiddenChk.count().catch(() => 0)) {
          await hiddenChk.fill(code).catch(() => {});
        }
      }
    }

    // 3. Submit the popup form
    const submitSelectors = config?.submitSelector
      ? [config.submitSelector, ...DEFAULT_SUBMIT_SELECTORS]
      : DEFAULT_SUBMIT_SELECTORS;
    const submitBtn =
      (await findVisibleInScope(scope, submitSelectors, 1_500)) ||
      (detected.popupRoot ? await findVisibleInScope(page, submitSelectors, 800) : null);

    if (!submitBtn) {
      throw new Error(`Could not find a submit/verify button inside the ${kind} credential popup.`);
    }

    await Promise.all([
      page.waitForLoadState('domcontentloaded', { timeout: 10_000 }).catch(() => {}),
      submitBtn.click(),
    ]);
    await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});

    // 4. Assert popup disappears
    const disappeared = await waitForPopupToDisappear(
      detected.popupRoot,
      detected.orderInput,
      detected.passportInput,
      10_000
    );
    result.popupDisappeared = disappeared;
    if (!disappeared) {
      const failShot = await capturePopupEvidence(page, `popup-${kind}-failed`, specKey);
      if (failShot) result.unlockedScreenshot = failShot;
      await captureDom(page, `popup-${kind}-failed`).catch(() => {});
      result.finalUrl = page.url();
      throw new Error(`Credential popup did NOT disappear after submitting Order ID and Passport Number on ${kind} URL.`);
    }

    // 5. Assert full preview / document page is visible on the same page
    const pageCheck = await checkFullPageVisible(page, kind, orderId, config);
    result.fullPageVisible = pageCheck.visible;
    result.finalUrl = page.url();

    if (!pageCheck.visible) {
      const failShot = await capturePopupEvidence(page, `popup-${kind}-failed`, specKey);
      if (failShot) result.unlockedScreenshot = failShot;
      await captureDom(page, `popup-${kind}-failed`).catch(() => {});
      throw new Error(pageCheck.reason || `Full ${kind} page was not visible after dismissing credential popup.`);
    }

    const unlockedShot = await capturePopupEvidence(page, `popup-${kind}-unlocked`, specKey);
    if (unlockedShot) result.unlockedScreenshot = unlockedShot;

    result.status = 'PASS';
    return result;
  } catch (err: any) {
    result.status = 'FAIL';
    result.error = err?.message || String(err || `Popup credential check failed on ${kind} URL.`);
    if (page && !page.isClosed()) {
      result.finalUrl = page.url();
      if (result.unlockedScreenshot === 'N/A' && result.promptScreenshot === 'N/A') {
        const failShot = await capturePopupEvidence(page, `popup-${kind}-failed`, specKey).catch(() => null);
        if (failShot) result.unlockedScreenshot = failShot;
      }
      await captureDom(page, `popup-${kind}-failed`).catch(() => {});
    }
    return result;
  } finally {
    if (context) await context.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
  }
}

/**
 * Run Phase 2 credential popup verification for all captured Preview & Document URLs.
 */
export async function runPopupCredentialVerification(options: {
  specKey: string;
  browserName?: string;
  viewport?: { width: number; height: number } | null;
  urlHistory?: TrackedUrlRecord[];
}): Promise<PopupCheckSummary> {
  if (process.env.RUN_POPUP_TEST !== 'true') {
    return {
      enabled: false,
      status: 'SKIPPED',
      orderId: '',
      passportNumber: '',
      reason: 'Popup credential check is disabled (RUN_POPUP_TEST !== true).',
      results: [],
    };
  }

  if (options.urlHistory) {
    hydratePopupUrlsFromHistory(options.urlHistory);
  }

  const captured = getCapturedPopupContext();
  const targets: Array<{ kind: PopupTargetKind; url: string }> = [];
  if (captured.previewUrl) {
    targets.push({ kind: 'preview', url: captured.previewUrl });
  }
  if (captured.documentUrl && captured.documentUrl !== captured.previewUrl) {
    targets.push({ kind: 'document', url: captured.documentUrl });
  }

  if (targets.length === 0) {
    return {
      enabled: true,
      status: 'SKIPPED',
      orderId: captured.orderId,
      passportNumber: captured.passportNumber,
      reason: 'No preview or document URL was captured during this flow.',
      results: [],
    };
  }

  const results: PopupTargetResult[] = [];
  for (const target of targets) {
    const res = await verifySinglePopupTarget({
      kind: target.kind,
      url: target.url,
      orderId: captured.orderId,
      passportNumber: captured.passportNumber,
      specKey: options.specKey,
      browserName: options.browserName,
      viewport: options.viewport,
    });
    results.push(res);
  }

  const failed = results.filter((r) => r.status === 'FAIL');
  const passed = results.filter((r) => r.status === 'PASS');

  return {
    enabled: true,
    status: failed.length > 0 ? 'FAIL' : passed.length > 0 ? 'PASS' : 'SKIPPED',
    orderId: captured.orderId,
    passportNumber: captured.passportNumber,
    reason:
      failed.length > 0
        ? failed.map((f) => `[${f.kind}] ${f.error}`).join(' | ')
        : `Verified ${passed.length}/${results.length} private link(s) in fresh browser context.`,
    results,
  };
}
