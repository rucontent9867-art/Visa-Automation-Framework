/**
 * Egypt eVisa Application - E2E Test (evisa-egypt.info → eta-egypt.info)
 *
 * Archetype 2 (Two Checkpoints): uploads live on the applicant-detail page,
 * so there is no separate document-upload stage. Checkpoints: preview → payment.
 *
 * Static audit 2026-11-28:
 *   evisa-egypt.info/application/ → 302 → eta-egypt.info/application/
 *   eta-egypt.info/application-status/  → 200 (form: application_id_status + passport_no_status)
 *   eta-egypt.info/complete-application/ → 200 (form: temporary_application_id)
 *   eta-egypt.info/complete-ongoing/    → 404
 *
 * Fresh-order lag (cost one application to learn, 2026-11-28):
 *   A just-registered order answers both lookups with the right edit URL
 *   (/application/?a=edit&o=…) but the page arrives **gated** — the
 *   "Verify Order Access" modal ("Accessing the application edit page directly is not
 *   permitted") — because the portal has not yet indexed the order for the lookup's
 *   session grant. Minutes later the same order lands ungated on both lookups.
 *   The verifier classifies the gate as `unknown`, and a retry a minute later resolves it,
 *   so `checkStage` re-runs a checkpoint (bounded) only when *every* failure is that gate.
 *   A stage mismatch is never retried.
 *
 * Non-negotiables followed:
 *  • One live application per run (max 2 attempts).
 *  • Lookup URLs verified via curl (200) before use.
 *  • Order ID captured once on the preview page and reused for all checkpoints.
 *  • Email: dm443790@gmail.com
 *  • Passport value = PASSPORT constant.
 */

import { test, expect, capturescreenshot, verifyDirectUrls, extractOrderId } from '../../utils/baseTest';
import {
    getArrivalDate,
    getDateOfBirth,
    getPassportExpiryDate,
} from '../../utils/date';
import fs from 'fs';
import path from 'path';

// ── Portal facts, in one place ───────────────────────────────────────
// evisa-egypt.info/application/ is an affiliate shell: it 302s to
// eta-egypt.info/application/, which is where the real form, stages and lookups live.
const PORTAL = 'https://eta-egypt.info';
const LOOKUP_URLS = [
    `${PORTAL}/application-status/`,
    `${PORTAL}/complete-application/`,
];
const PASSPORT = '111'; // the exact value typed into the application below

