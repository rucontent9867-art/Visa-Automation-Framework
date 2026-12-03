/**
 * extension-captcha-probe.js
 *
 * Measures whether a side-loaded Chrome extension actually clears the reCAPTCHA
 * challenge on a live portal contact form.
 *
 *   node scripts/extension-captcha-probe.js <extensionDirName> [portalslug]
 *
 * Playwright cannot drive the Web Store install flow and branded Chrome ignores
 * --load-extension from Chrome 137, so the extension is loaded unpacked into a
 * persistent bundled-Chromium profile (see scripts/unpack-crx.py).
 */

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const EXTENSION = process.argv[2];
const PORTALS = {
  bahrain: {
    url: 'https://bahrain-eta.it.com/contact-us/',
    successText: /Thank you!\s*We['’]ve received/i,
    fill: async (page) => {
      await page.locator('form#contact #name').fill('Rupe sh Kumar');
      await page.locator('form#contact #email').fill('dm443790@gmail.com');
      // The country picker is an intl-tel-input button, not a text field, and it already
      // defaults to India on this portal.
      const country = page.locator('form#contact').getByRole('combobox', { name: 'Selected country' });
      if (!/india/i.test((await country.getAttribute('title')) || '')) {
        await country.click();
        await page.locator('.iti__search-input').first().fill('india');
        await page.waitForTimeout(600);
        await page.getByRole('option', { name: /India/i }).first().click();
      }
      await page.locator('form#contact #phone').fill('9876543210');
      await page.locator('form#contact #applicationId').fill('TEST-12345');
      await page.locator('form#contact #comment_act').fill('Hello, I need help with my Bahrain eVisa application status. Please assist. Thank you.');
    },
    submit: (page) => page.locator('form#contact #contact_of'),
  },
  azerbaijan: {
    url: 'https://azerbaijan-visa.info/contact-us/',
    successText: /Successfully submitted!?\s*Thank you for reaching out|Thank you!\s*We['’]ll get back to you soon/i,
    fill: async (page) => {
      const form = page.locator('form#contact');
      await form.getByRole('textbox', { name: 'name', exact: true }).fill('Rupe sh Kumar');
      await form.getByRole('textbox', { name: 'email', exact: true }).fill('dm443790@gmail.com');
      const country = page.getByRole('combobox', { name: 'Selected country' });
      if (!/india/i.test((await country.getAttribute('title')) || '')) {
        await country.click();
        await page.locator('.iti__search-input').first().fill('india');
        await page.waitForTimeout(600);
        await page.getByRole('option', { name: /India/i }).first().click();
      }
      await form.getByRole('textbox', { name: 'phone', exact: true }).fill('9876543210');
      await form.locator('#passport').fill('N1234567');
      await form.locator('#applicationId').fill('TEST-12345');
      await form.locator('#reason').fill('Application status');
      await form.getByRole('textbox', { name: 'message', exact: true }).fill('Hello, I need help with my eVisa application status. Please assist. Thank you.');
    },
    submit: (page) => page.locator('form#contact').getByRole('button', { name: 'Send', exact: true }),
  },
};

const CHALLENGE_IFRAME = 'iframe[title*="recaptcha challenge" i]:visible';

async function main() {
  if (!EXTENSION) throw new Error('Usage: node scripts/extension-captcha-probe.js <extensionDirName> [portal]');
  const portalName = process.argv[3] || 'bahrain';
  const portal = PORTALS[portalName];
  const extPath = path.resolve(__dirname, '..', 'extensions', EXTENSION);
  if (!fs.existsSync(path.join(extPath, 'manifest.json'))) {
    throw new Error(`No manifest.json in ${extPath}`);
  }

  const profileDir = path.resolve(__dirname, '..', '.auth', `ext-profile-${EXTENSION}`);
  fs.mkdirSync(profileDir, { recursive: true });

  const context = await chromium.launchPersistentContext(profileDir, {
    channel: 'chromium',
    // Extensions run in Playwright's bundled Chromium new-headless mode; set
    // PROBE_HEADLESS=1 to check whether reCAPTCHA still hands out tokens there.
    headless: process.env.PROBE_HEADLESS === '1',
    viewport: { width: 1440, height: 900 },
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    locale: 'en-US',
    args: [
      `--disable-extensions-except=${extPath}`,
      `--load-extension=${extPath}`,
      '--disable-blink-features=AutomationControlled',
    ],
  });

  // A loaded MV3 extension exposes a service worker; its URL carries the extension id.
  let worker = context.serviceWorkers()[0];
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 15_000 }).catch(() => null);
  const extId = worker ? new URL(worker.url()).host : null;
  console.log(`[probe] extension loaded: ${extId ? extId + ' (' + EXTENSION + ')' : 'NOT LOADED'}`);
  if (!extId) {
    await context.close();
    process.exit(1);
  }

  const page = context.pages()[0] || (await context.newPage());
  await page.goto(portal.url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.waitForTimeout(2_500);
  await portal.fill(page);
  console.log('[probe] form filled, submitting...');
  await portal.submit(page).first().click();

  const startedAt = Date.now();
  const budgetMs = Number(process.env.PROBE_TIMEOUT_MS || 150_000);
  let confirmed = false;
  let lastChallenge = '';
  while (Date.now() - startedAt < budgetMs) {
    await page.waitForTimeout(2_000);

    const body = await page.locator('body').innerText().catch(() => '');
    if (portal.successText.test(body)) {
      confirmed = true;
      break;
    }
    if (await page.locator(CHALLENGE_IFRAME).count().catch(() => 0)) {
      const frame = page.locator(CHALLENGE_IFRAME).first().contentFrame();
      lastChallenge =
        (await frame
          .locator('.rc-imageselect-desc-no-canonical, .rc-imageselect-desc, .rc-imageselect-instructions, .rc-doscaptcha-header-text')
          .first()
          .textContent({ timeout: 1_500 })
          .catch(() => '')) || lastChallenge;
    } else {
      lastChallenge = lastChallenge || '(challenge dismissed)';
    }
  }

  const shot = path.resolve(__dirname, '..', 'screenshots', `extension-probe-${EXTENSION}-${portalName}.png`);
  fs.mkdirSync(path.dirname(shot), { recursive: true });
  await page.screenshot({ path: shot, fullPage: false }).catch(() => {});
  await context.close();

  console.log(
    JSON.stringify(
      {
        extension: EXTENSION,
        portal: portalName,
        result: confirmed ? 'PASS' : 'FAIL',
        seconds: Math.round((Date.now() - startedAt) / 1000),
        lastChallenge: lastChallenge.replace(/\s+/g, ' ').slice(0, 160),
        screenshot: shot,
      },
      null,
      2
    )
  );
  process.exit(confirmed ? 0 : 2);
}

main().catch((err) => {
  console.error('[probe] error:', err.message);
  process.exit(1);
});
