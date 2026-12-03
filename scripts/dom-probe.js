/**
 * dom-probe.js - read-only inspection helper for live-portal debugging.
 *
 *   node scripts/dom-probe.js <url> "<selector>" [--text]
 *
 * Opens the URL in bundled Chromium (headless) and prints what the selector resolves to:
 * a <select> prints its options (value / label), anything else prints tag, id, name,
 * classes and a trimmed text/HTML snippet. --text prints innerText of the whole page body
 * when no selector is given.
 *
 * Never submits a form - safe to run against live portals.
 */
const { chromium } = require('@playwright/test');

(async () => {
  const url = process.argv[2];
  const selector = process.argv[3];
  const wantsText = process.argv.includes('--text');
  if (!url) {
    console.error('usage: node scripts/dom-probe.js <url> "<selector>" [--text]');
    process.exit(1);
  }

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  });
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    try {
      await page.waitForLoadState('networkidle', { timeout: 8000 });
    } catch {
      /* heavy pages never idle - fine */
    }
    await page.waitForTimeout(1500);

    if (wantsText || !selector) {
      const text = await page.locator('body').innerText().catch(() => '');
      console.log(text.slice(0, 6000));
    }

    if (selector) {
      const count = await page.locator(selector).count();
      console.log(`\n[probe] selector "${selector}" matched ${count}`);
      const n = Math.min(count, 6);
      for (let i = 0; i < n; i += 1) {
        const info = await page.locator(selector).nth(i).evaluate((el) => {
          const out = {
            tag: el.tagName.toLowerCase(),
            id: el.id || null,
            name: el.getAttribute('name'),
            type: el.getAttribute('type'),
            classes: el.className || null,
            visible: !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length),
          };
          if (el.tagName === 'SELECT') {
            out.options = Array.from(el.options).slice(0, 25).map((o) => ({
              value: o.value,
              label: o.textContent.trim(),
              selected: o.selected,
            }));
            out.optionCount = el.options.length;
          } else {
            out.text = (el.innerText || el.value || '').trim().slice(0, 200);
            out.html = el.outerHTML.slice(0, 400);
          }
          return out;
        });
        console.log(JSON.stringify(info, null, 1));
      }
    }
  } catch (err) {
    console.error('[probe] failed:', err.message);
  } finally {
    await browser.close();
  }
})();
