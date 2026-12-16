/**
 * utils/screenshot.ts
 *
 * Reusable screenshot capture utility for test automation scripts.
 * 
 * Usage in test scripts:
 *   await captureScreenshot(page, 'home-page');
 *   await captureScreenshot(page, 'application-form');
 *   await captureScreenshot(page, 'payment-page');
 */

import { Page } from '@playwright/test';
import path from 'path';
import fs from 'fs';

// Global execution-level store for captured screenshots in current test process
declare global {
  var __capturedScreenshots__: string[];
}

if (!globalThis.__capturedScreenshots__) {
  globalThis.__capturedScreenshots__ = [];
}

// Concurrency-safe spec key store: keyed by Page so screenshots land in the correct
// spec folder even when multiple tests share a worker process.
const specKeyByPage = new WeakMap<any, string>();

export function setSpecKey(page: any, specKey: string): void {
  if (page) specKeyByPage.set(page, specKey);
}

export function getSpecKey(page: any): string {
  if (!page) return process.env.CURRENT_SPEC_KEY || 'general';
  if (specKeyByPage.has(page)) return specKeyByPage.get(page) as string;
  // Walk up to the opener page for popups/new tabs.
  try {
    const opener = typeof page.opener === 'function' ? page.opener() : null;
    if (opener) {
      const k = getSpecKey(opener);
      if (k && k !== 'general') {
        specKeyByPage.set(page, k);
        return k;
      }
    }
  } catch {
    /* ignore */
  }
  return process.env.CURRENT_SPEC_KEY || 'general';
}

// ── Narrow masks for volatile fields (order ids, dates, captchas) ──────────────────
// Rules live in visual-baselines/masks.json: { namePattern?, selectors[] } per spec. A rule is
// skipped when the capture name does not match namePattern. Mass-masking is refused: a selector
// that is a whole page/section (body, html, main, #app, form, section, article, * ) is ignored,
// and so is anything deeper than four combinators.
const WIDE_SELECTOR = /^(body|html|main|#app|#root|form|section|article|div|\*)$/i;

let maskCache: { mtime: number; config: any } | null = null;

export function loadMaskConfig(): any {
  try {
    const file = path.join(process.cwd(), 'visual-baselines', 'masks.json');
    const stat = fs.statSync(file);
    if (maskCache && maskCache.mtime === stat.mtimeMs) return maskCache.config;
    const config = JSON.parse(fs.readFileSync(file, 'utf8'));
    maskCache = { mtime: stat.mtimeMs, config };
    return config;
  } catch {
    return null;
  }
}

/** Locators to mask for one capture. Missing rules mean "mask nothing". */
export function masksFor(page: Page, specKey: string, captureName: string): any[] {
  const config = loadMaskConfig();
  if (!config) return [];
  const rules: Array<{ namePattern?: string; selectors?: string[] }> = [];
  if (config.defaults && Array.isArray(config.defaults.captures)) rules.push(...config.defaults.captures);
  const spec = config.specs && config.specs[specKey];
  if (spec && Array.isArray(spec.captures)) rules.push(...spec.captures);

  const selectors: string[] = [];
  for (const rule of rules) {
    if (rule && rule.namePattern) {
      try {
        if (!new RegExp(rule.namePattern, 'i').test(captureName)) continue;
      } catch {
        continue; // a broken pattern must not break the capture
      }
    }
    for (const raw of rule && Array.isArray(rule.selectors) ? rule.selectors : []) {
      const selector = String(raw || '').trim();
      if (!selector || WIDE_SELECTOR.test(selector)) continue;
      if (selector.split(/\s*[>+~]\s*|\s+/).filter(Boolean).length > 4) continue;
      if (!selectors.includes(selector)) selectors.push(selector);
    }
  }
  return selectors.map((selector) => page.locator(selector));
}

// ── Captcha gate ─────────────────────────────────────────────────────────────────
// A reCAPTCHA / hCaptcha challenge renders on top of the page and dims it, so a capture taken
// while it is up shows the widget instead of the page. Such an image is useless as evidence and
// poisons a visual baseline, so we wait for the solver extension to clear it and skip the capture
// entirely if it is still there afterwards.
const CAPTCHA_CHALLENGE_SELECTORS = [
  'iframe[title*="recaptcha challenge" i]:visible',
  'iframe[src*="hcaptcha"][src*="challenge" i]:visible',
  'iframe[src*="recaptcha"][src*="bframe" i]:visible',
  '.g-recaptcha-bubble-zone:visible',
];

function captchaClearTimeoutMs(): number {
  const raw = parseInt(process.env.CAPTCHA_CLEAR_TIMEOUT_MS || '', 10);
  return Number.isFinite(raw) && raw >= 0 ? raw : 20000;
}

/** True while a captcha challenge widget is visible on the page. */
export async function isCaptchaChallengeVisible(page: Page): Promise<boolean> {
  for (const selector of CAPTCHA_CHALLENGE_SELECTORS) {
    try {
      if (await page.locator(selector).first().isVisible({ timeout: 200 }).catch(() => false)) {
        return true;
      }
    } catch {
      /* a selector Playwright rejects must not break the capture */
    }
  }
  return false;
}

/**
 * Waits for a captcha challenge to clear (the extension solves it), up to the configured
 * timeout. Returns true when the page is free of a challenge.
 */
export async function waitForCaptchaToClear(page: Page, timeoutMs = captchaClearTimeoutMs()): Promise<boolean> {
  if (!(await isCaptchaChallengeVisible(page))) return true;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await page.waitForTimeout(500);
    if (!(await isCaptchaChallengeVisible(page))) return true;
  }
  return false;
}