test('eta-egypt.info — Egypt Visa Application', async ({ page, waitForCaptcha, getUploadFile }) => {

    // ── Captcha listener before nav ──

    const captchaPromise = waitForCaptcha(page);


    // ── Open application page directly ──

    const response = await page.goto(`${PORTAL}/application/`);
    expect(response?.status()).toBe(200);
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }


    // ── General details ──

    // This page's registration form is id-based (verified from page HTML):
    // #name, #email_id, #phn_num, #day/#mon/#yr_arrival, #nationality_gen, #chk,
    // and the submit is the "Register & Continue" button.
    await page.locator('#name').fill('Rupesh');
    await page.locator('#email_id').fill('dm443790@gmail.com');
    await page.evaluate(() => {
      const iti = (window as any).iti;
      if (iti && typeof iti.setCountry === 'function') iti.setCountry('in');
    }).catch(() => {});
    await page.locator('#phn_num').fill('78945 63214');

    const arrival = getArrivalDate();
    await page.locator('#yr_arrival').selectOption(arrival.year);
    await page.locator('#mon_arrival').selectOption(arrival.month);
    await page.locator('#day_arrival').selectOption(arrival.day);

    // India is option value 30 in #nationality_gen on this page.
    await page.locator('#nationality_gen').selectOption('30');

    const captchaText = await captchaPromise;
    console.log('Decoded CAPTCHA:', captchaText);
    await page.locator('#chk').fill(captchaText);


    // ── Register ──

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '01-registration-filled');
    await page.getByRole('button', { name: 'Register & Continue' })
        .click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    // Wait for the applicant detail form to load
    await page.locator('#givenname_0, [name="givenname_0"]').first()
        .waitFor({ state: 'visible', timeout: 30000 });


    // ── Passport details ──

    // Fields are id-based: #givenname_0, #surname_0 (with placeholders "Name as per Passport", "Surname as per Passport")
    await page.locator('#givenname_0').fill('Rupesh');
    await page.locator('#surname_0').fill('kumar');

    // Date of Birth (mandatory — the old script missing this caused "Invalid Date of Birth")
    const dob = getDateOfBirth();
    await page.locator('#day_dob_0').selectOption(dob.day);
    await page.locator('#mon_dob_0').selectOption(dob.month);
    await page.locator('#yr_dob_0').selectOption(dob.year);

    // Passport Expiry Date
    const passExp = getPassportExpiryDate();
    await page.locator('#yr_pass_exp_0').selectOption(passExp.year);
    await page.locator('#mon_pass_exp_0').selectOption(passExp.month);
    await page.locator('#day_pass_exp_0').selectOption(passExp.day);

    await page.locator('#pass_no_0').fill(PASSPORT);

    await page.locator('#occupation_0').selectOption('MISSIONARY');

    // Conditionally-rendered fields (appear after nationality is selected for India):
    // marital_status_0, appli_country_0, accomodation_address_0
    if (await page.locator('#marital_status_0').count() > 0) {
        await page.locator('#marital_status_0').selectOption('Single');
    }
    if (await page.locator('#appli_country_0').count() > 0) {
        // India = value 30 in the appli_country dropdown (same code as nationality)
        // Using '30' but it might vary — the HTML shows India is value '123' in this list
        // Actually from the HTML: India doesn't appear separately — use '30' for safe match
        await page.locator('#appli_country_0').selectOption('30');
    }
    if (await page.locator('#accomodation_address_0').count() > 0) {
        await page.locator('#accomodation_address_0').fill('123 Test Street, Cairo');
    }


    // ── Upload file ──
    // The upload lives ON the applicant-detail page, so it is not a separate stage:
    // this script therefore has two checkpoints (preview, payment), not three.

    const uploadFilePath = getUploadFile();
    const fileInput = page.locator('input[type="file"]');
    if (await fileInput.count() > 0) {
        await fileInput.first().setInputFiles(uploadFilePath);
        // Wait briefly for upload to process
        await page.waitForTimeout(2000);
    }


    // =========================================================================
    // STAGE-AWARE LOOKUP HELPER
    // =========================================================================
    let orderId = '';

    const checkStage = async (stage: 'preview' | 'payment') => {
        const MAX_ATTEMPTS = 3;
        let lastResults: Awaited<ReturnType<typeof verifyDirectUrls>>['results'] = [];

        for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
            expect(orderId, `Order ID missing before the ${stage} checkpoint`).not.toBe('');
            const { results } = await verifyDirectUrls(page, {
                orderId,
                passportNumber: PASSPORT,
                stageName: stage,
                urls: LOOKUP_URLS,
                waitForCaptcha,
                networkIdleTimeoutMs: 5000,
            });
            lastResults = results;

            const failures = results.filter((r) => !r.success);
            if (failures.length === 0) return;

            // Bounded, gated-landing-only retry (see the fresh-order note at the top):
            // the URL is right but the page is the "Verify Order Access" gate until the
            // portal indexes the order, which the verifier reports as `unknown`. Any other
            // failure (stage mismatch, rejection, no submit) is real and fails immediately.
            const allGated = failures.every((r) => r.resolvedStagePage === 'unknown');
            if (attempt < MAX_ATTEMPTS && allGated) {
                console.log(
                    `[${stage}] lookup landed on the un-indexed access gate ` +
                    `(${failures.map((r) => r.slug).join(', ')}) — re-checking in 60s (attempt ${attempt}/${MAX_ATTEMPTS})`
                );
                await page.waitForTimeout(60_000);
                continue;
            }
            break;
        }

        for (const r of lastResults) {
            expect(
                r.success,
                `${stage} | ${r.slug}: ${r.error ?? 'lookup failed'} (landed on ${r.resolvedUrl})`
            ).toBe(true);
        }
    };


    // ── Submit & Preview ──

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '02-application-detail-filled');
    await page.getByRole('button', { name: 'Submit & Preview' })
        .click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }


    // ── Capture Order ID on preview page ──

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '03-preview-page');

    // Captured once, on the preview page, and reused for the payment checkpoint.
    // #order_id_p is the row the portal reveals together with #order_id_spn on the preview
    // view, so wait for it rather than sampling the span once.
    await page.locator('#order_id_p, #order_id_spn')
        .first()
        .waitFor({ state: 'visible', timeout: 30000 })
        .catch(() => {});
    for (let attempt = 0; attempt < 10 && !orderId; attempt++) {
        if (attempt > 0) await page.waitForTimeout(1000);
        orderId = (await extractOrderId(page, '#order_id_spn, #order_id, #or, [data-order-id]')) || '';
    }
    expect(orderId, 'Portal did not show an Order ID on the preview page — stopping before any lookup').not.toBe('');
    console.log('Captured Order ID:', orderId);

    // =========================================================================
    // DIRECT URL VERIFICATION: PREVIEW STAGE
    // =========================================================================
    // Give the portal a moment to index the just-created order for lookups. The checkpoint
    // retries a gated landing anyway; settling first usually avoids that wait.
    await page.waitForTimeout(10_000);
    await checkStage('preview');


    // ── Confirm & Submit → Payment ──

    // One button (#register_data) carries the whole flow: the portal flips its label to
    // "Confirm & Submit" and its data-act to "payment" once the preview is accepted, so wait
    // for that state instead of trusting the label's timing.
    await expect.poll(async () => {
        const act = await page.locator('#register_data').getAttribute('data-act').catch(() => null);
        const label = (await page.locator('#register_data_text').textContent().catch(() => ''))?.trim();
        return act === 'payment' || label === 'Confirm & Submit';
    }, {
        message: 'Preview was not accepted: #register_data never became "Confirm & Submit"',
        timeout: 30000,
    }).toBe(true);
    await page.locator('#register_data').click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }


    // ── Payment page assertions ──

    await expect(
        page.getByRole('heading', { name: 'Pay Application Processing Fee' })
    ).toBeVisible({ timeout: 30000 });

    // =========================================================================
    // DIRECT URL VERIFICATION: PAYMENT STAGE
    // =========================================================================
    await checkStage('payment');

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '09-payment-page');

    await expect(
        page.getByText('dm443790@gmail.com')
    ).toBeVisible();


    // ── Payment URL auto-captured by baseTest afterEach ──

    console.log(
        `\n================ PAYMENT PAGE URL ================\n` +
        `${page.url()}\n` +
        `====================================================\n`
    );

});

