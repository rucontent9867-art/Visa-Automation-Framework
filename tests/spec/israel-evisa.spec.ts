/**
 * Israel Visa Application - E2E Test
 *
 * Refactored to use shared baseTest, captcha helper, exact date methods,
 * and stage-ordered direct-URL verification at preview, document-upload, and payment.
 */

import { test, expect, capturescreenshot, verifyDirectUrls, extractOrderId } from '../../utils/baseTest';
import {
    getArrivalDate,
    getPassportExpiryDate,
} from '../../utils/date';
import { readFileSync } from 'fs';
import path from 'path';

// ── Portal facts, in one place ───────────────────────────────────────
// Verified via curl + HTML inspection on 2026-11-28:
// - /visa-status/ -> 404
// - /track-application/ -> 200 (#application_id_status, #passport_no_status, #check_status_btn)
// - /complete-partially/ -> 200 (#temporary_application_id, #complete_btn)
const PORTAL = 'https://israel-evisa.com';
const LOOKUP_URLS = [
    `${PORTAL}/track-application/`,
    `${PORTAL}/complete-partially/`,
];
const PASSPORT = '111'; // exact value typed into #pass_no_0 below
const EMAIL = 'dm443790@gmail.com'; // registration email, also shown on the payment page

test('israel-evisa.com — Israel Visa Application', async ({ page, waitForCaptcha, getUploadFile }) => {

    // ── Captcha listener before nav ──
    const captchaPromise = waitForCaptcha(page);

    // ── Open application page directly ──
    const response = await page.goto(`${PORTAL}/apply-now/`);
    expect(response?.status()).toBe(200);
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    // ── General details ──
    await page.getByRole('textbox', { name: 'name' }).fill('Rupesh');

    // The portal stores the last email in localStorage and re-fills every empty email input on
    // load/focus. This profile is persistent, so the saved value had grown one copy per run
    // (localStorage: "dm443790@gmail.com", then "...comdm443790@gmail.com", then three copies)
    // and the field submitted as "dm443790@gmail.comdm443790@gmail.com"; the server-side check
    // then flagged #show_email_id with "Please fill Detail" and the applicant block never opened.
    // Drop the saved copies and set the value in one shot so it can never be appended to.
    const setRegistrationEmail = async () => {
        await page.evaluate((value) => {
            try {
                localStorage.removeItem('newsletter_email');
                localStorage.removeItem('gen_email_id');
            } catch {
                /* storage unavailable: nothing to clear */
            }
            const input = document.querySelector('#email_id') as HTMLInputElement | null;
            if (!input) return;
            input.value = '';
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.value = value;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
        }, EMAIL);
        await expect(page.locator('#email_id')).toHaveValue(EMAIL);
    };
    await setRegistrationEmail();

    await page.getByRole('combobox', { name: 'Selected country' }).click();
    await page.getByRole('combobox', { name: 'Search' }).fill('ind');
    await page.getByRole('option', { name: 'India +' }).click();

    await page.getByRole('textbox', { name: 'phone' }).fill('9876543214');
    await page.locator('#nationality_gen').selectOption('79');

    // ── Arrival Date ──
    const arrival = getArrivalDate();
    try {
        await page.locator('#yr_arrival').selectOption(arrival.year);
        await page.locator('#mon_arrival').selectOption(arrival.month);
        await page.locator('#day_arrival').selectOption(arrival.day);
    } catch {
        await page.getByLabel('Year').selectOption(arrival.year);
        await page.getByLabel('Month').selectOption(arrival.month);
        await page.getByLabel('Day', { exact: true }).selectOption(arrival.day);
    }

    // ── Fill captcha ──
    const captchaText = await captchaPromise;
    console.log('Decoded CAPTCHA:', captchaText);
    await page.getByRole('textbox', { name: 'Captcha' }).fill(captchaText);

    // ── Register ──
    await page.waitForTimeout(1000);
    await capturescreenshot(page, '01-registration-filled');
    await page.getByRole('button', { name: 'Register' }).click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    // Registration is what opens the applicant block; while it is rejected #givenname_0 stays
    // hidden inside the collapsed #applicant_d_0. If the first submit is refused, re-set the
    // email once and retry, then report the portal's own validation text instead of a bare
    // locator timeout. The given-name input's accessible name comes from its placeholder, which
    // the role+exact query did not resolve reliably; its id is stable on this portal.
    const registerButton = page.getByRole('button', { name: 'Register' });
    const waitForApplicantForm = (timeout: number) =>
        page.locator('#givenname_0')
            .waitFor({ state: 'visible', timeout })
            .then(() => true)
            .catch(() => false);
    if (!(await waitForApplicantForm(30_000))) {
        // Only a rejection of the email field justifies a second submit: re-clicking a slow but
        // accepted registration would create a second application.
        const emailRejected = (await page.locator('#show_email_id').innerText().catch(() => '')).trim().length > 0;
        if (emailRejected) {
            await setRegistrationEmail();
            await registerButton.click();
            try {
                await page.waitForLoadState('networkidle', { timeout: 5000 });
            } catch {
                console.log('Network never went idle, continuing anyway');
            }
        }
        if (!(await waitForApplicantForm(30_000))) {
            const errors = (await page.locator('.err_spn').allInnerTexts().catch(() => []))
                .map((text) => text.trim())
                .filter(Boolean);
            throw new Error(
                `Registration was rejected and the applicant form never opened. ` +
                `Visible validation errors: ${errors.join(' | ') || '(none)'}`
            );
        }
    }

    // ── Passport details ──
    await page.locator('#givenname_0').fill('Rupesh');

    await page.locator('#pass_no_0').fill(PASSPORT);

    const passExp = getPassportExpiryDate();
    await page.locator('#yr_pass_exp_0').selectOption(passExp.year);
    await page.locator('#mon_pass_exp_0').selectOption(passExp.month);
    await page.locator('#day_pass_exp_0').selectOption(passExp.day);

    await page.getByRole('textbox', { name: 'Surname as per Passport' }).fill('na');
    await page.locator('#address_0').fill('na');
    await page.locator('#father_name_0').fill('na');
    await page.locator('#mother_name_0').fill('na');

    // ── Stage-aware lookup helper ──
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

    // ── Submit & Preview ──
    await page.waitForTimeout(1000);
    await capturescreenshot(page, '02-application-detail-filled');
    await page.getByRole('button', { name: 'Submit & Preview' }).click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    await expect(page.locator('#order_id_spn, #order_id, [data-order-id]').first()).toBeVisible({ timeout: 30_000 });
    orderId = (await extractOrderId(page, '#order_id_spn, #order_id, [data-order-id]')) || '';
    expect(orderId, 'Portal did not show an Order ID on the preview page — stopping before any lookup').not.toBe('');
    console.log('Captured Order ID:', orderId);

    // ── Checkpoint 1: Preview ──
    await page.waitForTimeout(1000);
    await capturescreenshot(page, '03-preview-page');
    await checkStage('preview');

    // ── Confirm & Submit → Document Upload ──
    await page.getByRole('button', { name: 'Confirm & Submit' }).click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    await expect(page.locator('[id^="passport_form_"]')).toBeVisible({ timeout: 15_000 });

    const uploadFilePath = getUploadFile();
    console.log(`Using upload file: ${uploadFilePath}`);

    const uploadForms = page.locator('form[id*="_form_"]');
    const formCount = await uploadForms.count();
    if (formCount > 0) {
        for (let i = 0; i < formCount; i++) {
            const form = uploadForms.nth(i);
            if (!(await form.isVisible().catch(() => false))) continue;
            const input = form.locator('input[type="file"]');
            if ((await input.count()) === 0) continue;
            await input.first().setInputFiles(uploadFilePath);
            await expect(form).toContainText(/Uploaded|Document has been uploaded/i, { timeout: 20_000 });
            const formId = await form.getAttribute('id');
            console.log(`Uploaded: ${formId}`);
        }
    } else {
        const uploadSectionLocators = page.locator('input[type="file"]');
        expect(await uploadSectionLocators.count(), 'No file upload inputs found on the page.').toBeGreaterThan(0);
        await uploadSectionLocators.first().setInputFiles(uploadFilePath);
        await expect(page.getByText(/Document has been uploaded!|Uploaded/i).first()).toBeVisible({ timeout: 20_000 });
    }

    // ── Checkpoint 2: Document Upload ──
    await page.waitForTimeout(1000);
    await capturescreenshot(page, '06-document-uploaded');
    await checkStage('document-upload');

    // ── Save & Continue → Payment ──
    await page.getByRole('button', { name: 'Save & Continue' }).click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    await expect(
        page.getByRole('heading', { name: /Pay Application Processing Fee|Application Detail/i }).first()
    ).toBeVisible({ timeout: 30_000 });

    // ── Checkpoint 3: Payment ──
    await page.waitForTimeout(1000);
    await capturescreenshot(page, '09-payment-page');
    await checkStage('payment');

    await expect(page.getByText(EMAIL)).toBeVisible();

    console.log(
        `\n================ PAYMENT/CONFIRM PAGE URL ================\n` +
        `${page.url()}\n` +
        `====================================================\n`
    );
});