/**
 * Captures a named screenshot if Screenshot Capture mode is enabled in dashboard settings.
 *
 * When Screenshot Capture is OFF:
 *   - Ignores screenshot capture code immediately
 *   - Creates zero screenshot files or folders
 *   - Returns null
 *
 * When Screenshot Capture is ON:
 *   - Saves screenshot under: screenshots/<timestamp>/<spec-name>/<screenshotName>.png
 *   - Preserves screenshot name supplied by user
 *   - Does not overwrite screenshots from previous executions
 *   - Returns the relative screenshot path for reporting
 *
 * @param page Playwright Page instance
 * @param screenshotName Descriptive name supplied by user (e.g., 'home-page', 'application-form')
 * @returns Promise<string | null> Relative screenshot path or null if disabled/skipped
 */
export async function captureScreenshot(page: Page, screenshotName: string, specKeyOverride?: string): Promise<string | null> {
  // Check whether Screenshot Capture is enabled in execution environment
  const isEnabled = process.env.ENABLE_SCREENSHOT_CAPTURE === 'true';
  if (!isEnabled) {
    return null;
  }

  try {
    if (!page || page.isClosed()) {
      return null;
    }

    // Get current execution session timestamp (e.g., 2026-08-09_20-15-30)
    const sessionTimestamp = process.env.SESSION_TIMESTAMP || getFallbackTimestamp();

    // Determine spec key (e.g., azerbaijan-visa)
    const specKey = (specKeyOverride && specKeyOverride.trim()) ? specKeyOverride.trim() : getSpecKey(page);

    // Clean up screenshot filename
    let cleanName = screenshotName.trim().toLowerCase().replace(/[^a-z0-9\-_]/g, '-');
    if (!cleanName.endsWith('.png')) {
      cleanName += '.png';
    }

    // Target folder structure: screenshots/<timestamp>/<spec-name>/
    const relativeDir = path.join('screenshots', sessionTimestamp, specKey);
    const fullDir = path.join(process.cwd(), relativeDir);
    fs.mkdirSync(fullDir, { recursive: true });

    const fullPath = path.join(fullDir, cleanName);
    const relativePath = '/' + path.join('screenshots', sessionTimestamp, specKey, cleanName).replace(/\\/g, '/');

    // Also mirror to reports/screenshots/ for static html report serving
    const reportsDir = path.join(process.cwd(), 'reports', 'screenshots', sessionTimestamp, specKey);
    fs.mkdirSync(reportsDir, { recursive: true });
    const reportsFullPath = path.join(reportsDir, cleanName);

    // Never photograph a captcha overlay: wait for the solver extension to clear it, and if it
    // is still up, skip the capture so no unusable image enters the report or a baseline.
    // Explicit `*-captcha` shots are the exception: there the widget *is* the evidence wanted.
    const isCaptchaEvidence = /captcha/i.test(cleanName);
    if (!isCaptchaEvidence) {
      const captchaCleared = await waitForCaptchaToClear(page);
      if (!captchaCleared) {
        console.warn(`[captureScreenshot] skipped '${screenshotName}': captcha challenge still on screen after ${captchaClearTimeoutMs()}ms`);
        return null;
      }
    }

    // Capture screenshot
    // Stable capture: animations frozen, caret hidden, CSS pixels (device scale ignored) and
    // only the narrowly configured masks, so a diff means the page changed, not the browser.
    const masks = masksFor(page, specKey, cleanName);
    const screenshotOpts = {
      path: fullPath,
      animations: 'disabled' as const,
      caret: 'hide' as const,
      scale: 'css' as const,
      ...(masks.length ? { mask: masks } : {}),
    };
    try {
      await page.screenshot({
        ...screenshotOpts,
        fullPage: true,
        timeout: 5000,
      });
    } catch {
      await page.screenshot({
        ...screenshotOpts,
        fullPage: false,
        timeout: 3000,
      });
    }

    // Copy to reports directory for static report embedding
    if (fs.existsSync(fullPath)) {
      fs.copyFileSync(fullPath, reportsFullPath);
    }

    // Record the page URL next to the images. The report prints "the URL of this capture"
    // under each screenshot; without this the only URL available for a lookup step is the
    // lookup form, which is not the page the screenshot shows.
    try {
      const sidecar = path.join(fullDir, 'captures.json');
      let byName: Record<string, string> = {};
      if (fs.existsSync(sidecar)) {
        try {
          byName = JSON.parse(fs.readFileSync(sidecar, 'utf8')) as Record<string, string>;
        } catch {
          byName = {};
        }
      }
      const curUrl = page.url();
      if (typeof curUrl === 'string' && /^https?:\/\//i.test(curUrl)) {
        byName[cleanName] = curUrl;
        fs.writeFileSync(sidecar, JSON.stringify(byName, null, 2), 'utf8');
      }
    } catch {
      /* a missing sidecar only costs one URL in the report */
    }

    // DOM snapshot next to the image: the flow evidence used to fix selectors
    await captureDom(page, cleanName);

    // Register captured screenshot in global list for baseTest fixture
    if (!globalThis.__capturedScreenshots__) {
      globalThis.__capturedScreenshots__ = [];
    }
    globalThis.__capturedScreenshots__.push(relativePath);

    return relativePath;
  } catch (err: any) {
    console.warn(`[captureScreenshot] Failed/skipped screenshot '${screenshotName}':`, err?.message || err);
    return null;
  }
}