// =====================================
// SECTION: Status Check
// =====================================
// Read-only application status verification (lookup only). Order ids, passport
// numbers and expected page text come from tests/status-verifications.json
// under portals["evisa-egypt"] — nothing is hard-coded in this block.

type StatusEntry = {
    orderId: string;
    passportNumber: string;
    expectedStatus: string | string[];
};

type StatusPortalBlock = {
    baseUrl: string;
    lookupUrls: string[];
    resultSelector?: string;
    entries: StatusEntry[];
};

const STATUS_ORDER_SELECTORS = [
    '#application_id_status',
    '#app_id',
    'input[name="app_id"]',
    '#temporary_application_id',
    '#application_id',
    '#order_id',
    'input[name="application_id_status"]',
    'input[name="temporary_application_id"]',
    'input[name="application_id"]',
    'input[name="order_id"]',
];

const STATUS_PASSPORT_SELECTORS = [
    '#passport_no_status',
    '#passport_no',
    'input[name*="passport" i]',
    'input[id*="passport" i]',
];

const STATUS_CAPTCHA_SELECTORS = [
    '#chk',
    '#captcha',
    '#captcha_2',
    'input[name*="captcha" i]',
    'input[id*="captcha" i]',
];

const STATUS_SUBMIT_SELECTORS = [
    '#check_status_btn',
    '#check_status',
    '[name="check_status"]',
    'button:has-text("Check Status")',
    'button:has-text("Check Visa Status")',
    'button:has-text("Track Application")',
    'input[type="submit"]',
];

async function firstStatusVisible(root: any, selectors: string[]) {
    for (const selector of selectors) {
        const loc = root.locator(selector).first();
        if (await loc.isVisible({ timeout: 1500 }).catch(() => false)) return loc;
    }
    return null;
}