// =====================================
// SECTION: Status Check
// =====================================
// Read-only application status verification (lookup only). Order ids, passport
// numbers and expected page text come from tests/status-verifications.json
// under portals["israel-evisa"] — nothing is hard-coded in this block.

type StatusEntry = {
    orderId: string;
    passportNumber: string;
    expectedStatus: string | string[];
};

type PortalBlock = {
    baseUrl: string;
    lookupUrls: string[];
    resultSelector?: string;
    entries: StatusEntry[];
};

const ORDER_INPUT_SELECTORS = [
    '#application_id_status',
    '#temporary_application_id',
    '#application_id',
    '#order_id',
    'input[name="application_id_status"]',
    'input[name="temporary_application_id"]',
    'input[name="application_id"]',
    'input[name="order_id"]',
];

const PASSPORT_INPUT_SELECTORS = [
    '#passport_no_status',
    '#passport_no',
    'input[name*="passport" i]',
    'input[id*="passport" i]',
];

const CAPTCHA_INPUT_SELECTORS = [
    '#chk',
    '#captcha',
    '#captcha_2',
    'input[name*="captcha" i]',
    'input[id*="captcha" i]',
];

const SUBMIT_SELECTORS = [
    '#check_status_btn',
    '#check_status',
    '[name="check_status"]',
    '#complete_partially_btn',
    '#complete_partial_btn',
    '[name="complete_partially_filled"]',
    '#complete_btn',
    'button:has-text("Check Status")',
    'button:has-text("Check Visa Status")',
    'button:has-text("Check Application Status")',
    'button:has-text("Track Application")',
    'button:has-text("Complete Partially")',
    'input[type="submit"]',
];

