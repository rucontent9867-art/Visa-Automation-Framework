/**
 * utils/directUrlVerifier.ts
 *
 * Universal Direct URL Verification Engine for Playwright Test Framework.
 *
 * Standard Workflow:
 *   1. Extracts or receives the Order ID from the current application stage.
 *   2. Before clicking any Submit, Continue, Save and Continue, or related button:
 *      Opens status and resume URLs (e.g. /visa-status/ and /complete-partially/)
 *      in separate browser tabs.
 *   3. Enters Order ID, resolves Captcha if required, waits for network loading
 *      using the framework's networkidle mechanism with 5s timeout fallback.
 *   4. Captures screenshot of each resulting page with naming: `${stageName}-${target.slug}`.
 *   5. Closes all newly opened tabs and returns execution safely to the original tab.
 *
 * Applicable across all visa portals (Azerbaijan, Bahrain, Egypt, Turkey, etc.).
 */

import { Page, Locator } from '@playwright/test';
import { captureScreenshot } from './screenshot';
import { waitForCaptcha as defaultWaitForCaptcha } from './captcha/captchaHelper';
import { recordCustomUrl } from './urlTracker';
import { recordPopupCredentials, recordPopupTarget } from './popupCredentialVerifier';

export interface DirectUrlTarget {
  slug: string;
  url: string;
}

export interface DirectUrlVerificationOptions {
  /**
   * Order ID copied from the current page. If omitted, automatic DOM extraction is attempted.
   */
  orderId?: string;

  /**
   * Optional custom selector to locate the Order ID on the main application page.
   */
  orderIdSelector?: string;

  /**
   * Current application stage (e.g. 'preview', 'document-upload', 'payment').
   */
  stageName: 'preview' | 'document-upload' | 'payment' | string;

  /**
   * Target verification URLs or slugs. If strings are passed, relative paths (e.g. '/visa-status/')
   * will be automatically resolved against the main page origin.
   * Default: ['/visa-status/', '/complete-partially/']
   */
  urls?: Array<string | DirectUrlTarget>;

  /**
   * Alias for urls parameter.
   */
  relativeUrls?: Array<string | DirectUrlTarget>;

  /**
   * Captcha handler fixture or boolean flag if the status page employs bot protection.
   */
  waitForCaptcha?: boolean | ((page: Page) => Promise<string>);

  /**
   * Network idle timeout fallback in milliseconds (default: 5000ms).
   */
  networkIdleTimeoutMs?: number;

  /**
   * Passport number the lookup form asks for (same value typed into the application).
   * Filled only when `customSelectors.passportInput` matches a field on that page, so
   * portals whose lookup takes an Order ID alone are unaffected.
   */
  passportNumber?: string;

  /**
   * Custom selectors for input fields and action buttons on the verification page.
   */
  customSelectors?: {
    orderInput?: string;
    passportInput?: string;
    captchaInput?: string;
    submitBtn?: string;
  };
}

export interface VerificationRecord {
  stage: string;
  slug: string;
  url: string;
  /** The page the lookup actually landed on (what the screenshot shows). */
  resolvedUrl?: string;
  success: boolean;
  screenshot: string | null;
  error?: string;
}

export interface DirectUrlVerificationResult {
  stage: string;
  orderId: string;
  results: Array<{
    slug: string;
    url: string;
    success: boolean;
    screenshot: string | null;
    error?: string;
    resolvedUrl?: string;
    resolvedStagePage?: string;
  }>;
}

/**
 * Smart DOM extractor for Order ID across various portal structures.
 */
