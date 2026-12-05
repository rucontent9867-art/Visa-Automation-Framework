import fs from 'fs';
import path from 'path';
import { test, expect, capturescreenshot, verifyDirectUrls } from '../../utils/baseTest';
import {
    getArrivalDate,
    getDepartureDate,
    getDateOfBirth,
    getPassportIssueDate,
    getPassportExpiryDate,
} from '../../utils/date';
import {
    clickIfVisible,
    continueToPayment,
    fillIfPresent,
    pickOption,
    readOrderId,
    repairNamedFields,
    sweepEmptyRequiredFields,
    uploadWithProof,
    TEST_EMAIL,
    TEST_PHONE,
} from '../../utils/portalForm';

// ── Portal facts, in one place ───────────────────────────────────────
// Verified without a browser (curl + the pages' own JS), 2026-11-30:
//   /registration/       200  entry; Register -> applicant block -> /document-upload/<b64>/
//   /check-status/       200  #application_id_status + #passport_no_status + #chk,
//                             button[name=check_status]#check_status_btn
//   /complete-partially/ 200  #temporary_application_id + #chk,
//                             button[name=complete_partially_filled]#complete_btn
//   /visa-status/, /application-status/, /track-application/, /complete-application/,
//   /complete-ongoing-application/, /check-application-status/  -> 404
// Stage URLs the portal's own JS uses: /registration/?a=edit&o=<b64>,
//   /document-upload/<b64>/, /visa-payment/<b64>.
// Nationality: this portal ships an ELIGIBLE-NATIONALITY list, not the full country list —
// live probe (2026-11-30) reads 19 options, all present at /api/ render time:
//   Bahrain, Bosnia and Herzegovina, Burkina Faso, Colombia, Dominica, Ecuador, Kiribati,
//   Kosovo, Kuwait, Mauritius, Montenegro, Oman, Panama, Peru, Qatar, Saudi Arabia,
//   Solomon Islands, Turkey, United Arab Emirates.  India is NOT eligible here
//   (value 30 exists only in the static markup, which the live page replaces).
// So this spec applies as Qatar (194), the value the earlier spec already used.
const NATIONALITY_VALUE = '194';
const NATIONALITY_LABEL = /qatar/i;
const PORTAL = 'https://taiwan-evisa.info';
const LOOKUP_URLS = [`${PORTAL}/check-status/`, `${PORTAL}/complete-partially/`];
const PASSPORT = '111'; // the exact value typed into #pass_no_0 below