async function firstVisible(root: any, selectors: string[]) {
    for (const selector of selectors) {
        const loc = root.locator(selector).first();
        if (await loc.isVisible({ timeout: 1500 }).catch(() => false)) return loc;
    }
    return null;
}

test.describe('Israel Visa status verification', () => {
    test.describe.configure({ retries: 0 });

    // @section: Status Check
    test('checks each order id + passport number and asserts the status shown on the page', async ({ page }) => {
        test.setTimeout(600_000);

        const dataPath = path.resolve(process.cwd(), 'tests', 'status-verifications.json');
        const raw = JSON.parse(readFileSync(dataPath, 'utf8'));
        const portalBlock: PortalBlock | undefined = raw?.portals?.['israel-evisa'];
        expect(portalBlock, 'No "israel-evisa" block in tests/status-verifications.json').toBeTruthy();

        const block = portalBlock as PortalBlock;
        const baseUrl = block.baseUrl;
        const lookupUrls = Array.isArray(block.lookupUrls) && block.lookupUrls.length > 0
            ? block.lookupUrls
            : ['/track-application/'];
        const entries = Array.isArray(block.entries) ? block.entries : [];
        expect(entries.length, 'No status verification entries configured').toBeGreaterThan(0);

        const resultSelector =
            block.resultSelector ||
            '#bottom_div:visible, #bottom_div_up:visible, #bottom_div_down_up:visible, #bottom_div_close:visible, #bottom_div_reject:visible';
        const failures: string[] = [];

        for (const entry of entries) {
            for (const lookupPath of lookupUrls) {
                const url = `${baseUrl}${lookupPath}`;
                const tab = await page.context().newPage();
                try {
                    const response = await tab.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
                    expect(response?.status(), `${url} did not load`).toBe(200);
                    try {
                        await tab.waitForLoadState('networkidle', { timeout: 5_000 });
                    } catch {
                        /* the page keeps long-polling */
                    }

                    const orderInput = await firstVisible(tab, ORDER_INPUT_SELECTORS);
                    expect(orderInput, `No order id input on ${url}`).not.toBeNull();
                    await orderInput!.fill(entry.orderId);

                    const passportInput = await firstVisible(tab, PASSPORT_INPUT_SELECTORS);
                    if (passportInput) {
                        await passportInput.fill(entry.passportNumber);
                    }

                    const captchaInput = await firstVisible(tab, CAPTCHA_INPUT_SELECTORS);
                    if (captchaInput) {
                        const tagName = await captchaInput.evaluate((el: HTMLElement) => el.tagName.toLowerCase()).catch(() => '');
                        const inputType = await captchaInput.evaluate((el: HTMLInputElement) => (el.type || '').toLowerCase()).catch(() => '');
                        if (tagName === 'input' && (inputType === 'checkbox' || inputType === 'radio')) {
                            await captchaInput.check().catch(() => {});
                        } else {
                            // The portal exposes the expected code as window.captcha_text, triple
                            // base64-encoded (captcha_check compares btoa(btoa(btoa(input)))).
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

                    const submitBtn = await firstVisible(tab, SUBMIT_SELECTORS);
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

                    // Read every visible result panel (some statuses show a headline plus a table).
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
test.describe('Israel Evisa contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'israel-evisa');
        expect(result.status, result.reason || 'Israel Evisa Contact Us submission failed').toBe('PASS');
    });
});