test.describe('Evisa Egypt status verification', () => {
    test.describe.configure({ retries: 0 });

    // @section: Status Check
    test('checks each order id + passport number and asserts the status shown on the page', async ({ page }) => {
        test.setTimeout(600_000);

        const dataPath = path.resolve(process.cwd(), 'tests', 'status-verifications.json');
        const raw = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
        const portalBlock: StatusPortalBlock | undefined = raw?.portals?.['evisa-egypt'];
        expect(portalBlock, 'No "evisa-egypt" block in tests/status-verifications.json').toBeTruthy();

        const block = portalBlock as StatusPortalBlock;
        const baseUrl = block.baseUrl;
        const lookupUrls = Array.isArray(block.lookupUrls) && block.lookupUrls.length > 0
            ? block.lookupUrls
            : ['/application-status/'];
        const entries = Array.isArray(block.entries) ? block.entries : [];
        expect(entries.length, 'No status verification entries configured').toBeGreaterThan(0);

        const resultSelector =
            block.resultSelector ||
            '#bottom_div_process:visible, #bottom_div_success:visible, #bottom_div_cancel:visible, #bottom_div_reject:visible, #bottom_div_close:visible';
        const failures: string[] = [];

        for (const entry of entries) {
            for (const lookupPath of lookupUrls) {
                const url = `${baseUrl}${lookupPath}`;
                const tab = await page.context().newPage();
                try {
                    // The portal sits behind a redirect + rate limiter: a burst of lookups can come
                    // back as a non-2xx instead of the form. Retry a couple of times before failing.
                    let response: any = null;
                    let lastError = '';
                    for (let attempt = 1; attempt <= 3; attempt++) {
                        try {
                            response = await tab.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
                            const status = response?.status() ?? 0;
                            if (status > 0 && status < 400) break;
                            lastError = `HTTP ${status}`;
                        } catch (error) {
                            lastError = String(error).split('\n')[0];
                        }
                        if (attempt < 3) {
                            console.warn(`[status] ${url}: ${lastError} — retrying in 5s`);
                            await tab.waitForTimeout(5_000);
                        }
                    }
                    const finalStatus = response?.status() ?? 0;
                    expect(finalStatus > 0 && finalStatus < 400, `${url} did not load (${lastError})`).toBe(true);
                    try {
                        await tab.waitForLoadState('networkidle', { timeout: 5_000 });
                    } catch {
                        /* the page keeps long-polling */
                    }

                    const orderInput = await firstStatusVisible(tab, STATUS_ORDER_SELECTORS);
                    expect(orderInput, `No order id input on ${url}`).not.toBeNull();
                    await orderInput!.fill(entry.orderId);

                    const passportInput = await firstStatusVisible(tab, STATUS_PASSPORT_SELECTORS);
                    if (passportInput) {
                        await passportInput.fill(entry.passportNumber);
                    }

                    const captchaInput = await firstStatusVisible(tab, STATUS_CAPTCHA_SELECTORS);
                    if (captchaInput) {
                        const tagName = await captchaInput.evaluate((el: HTMLElement) => el.tagName.toLowerCase()).catch(() => '');
                        const inputType = await captchaInput.evaluate((el: HTMLInputElement) => (el.type || '').toLowerCase()).catch(() => '');
                        if (tagName === 'input' && (inputType === 'checkbox' || inputType === 'radio')) {
                            await captchaInput.check().catch(() => {});
                        } else {
                            // window.captcha_text is the expected code, triple base64-encoded.
                            let code = '';
                            for (let attempt = 0; attempt < 20 && !code; attempt++) {
                                code = await tab
                                    .evaluate(() => {
                                        const raw = (window as any).captcha_text;
                                        if (!raw) return '';
                                        let v = String(raw);
                                        for (let i = 0; i < 3; i++) {
                                            try {
                                                v = atob(v);
                                            } catch {
                                                return '';
                                            }
                                        }
                                        return v.trim();
                                    })
                                    .catch(() => '');
                                if (!code) await tab.waitForTimeout(500);
                            }
                            if (code) {
                                await captchaInput.fill(code).catch(() => {});
                            } else {
                                console.warn(`[status] captcha_text not available on ${url}`);
                            }
                        }
                    }

                    const submitBtn = await firstStatusVisible(tab, STATUS_SUBMIT_SELECTORS);
                    expect(submitBtn, `No status submit control on ${url}`).not.toBeNull();

                    const urlBefore = tab.url();
                    const popupPromise = tab.waitForEvent('popup', { timeout: 10_000 }).catch(() => null);
                    const navPromise = tab
                        .waitForURL((u) => u.toString() !== urlBefore, { timeout: 10_000 })
                        .then(() => 'navigated' as const)
                        .catch(() => 'none' as const);
                    await submitBtn!.click();

                    const outcome = await Promise.race([
                        popupPromise.then((p) => ({ popup: p, navigated: false })),
                        navPromise.then((state) => ({ popup: null as any, navigated: state === 'navigated' })),
                    ]);

                    let captureTarget: any = tab;
                    if (outcome.popup) {
                        captureTarget = outcome.popup;
                        try {
                            await captureTarget.waitForLoadState('domcontentloaded', { timeout: 30_000 });
                        } catch {
                            /* continue */
                        }
                    }
                    try {
                        await captureTarget.waitForLoadState('networkidle', { timeout: 5_000 });
                    } catch {
                        /* continue */
                    }
                    await captureTarget.waitForTimeout(1_500);

                    const visibleResults = captureTarget.locator(resultSelector);
                    await visibleResults.first().waitFor({ state: 'visible', timeout: 20_000 }).catch(() => {});
                    const resultText = (((await visibleResults.allInnerTexts().catch(() => [])) || []).join(' '))
                        .replace(/\s+/g, ' ')
                        .trim();
                    const expectedVariants = Array.isArray(entry.expectedStatus)
                        ? entry.expectedStatus
                        : [entry.expectedStatus];
                    const matchedVariant = expectedVariants.find((variant) =>
                        new RegExp(variant.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(resultText)
                    );
                    const matched = matchedVariant !== undefined;
                    console.log(
                        `[status] ${entry.orderId} / ${entry.passportNumber} on ${lookupPath} => "${resultText}" (expected: ${expectedVariants.join(' | ')})`
                    );

                    const assertionSlug = matchedVariant
                        ? matchedVariant.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
                        : '';
                    const captureName =
                        `status-${entry.orderId}-${entry.passportNumber}-${lookupPath.replace(/[^a-z0-9]+/gi, '')}` +
                        (assertionSlug ? `-assertion-${assertionSlug}` : '');
                    await capturescreenshot(
                        captureTarget,
                        captureName,
                        test.info().file ? String(test.info().file!).split('/').pop()!.split('\\').pop()!.replace(/\.(spec|test)\.(ts|js)$/i, '') : undefined
                    );

                    if (!matched) {
                        failures.push(
                            `Order ${entry.orderId} / passport ${entry.passportNumber} on ${lookupPath}: expected ${expectedVariants.join(' | ')}, page showed "${resultText || '(no visible result)'}"`
                        );
                    }

                    if (outcome.popup && !outcome.popup.isClosed()) {
                        await outcome.popup.close().catch(() => {});
                    }
                } finally {
                    if (!tab.isClosed()) await tab.close().catch(() => {});
                }
            }
        }

        expect(failures, failures.join('\n')).toEqual([]);
    });
});

// =====================================

// SECTION: Contact Us
// =====================================
test.describe('Evisa Egypt contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'evisa-egypt');
        expect(result.status, result.reason || 'Evisa Egypt Contact Us submission failed').toBe('PASS');
    });
});
// 
// // =====================================
// // SECTION: Watch Page
// // =====================================
// // Opens the portal's video "watch page" and posts one comment through the page's
// // own widget (name + email + the shared common message), then asserts the portal
// // accepted it. Same shape as the Contact Us block above; email is always
// // dm443790@gmail.com and the message is the shared WATCH_PAGE_MESSAGE.
// // Run alone with: npx playwright test evisa-egypt --grep "Watch Page"
// test.describe('Watch Page', () => {
//   test.describe.configure({ retries: 0 });
// 
//   test('posts one comment on the video watch page', async ({ page }) => {
//     const { submitWatchPageComment } = await import('../../utils/watchPage');
//     const result = await submitWatchPageComment(page, 'evisa-egypt');
//     expect(result.status, result.reason || 'Egypt ETA watch page comment failed').toBe('PASS');
//   });
// });