export async function extractOrderId(page: Page, customSelector?: string): Promise<string> {
  if (!page || page.isClosed()) return '';

  const candidateSelectors = [
    ...(customSelector ? [customSelector] : []),
    '#order_id_spn',
    '#order_id',
    '[data-order-id]',
    'span[id*="order"]',
    'b[id*="order"]',
    'strong[id*="order"]',
    'input[name="order_id"]',
    'input[name="orderId"]',
    '#application_id',
    '#tracking_number'
  ];

  for (const sel of candidateSelectors) {
    try {
      const loc = page.locator(sel).first();
      if (await loc.isVisible({ timeout: 1200 }).catch(() => false)) {
        const text = (await loc.textContent().catch(() => '')) || (await loc.inputValue().catch(() => ''));
        const cleaned = text?.trim();
        if (cleaned && cleaned.length >= 3) {
          const tokens = cleaned.match(/[A-Z0-9_-]{3,32}/gi) || [];
          const validId = tokens.find(t => /\d/.test(t));
          if (validId) {
            recordPopupCredentials({ orderId: validId });
            return validId;
          }
        }
      }
    } catch {
      // Continue searching
    }
  }

  // Regex fallback over page body
  try {
    const pageText = await page.evaluate(() => document.body?.innerText || '');
    const match = pageText.match(/(?:Order\s*(?:ID|Number|No|#)|Application\s*(?:ID|No|#))\s*[:#-]?\s*([A-Za-z0-9_-]*\d[A-Za-z0-9_-]*)/i);
    if (match && match[1] && match[1].trim().length >= 3) {
      const found = match[1].trim();
      recordPopupCredentials({ orderId: found });
      return found;
    }
  } catch {
    // Ignore regex fallback error
  }

  return '';
}

// ── Universal lookup-form driving ───────────────────────────────────
// Portals name their lookup fields differently (`#order_id`, `#application_id`,
// `#temporary_application_id`, …) and their submit controls differently (`#check_status_btn`,
// `#btn-login`, …). These lists cover every shape seen across the portals plus a heuristic
// fallback, so a spec does not have to pass customSelectors to get the *result* page
// screenshot instead of the lookup form it was typed into.
const ORDER_INPUT_SELECTORS = [
  '#application_id_status',
  '#temporary_application_id',
  '#application_id',
  '#order_id_status',
  '#order_id',
  '#orderNumber',
  'input[name="application_id_status"]',
  'input[name="temporary_application_id"]',
  'input[name="application_id"]',
  'input[name="order_id"]',
  'input[name="orderId"]',
  'input[name="reference"]',
  'input[name="tracking_number"]',
  'input[placeholder*="order id" i]',
  'input[placeholder*="order" i]',
  'input[placeholder*="application" i]',
  'input[placeholder*="reference" i]',
];

const PASSPORT_INPUT_SELECTORS = [
  '#passport_no_status',
  '#passport_no',
  'input[name="passport_no"]',
  'input[name*="passport" i]',
  'input[id*="passport" i]',
  'input[placeholder*="passport" i]',
];

const CAPTCHA_INPUT_SELECTORS = [
  '#chk',
  '#inp_c',
  '#captcha',
  '#captcha_2',
  '#security_code',
  'input[name="captcha"]',
  'input[name*="captcha" i]',
  'input[id*="captcha" i]',
  'input[placeholder*="captcha" i]',
  'input[placeholder*="code" i]',
];

// Controls that can only be the lookup submit. Safe to match anywhere on the page.
const SUBMIT_SELECTORS_STRICT = [
  '#check_status_btn',
  '#check_status',
  '[name="check_status"]',
  '#complete_partially_btn',
  '#complete_partial_btn',
  '[name="complete_partially_filled"]',
  '#complete_btn',
  '#resume_btn',
  '#submitBtn',
  '#btn-login',
  'button:has-text("Check Visa Status")',
  'button:has-text("Check Application Status")',
  'button:has-text("Track Your Application")',
  'button:has-text("Track Application")',
  'button:has-text("Track eVisa")',
  'button:has-text("Visa Application Status")',
  'button:has-text("Application Status")',
  'button:has-text("Check Status")',
  'button:has-text("View Status")',
  'button:has-text("Get Status")',
  'button:has-text("Continue Application")',
  'button:has-text("Complete Application")',
  'button:has-text("Resume Application")',
  'button:has-text("Complete Partially")',
  'a:has-text("Check Status")',
  'a:has-text("Track Application")',
  'input[type="submit"]',
];

// Generic words that are only trustworthy inside the form that holds the Order ID field
// (outside it they are usually the header "Search" or a newsletter "Submit").
const SUBMIT_SELECTORS_GENERIC = [
  'button:has-text("Submit")',
  'button:has-text("Search")',
  'button:has-text("Check")',
  'button:has-text("Track")',
  'button[type="submit"]',
];

async function firstVisible(
  root: Page | Locator,
  selectors: string[],
  perSelectorTimeout = 1200
): Promise<Locator | null> {
  for (const selector of selectors) {
    try {
      const loc = root.locator(selector).first();
      if (await loc.isVisible({ timeout: perSelectorTimeout }).catch(() => false)) return loc;
    } catch {
      // try the next selector
    }
  }
  return null;
}

/** Attribute heuristic for a portal whose lookup field uses an unlisted id/name. */
async function findInputByAttribute(
  tab: Page,
  pattern: RegExp,
  exclude: RegExp
): Promise<Locator | null> {
  const inputs = tab.locator('input');
  const count = await inputs.count().catch(() => 0);
  for (let i = 0; i < count; i++) {
    const loc = inputs.nth(i);
    if (!(await loc.isVisible().catch(() => false))) continue;
    const type = ((await loc.getAttribute('type').catch(() => '')) || '').toLowerCase();
    if (/hidden|password|submit|button|checkbox|radio|file|image|range|color/.test(type)) continue;
    const hay = [
      await loc.getAttribute('id').catch(() => ''),
      await loc.getAttribute('name').catch(() => ''),
      await loc.getAttribute('placeholder').catch(() => ''),
      await loc.getAttribute('aria-label').catch(() => ''),
    ]
      .filter(Boolean)
      .join(' ');
    if (exclude.test(hay)) continue;
    if (pattern.test(hay)) return loc;
  }
  return null;
}

/** The real submit control: form-scoped first, then a text scan that skips FAQ/cookie chrome. */
async function findSubmitControl(tab: Page, scope: Locator | null): Promise<Locator | null> {
  // Inside the lookup form, generic words are safe and specific controls are tried first.
  if (scope) {
    const inForm = await firstVisible(scope, [
      ...SUBMIT_SELECTORS_STRICT,
      ...SUBMIT_SELECTORS_GENERIC,
    ]);
    if (inForm) return inForm;
  }
  const pageWide = await firstVisible(tab, SUBMIT_SELECTORS_STRICT);
  if (pageWide) return pageWide;

  // Last resort: a text scan that skips FAQ/cookie chrome and never accepts a bare
  // header "Search" control.
  const candidates = tab.locator(
    'button, input[type="submit"], input[type="button"], a, [role="button"]'
  );
  const count = await candidates.count().catch(() => 0);
  for (let i = 0; i < count; i++) {
    const loc = candidates.nth(i);
    if (!(await loc.isVisible().catch(() => false))) continue;
    const inChrome = await loc
      .evaluate((el) =>
        !!el.closest('details, [class*="faq" i], [class*="accordion" i], [class*="cookie" i]')
      )
      .catch(() => false);
    if (inChrome) continue;
    const text = (
      (await loc.innerText().catch(() => '')) ||
      (await loc.getAttribute('value').catch(() => '')) ||
      ''
    ).trim();
    if (!text || text.length > 40) continue;
    const idName = `${(await loc.getAttribute('id').catch(() => '')) || ''} ${
      (await loc.getAttribute('name').catch(() => '')) || ''
    }`;
    if (
      /check\s*(visa\s*)?status|application\s*status|track|continue\s*application|complete\s*partially|retrieve|verify|login|submit/i.test(
        `${text} ${idName}`
      )
    ) {
      return loc;
    }
  }
  return null;
}

/**
 * Universal Direct URL Verification Runner.
 * Executes the stage checks in dedicated tabs and captures verification screenshots.
 */
const _verificationBuffer: VerificationRecord[] = [];

export function drainVerificationResults(): VerificationRecord[] {
  const out = [..._verificationBuffer];
  _verificationBuffer.length = 0;
  return out;
}

export async function verifyDirectUrls(
  page: Page,
  options: DirectUrlVerificationOptions
): Promise<DirectUrlVerificationResult> {
  const stageName = options.stageName || 'stage';
  const timeoutMs = options.networkIdleTimeoutMs ?? 5000;

  // 1. Determine Order ID
  let orderId = options.orderId ? options.orderId.trim() : '';
  if (!orderId) {
    orderId = await extractOrderId(page, options.orderIdSelector);
  }
  if (!orderId) {
    console.warn(`[DirectURL:${stageName}] Notice: Order ID not found on page, using placeholder 'ORDER-PENDING'`);
    orderId = 'ORDER-PENDING';
  }

  // 2. Resolve Target URLs from the current page origin (no hardcoded portal fallback)
  let origin = '';
  let currentStageUrl = '';
  try {
    const currentUrl = page.url();
    if (currentUrl && /^https?:\/\//i.test(currentUrl)) {
      currentStageUrl = currentUrl;
      origin = new URL(currentUrl).origin;
    }
  } catch {
    origin = '';
  }

  // Feed Phase 2 (Private Link Credential Popup Check) automatically from existing checkpoints
  recordPopupCredentials({
    orderId: orderId !== 'ORDER-PENDING' ? orderId : undefined,
    passportNumber: options.passportNumber,
  });
  if (currentStageUrl) {
    if (/^preview$/i.test(stageName)) {
      recordPopupTarget({
        kind: 'preview',
        url: currentStageUrl,
        orderId: orderId !== 'ORDER-PENDING' ? orderId : undefined,
        passportNumber: options.passportNumber,
      });
    } else if (/^document/i.test(stageName)) {
      recordPopupTarget({
        kind: 'document',
        url: currentStageUrl,
        orderId: orderId !== 'ORDER-PENDING' ? orderId : undefined,
        passportNumber: options.passportNumber,
      });
    }
  }

  const rawTargets = (options.urls && options.urls.length > 0)
    ? options.urls
    : (options.relativeUrls && options.relativeUrls.length > 0)
    ? options.relativeUrls
    : ['/visa-status/', '/complete-partially/'];

  const results: DirectUrlVerificationResult['results'] = [];
  const normalizedTargets: Array<DirectUrlTarget & { resolveError?: string }> = rawTargets.map((item) => {
    try {
      if (typeof item === 'string') {
        const trimmed = item.trim();
        let fullUrl = trimmed;
        if (!/^https?:\/\//i.test(trimmed)) {
          if (!origin) {
            return {
              slug: trimmed.replace(/^\/+|\/+$/g, '').replace(/[\/\.]/g, '-') || 'status-check',
              url: trimmed,
              resolveError: `Cannot resolve relative verification URL "${trimmed}": current page has no HTTP(S) origin.`,
            };
          }
          fullUrl = trimmed.startsWith('/') ? `${origin}${trimmed}` : `${origin}/${trimmed}`;
        }
        const urlObj = new URL(fullUrl);
        const cleanPath = urlObj.pathname.replace(/^\/+|\/+$/g, '').replace(/[\/\.]/g, '-');
        const slug = cleanPath || 'status-check';
        return { slug, url: fullUrl };
      }
      if (item && typeof item.url === 'string') {
        const trimmed = item.url.trim();
        let fullUrl = trimmed;
        if (!/^https?:\/\//i.test(trimmed)) {
          if (!origin) {
            return {
              slug: item.slug || 'status-check',
              url: trimmed,
              resolveError: `Cannot resolve relative verification URL "${trimmed}": current page has no HTTP(S) origin.`,
            };
          }
          fullUrl = trimmed.startsWith('/') ? `${origin}${trimmed}` : `${origin}/${trimmed}`;
        }
        new URL(fullUrl);
        return { slug: item.slug || 'status-check', url: fullUrl };
      }
      return { slug: 'status-check', url: '', resolveError: 'Invalid verification target entry' };
    } catch (urlErr: any) {
      return {
        slug: typeof item === 'string' ? 'status-check' : (item?.slug || 'status-check'),
        url: typeof item === 'string' ? item : String(item?.url || ''),
        resolveError: `Invalid verification URL: ${urlErr?.message || String(urlErr)}`,
      };
    }
  });

  console.log(`[DirectURL:${stageName}] Initiating verification for Order ID: "${orderId}" across ${normalizedTargets.length} URLs`);

  const captchaWaitMs = (() => {
    const raw = parseInt(process.env.CAPTCHA_CLEAR_TIMEOUT_MS || '', 10);
    return Number.isFinite(raw) && raw >= 0 ? raw : 20000;
  })();

  // 3. Process each URL in a separate tab
  for (const target of normalizedTargets) {
    if (target.resolveError) {
      results.push({
        slug: target.slug,
        url: target.url,
        success: false,
        screenshot: null,
        error: target.resolveError,
      });
      continue;
    }

    let tab: Page | null = null;
    let resultTab: Page | null = null;
    let screenshotPath: string | null = null;
    let resolvedUrl: string | undefined;
    let success = false;
    let errorMsg: string | undefined;

    try {
      tab = await page.context().newPage();

      // Attach captcha listener before navigation if available
      let captchaPromise: Promise<string> | null = null;
      if (typeof options.waitForCaptcha === 'function') {
        captchaPromise = options.waitForCaptcha(tab).catch(err => {
          console.log(`[DirectURL:${stageName}:${target.slug}] Captcha listener notice: ${err.message}`);
          return '';
        });
      } else if (options.waitForCaptcha === true) {
        captchaPromise = defaultWaitForCaptcha(tab).catch(err => {
          console.log(`[DirectURL:${stageName}:${target.slug}] Default captcha helper notice: ${err.message}`);
          return '';
        });
      }

      // Navigate to target URL
      console.log(`[DirectURL:${stageName}:${target.slug}] Opening tab: ${target.url}`);
      const response = await tab.goto(target.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      const statusCode = response?.status() ?? 0;
      if (!response || statusCode < 200 || statusCode >= 400) {
        throw new Error(`HTTP ${statusCode} for ${target.url}`);
      }
      try {
        recordCustomUrl(page, target.url, `Direct Verification (${stageName}): ${target.slug}`);
      } catch {}

      // Networkidle wait with 5-second timeout fallback
      try {
        await tab.waitForLoadState('networkidle', { timeout: timeoutMs });
      } catch {
        console.log(`[DirectURL:${stageName}:${target.slug}] Network did not go idle within ${timeoutMs}ms, continuing`);
      }

      // Enter Order ID — explicit selector first, then the universal list, then a heuristic.
      let orderInput = options.customSelectors?.orderInput
        ? await firstVisible(tab, [options.customSelectors.orderInput], 4000)
        : null;
      if (!orderInput) orderInput = await firstVisible(tab, ORDER_INPUT_SELECTORS, 2500);
      if (!orderInput) {
        orderInput = await findInputByAttribute(
          tab,
          /order|application|appl|reference|track|token/i,
          /captcha|capt|chk|inp_c|security|\bcode\b|email|password/i
        );
      }
      if (orderInput) {
        await orderInput.fill(orderId);
        console.log(`[DirectURL:${stageName}:${target.slug}] Filled Order ID "${orderId}"`);
      } else {
        console.log(`[DirectURL:${stageName}:${target.slug}] No Order ID input field detected on ${target.slug}`);
      }

      // Enter the Passport number when that lookup form asks for it. Opt-in: only the
      // portals that pass customSelectors.passportInput have such a field, so no other
      // script's lookups change behaviour.
      if (options.passportNumber) {
        let passportInput = options.customSelectors?.passportInput
          ? await firstVisible(tab, [options.customSelectors.passportInput], 2000)
          : null;
        if (!passportInput) passportInput = await firstVisible(tab, PASSPORT_INPUT_SELECTORS, 1500);
        if (passportInput) {
          await passportInput.fill(options.passportNumber);
          console.log(
            `[DirectURL:${stageName}:${target.slug}] Filled Passport number "${options.passportNumber}".`
          );
        } else {
          console.log(`[DirectURL:${stageName}:${target.slug}] No Passport input field on ${target.slug}`);
        }
      }

      // Complete Captcha if present
      if (captchaPromise) {
        const captchaInput = options.customSelectors?.captchaInput
          ? await firstVisible(tab, [options.customSelectors.captchaInput], 2500)
          : await firstVisible(tab, CAPTCHA_INPUT_SELECTORS, 2000);
        if (captchaInput) {
          console.log(`[DirectURL:${stageName}:${target.slug}] Waiting for Captcha resolution...`);
          const captchaCode = await Promise.race([
            captchaPromise,
            new Promise<string>((resolve) => setTimeout(() => resolve(''), captchaWaitMs))
          ]);
          if (captchaCode) {
            await captchaInput.fill(captchaCode);
            console.log(`[DirectURL:${stageName}:${target.slug}] Filled Captcha code.`);
          }
        }
      }

      // Submit lookup form safely: only submit if a valid, existing Order ID is present.
      // This protects live databases against blank queries or creating unwanted application drafts.
      //
      // After the click the portal can do one of three things, and the screenshot must show
      // the *resulting* page, never the lookup form:
      //   a) navigate the same tab to the real stage page (preview / document-upload / payment)
      //   b) open the result in a new tab/popup (window.open or target=_blank)
      //   c) render the result in-page via AJAX without changing the URL
      // So follow the popup if one appears, otherwise wait for the same tab to navigate, then
      // settle on whichever page actually holds the result before capturing.
      let captureTarget: Page = tab;
      if (orderId && orderId !== 'ORDER-PENDING') {
        const formScope = orderInput
          ? await (async () => {
              const form = orderInput!.locator('xpath=ancestor::form[1]').first();
              return (await form.count().catch(() => 0)) > 0 ? form : null;
            })()
          : null;
        const submitBtn = options.customSelectors?.submitBtn
          ? (await firstVisible(formScope || tab, [options.customSelectors.submitBtn], 2500)) ||
            (await firstVisible(tab, [options.customSelectors.submitBtn], 2500))
          : await findSubmitControl(tab, formScope);
        if (submitBtn) {
          console.log(`[DirectURL:${stageName}:${target.slug}] Submitting status/check form for Order ID: ${orderId}...`);
          const urlBefore = tab.url();
          const popupPromise = tab.waitForEvent('popup', { timeout: 10000 }).catch(() => null);
          const navigationPromise = tab
            .waitForURL((u) => u.toString() !== urlBefore, { timeout: 10000 })
            .then(() => 'navigated' as const)
            .catch(() => 'none' as const);
          await submitBtn.click();

          // Whichever happens first decides where the result lives. Racing them avoids a
          // fixed wait when the portal navigates or opens a popup immediately.
          const outcome = await Promise.race([
            popupPromise.then((p) => ({ popup: p, navigated: false })),
            navigationPromise.then((state) => ({ popup: null as Page | null, navigated: state === 'navigated' })),
          ]);

          if (outcome.popup) {
            resultTab = outcome.popup;
            captureTarget = outcome.popup;
            console.log(`[DirectURL:${stageName}:${target.slug}] Result opened in a new tab: ${outcome.popup.url()}`);
            try {
              await outcome.popup.waitForLoadState('domcontentloaded', { timeout: 30000 });
            } catch {
              // keep going; the URL wait below still settles
            }
            // A popup page can be reported before its document commits; wait for a real URL.
            if (!outcome.popup.url() || outcome.popup.url() === 'about:blank') {
              try {
                await outcome.popup.waitForURL((u) => !!u && u.toString() !== 'about:blank', { timeout: 15000 });
              } catch {
                // in-page result; the load-state wait below covers it
              }
            }
          } else if (outcome.navigated) {
            console.log(`[DirectURL:${stageName}:${target.slug}] Same tab navigated to: ${tab.url()}`);
          } else {
            console.log(`[DirectURL:${stageName}:${target.slug}] No popup or navigation after submit, reading the in-page result`);
          }

          // Let the resulting page finish loading and paint before the capture.
          try {
            await captureTarget.waitForLoadState('networkidle', { timeout: timeoutMs });
          } catch {
            // Timeout fallback
          }
        }
      } else {
        console.log(`[DirectURL:${stageName}:${target.slug}] Skipping form submit because Order ID is not yet assigned (preserves database integrity).`);
      }

      // Settle and capture screenshot named: ${stageName}-${target.slug}, on the page the
      // click actually produced (popup, navigated tab, or updated in-page result).
      const screenshotName = `${stageName}-${target.slug}`.toLowerCase().replace(/[^a-z0-9_-]/g, '-');
      if (!captureTarget.isClosed()) {
        await captureTarget.waitForTimeout(1500).catch(() => {});
        resolvedUrl = captureTarget.url();
        screenshotPath = await captureScreenshot(captureTarget, screenshotName).catch(() => null);
      } else {
        resolvedUrl = target.url;
      }
      console.log(
        `[DirectURL:${stageName}:${target.slug}] Screenshot saved: ${screenshotName}.png (page: ${resolvedUrl})`
      );

      success = true;
    } catch (err: any) {
      errorMsg = err.message || String(err);
      console.warn(`[DirectURL:${stageName}:${target.slug}] Verification encountered error: ${errorMsg}`);
    } finally {
      // Close any popup the lookup opened, then the form tab, and return focus to the main page.
      if (resultTab && !resultTab.isClosed()) {
        try {
          await resultTab.close();
        } catch (closeErr: any) {
          console.error(`[DirectURL] Error closing result tab:`, closeErr.message);
        }
      }
      if (tab && !tab.isClosed()) {
        try {
          await tab.close();
          console.log(`[DirectURL:${stageName}:${target.slug}] Closed tab and returned to main application.`);
        } catch (closeErr: any) {
          console.error(`[DirectURL] Error closing tab:`, closeErr.message);
        }
      }
    }

    results.push({
      slug: target.slug,
      url: target.url,
      success,
      screenshot: screenshotPath,
      resolvedUrl,
      error: errorMsg
    });
  }

  for (const r of results) {
    _verificationBuffer.push({
      stage: stageName,
      slug: r.slug,
      url: r.url,
      resolvedUrl: r.resolvedUrl,
      success: r.success,
      screenshot: r.screenshot,
      error: r.error,
    });
  }

  return {
    stage: stageName,
    orderId,
    results
  };
}