/**
 * Saves the live DOM of the current page next to the screenshots.
 *
 * The HTML snapshot is what a failing selector has to be fixed against, so a failed run
 * can be diagnosed (and the fix verified) without registering another live application.
 */
export async function captureDom(page: Page, domName: string): Promise<string | null> {
  try {
    if (!page || page.isClosed()) return null;

    const sessionTimestamp = process.env.SESSION_TIMESTAMP || getFallbackTimestamp();
    const specKey = getSpecKey(page);
    let cleanName = domName.trim().toLowerCase().replace(/[^a-z0-9\-_]/g, '-');
    cleanName = cleanName.replace(/\.html$/i, '');

    const relativeDir = path.join('screenshots', sessionTimestamp, specKey, 'dom');
    const fullDir = path.join(process.cwd(), relativeDir);
    fs.mkdirSync(fullDir, { recursive: true });

    const fullPath = path.join(fullDir, `${cleanName}.html`);
    const relativePath = `/screenshots/${sessionTimestamp}/${specKey}/dom/${cleanName}.html`.replace(/\\/g, '/');

    const url = page.url();
    const html = await page.content();
    fs.writeFileSync(fullPath, `<!-- captured: ${new Date().toISOString()} -->\n<!-- url: ${url} -->\n${html}`, 'utf8');

    return relativePath;
  } catch (err: any) {
    console.warn(`[captureDom] Failed/skipped DOM snapshot '${domName}':`, err?.message || err);
    return null;
  }
}

export const captureDOM = captureDom;

/**
 * Clears recorded captured screenshots for fresh test execution.
 */
export function clearCapturedScreenshots(): void {
  globalThis.__capturedScreenshots__ = [];
}

/**
 * Returns recorded captured screenshots for current execution.
 */
export function getCapturedScreenshots(): string[] {
  return globalThis.__capturedScreenshots__ || [];
}

export const capturescreenshot = captureScreenshot;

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