test('taiwan-evisa.info — Taiwan Visa Application', async ({ page, waitForCaptcha, getUploadFile }) => {
    test.setTimeout(300_000);

    // ── Captcha listener before nav ──
    const captchaPromise = waitForCaptcha(page);

    const response = await page.goto(`${PORTAL}/registration/`);
    expect(response?.status()).toBe(200);
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }


    // ── General details ──

    await page.locator('#name').fill('Rupesh');
    await page.locator('#email_id').fill(TEST_EMAIL);

    await page.getByRole('combobox', { name: 'Selected country' }).click();
    await page.getByRole('combobox', { name: 'Search' }).fill('india');
    await page.getByRole('option', { name: 'India +' }).click();
    await page.getByRole('textbox', { name: /phone/i }).fill('98765 43214');

    await page.locator('#nationality_gen').selectOption(NATIONALITY_VALUE);

    const departure = getDepartureDate();
    await page.locator('#yr_departure').selectOption(departure.year);
    await page.locator('#mon_departure').selectOption(departure.month);
    await page.locator('#day_departure').selectOption(departure.day);

    const arrival = getArrivalDate();
    await page.locator('#yr_arrival').selectOption(arrival.year);
    await page.locator('#mon_arrival').selectOption(arrival.month);
    await page.locator('#day_arrival').selectOption(arrival.day);

    const captchaText = await captchaPromise;
    console.log('Decoded CAPTCHA:', captchaText);
    await page.locator('#chk').fill(captchaText);

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '01-registration-filled');
    await page.getByRole('button', { name: 'Register' }).click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    await page.getByRole('textbox', { name: 'Name as per Passport', exact: true }).waitFor();


    // ── Applicant details ──

    await page.getByRole('textbox', { name: 'Name as per Passport', exact: true }).fill('Rupesh');
    await page.getByRole('textbox', { name: 'Surname as per Passport' }).fill('testing');

    const dob = getDateOfBirth();
    await page.locator('#yr_dob_0').selectOption(dob.year);
    await page.locator('#mon_dob_0').selectOption(dob.month);
    await page.locator('#day_dob_0').selectOption(dob.day);

    const passIssue = getPassportIssueDate();
    await page.locator('#yr_pass_issue_0').selectOption(passIssue.year);
    await page.locator('#mon_pass_issue_0').selectOption(passIssue.month);
    await page.locator('#day_pass_issue_0').selectOption(passIssue.day);

    const passExp = getPassportExpiryDate();
    await page.locator('#yr_pass_exp_0').selectOption(passExp.year);
    await page.locator('#mon_pass_exp_0').selectOption(passExp.month);
    await page.locator('#day_pass_exp_0').selectOption(passExp.day);

    await page.locator('#pass_no_0').fill(PASSPORT);
    await fillIfPresent(page, '#city_of_birth_0', 'testing');
    await fillIfPresent(page, '#otherId_no_0', 'testing');
    await fillIfPresent(page, '#passport_issue_place_0', 'testing');
    await fillIfPresent(page, '#address_0', 'testing');
    await fillIfPresent(page, '#not_above_house_no_0', 'testing');

    // Selects are rendered from /api/ after Register: chosen by label, never by a
    // number copied from a sibling portal.
    await pickOption(page, '#gender_0', /^male$/i);
    await pickOption(page, '#nationality_0', NATIONALITY_LABEL);
    await pickOption(page, '#occupation_0');
    await pickOption(page, '#marital_status_0', /single|unmarried|never/i);
    await pickOption(page, '#edu_qualification_0', /graduate|degree/i);
    await pickOption(page, '#country_of_birth_0', NATIONALITY_LABEL);
    await pickOption(page, '#visa_type_0', /tourist|holiday|single|short/i);
    await pickOption(page, '#travel_document_0', /ordinary|passport/i);
    await pickOption(page, '#purpose_of_visit_0', /tourism|holiday|visit/i);


    // ── Lookup helper ──
    let orderId = '';

    const checkStage = async (stage: 'preview' | 'document-upload' | 'payment') => {
        expect(orderId, `Order ID missing before the ${stage} checkpoint`).not.toBe('');
        const { results } = await verifyDirectUrls(page, {
            orderId,
            passportNumber: PASSPORT,
            stageName: stage,
            urls: LOOKUP_URLS,
            waitForCaptcha,
            networkIdleTimeoutMs: 5000,
        });
        for (const r of results) {
            expect(
                r.success,
                `${stage} | ${r.slug}: ${r.error ?? 'lookup failed'} (landed on ${r.resolvedUrl})`
            ).toBe(true);
        }
    };

    // A just-registered order can answer the lookup with "Verify Order Access" until the
    // portal indexes it, so an unknown landing is retried — a wrong stage still fails at once.
    const verifyWithRetry = async (stage: 'preview' | 'document-upload' | 'payment') => {
        let lastError = '';
        for (let attempt = 1; attempt <= 3; attempt++) {
            try {
                await checkStage(stage);
                return;
            } catch (err) {
                lastError = (err as Error).message || String(err);
                if (!/landed on unknown|did not resolve/i.test(lastError)) throw err;
                console.log(`Lookup retry ${attempt}/3 for ${stage}: ${lastError}`);
                await page.waitForTimeout(20_000);
            }
        }
        throw new Error(lastError);
    };


    // ── Submit & Preview (the order ID only exists once the portal accepts the block) ──

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '02-application-detail-filled');

    const submitPreview = async () => {
        if (await clickIfVisible(page, '#register_data')) return;
        await page.getByRole('button', { name: /Submit & Preview|Confirm & Submit/ }).click();
    };

    // The rendered block asks for fields the static markup does not show (Other Passport/IC No.,
    // Place of birth, Passport Issue Place, Occupation, Current Address, Address in Home
    // Country). Sweep what is still empty first, then submit.
    await sweepEmptyRequiredFields(page, PASSPORT);

    let previewReached = false;
    for (let attempt = 1; attempt <= 3 && !previewReached; attempt++) {
        await submitPreview();
        try {
            await page.waitForLoadState('networkidle', { timeout: 5000 });
        } catch {
            console.log('Network never went idle, continuing anyway');
        }
        orderId = await readOrderId(page);
        previewReached = orderId !== '';
        if (previewReached) break;
        const named = await repairNamedFields(page, PASSPORT, '0');
        if (!named) await sweepEmptyRequiredFields(page, PASSPORT);
    }

    await capturescreenshot(page, '03-preview-page');
    expect(
        previewReached,
        'Submit & Preview was rejected: the portal never showed #order_id_p (no Order ID, so no lookup may run)'
    ).toBe(true);

    await page.waitForTimeout(3000); // let the portal index the new order
    await verifyWithRetry('preview');


    // ── Confirm & Submit -> document page ──

    await page.getByRole('button', { name: /Confirm & Submit|Submit & Preview/ }).click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }
    await expect(page.locator('[id^="passport_form_"]').first()).toBeVisible({ timeout: 30_000 });

    const uploadFile = getUploadFile();
    const sections = ['passport', 'photo'];
    let proven = 0;
    for (const section of sections) {
        if (await uploadWithProof(page, section, uploadFile)) proven++;
    }
    console.log(`Uploads proven: ${proven}/${sections.length}`);
    expect(proven, 'Neither document slot was accepted by the portal').toBeGreaterThan(0);

    await capturescreenshot(page, '06-document-uploaded');
    await verifyWithRetry('document-upload');


    // ── Save & Continue -> payment ──

    const documentUrl = `${PORTAL}/document-upload/${Buffer.from(orderId).toString('base64')}/`;
    const onPayment = await continueToPayment(page, documentUrl);
    expect(onPayment, 'Save & Continue never reached the payment page').toBe(true);

    await capturescreenshot(page, '09-payment-page');
    await verifyWithRetry('payment');

    await expect(page.getByText(TEST_EMAIL)).toBeVisible();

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
// under portals["ethiopia-e-visa"] — nothing is hard-coded in this block.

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

test.describe('Taiwan Evisa status verification', () => {
    test.describe.configure({ retries: 0 });

    // @section: Status Check
    test('checks each order id + passport number and asserts the status shown on the page', async ({ page }) => {
        test.setTimeout(600_000);

        const dataPath = path.resolve(process.cwd(), 'tests', 'status-verifications.json');
        const raw = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
        const portalBlock: StatusPortalBlock | undefined = raw?.portals?.['taiwan-evisa'];
        expect(portalBlock, 'No "taiwan-evisa" block in tests/status-verifications.json').toBeTruthy();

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
test.describe('Taiwan Evisa contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'taiwan-evisa');
        expect(result.status, result.reason || 'Taiwan Evisa Contact Us submission failed').toBe('PASS');
    });
});
