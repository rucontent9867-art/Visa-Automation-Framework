import { test, expect, capturescreenshot, verifyDirectUrls, extractOrderId, registerPortalLogin, recordPopupTarget, recordPopupCredentials } from '../../utils/baseTest';
import { runPopupCredentialVerification, clearCapturedPopupContext } from '../../utils/popupCredentialVerifier';
import fs from 'fs';
import path from 'path';
import {
    getArrivalDate,
    getPassportExpiryDate,
} from '../../utils/date';
import { selectOptionByLabel } from '../../utils/formHelpers';

// ── Portal facts, in one place ───────────────────────────────────────
const PORTAL = 'https://online.djibouti-evisa.com';
const LOOKUP_URLS = [
    `${PORTAL}/application-status/`,
    `${PORTAL}/complete-ongoing-application/`,
];
const PASSPORT = '111'; // the exact value typed into the application below

// Logged-In Mode ("Test on Login"): the Djibouti dashboard uses a two-step login
// (email -> Continue to Login -> password -> Login). Credentials come from Login Settings;
// a saved session/cookies can also be used. The portal may ask for an image security check
// (captcha) after sign-in attempts; when that happens, use a saved session in Login Settings.
async function isDjiboutiLoggedIn(page: any): Promise<boolean> {
    const emailVisible = await page.locator('#djb-email_login').isVisible().catch(() => false);
    if (emailVisible) return false;
    const logout = page.locator('.djb-dash-tab-logout, .djb-logout-button, a[href*="logout" i], button:has-text("Logout")').first();
    if (await logout.isVisible().catch(() => false)) return true;
    const bodyText = await page.locator('body').innerText().catch(() => '');
    return /\bLogout\b/i.test(bodyText) && !emailVisible;
}

async function assertDjiboutiLoggedIn(page: any): Promise<void> {
    await expect(page.locator('#djb-email_login')).toBeHidden({ timeout: 15000 });
    const logout = page.locator('.djb-logout-button:visible, .djb-mobile-logout-btn:visible, #djb-header-logout:visible').first();
    await expect(logout).toBeVisible({ timeout: 15000 });
}

registerPortalLogin({
    loginUrl: `${PORTAL}/my-applications-dashboard/`,
    verifyUrl: `${PORTAL}/my-applications-dashboard/`,
    verifyLoggedIn: async (page) => {
        await assertDjiboutiLoggedIn(page);
        return true;
    },
    async login({ page, credentials }) {
        await page.goto(`${PORTAL}/my-applications-dashboard/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await page.locator('#djb-email_login').waitFor({ state: 'visible', timeout: 30000 });
        if (!(await page.locator('#djb-email_login').isVisible().catch(() => false))) return;

        await page.locator('#djb-email_login').fill(credentials.email);
        await page.locator('#djb-login_button').click();

        const captchaRow = page.locator('#djb-login_captcha_row');
        const passwordField = page.locator('#djb-password_login');
        const deadline = Date.now() + 20000;
        while (Date.now() < deadline) {
            if (await passwordField.isVisible().catch(() => false)) break;
            if (await captchaRow.isVisible().catch(() => false)) {
                throw new Error('Djibouti login requires the image security check (captcha). Use a saved session in Login Settings.');
            }
            await page.waitForTimeout(500);
        }
        if (!(await passwordField.isVisible().catch(() => false))) {
            throw new Error('Djibouti login did not open the password step.');
        }

        await passwordField.fill(credentials.password);
        await page.locator('#djb-login_button').click();

        const verifyDeadline = Date.now() + 25000;
        while (Date.now() < verifyDeadline) {
            if (await captchaRow.isVisible().catch(() => false)) {
                throw new Error('Djibouti login requires the image security check (captcha). Use a saved session in Login Settings.');
            }
            const loggedIn = await isDjiboutiLoggedIn(page).catch(() => false);
            if (loggedIn) {
                await assertDjiboutiLoggedIn(page);
                return;
            }
            const errorText = (
                (await page.locator('.djb-forget_email_success').innerText().catch(() => '')) ||
                (await page.locator('#djb-pass_msg_login').innerText().catch(() => '')) ||
                (await page.locator('#djb-email_msg_login').innerText().catch(() => ''))
            ).trim();
            if (errorText) throw new Error(`Djibouti login failed: ${errorText}`);
            await page.waitForTimeout(500);
        }
        throw new Error('Djibouti login did not reach a signed-in state.');
    },
});

test('online.djibouti-evisa.com — Djibouti Visa Application', async ({ page, waitForCaptcha, getUploadFile }) => {

    // =====================================
    // 1. CAPTCHA LISTENER
    // =====================================

    const captchaPromise = waitForCaptcha(page);


    // =====================================
    // 2. NAVIGATION
    // =====================================

    const response = await page.goto(`${PORTAL}/apply-evisa/`);
    expect(response?.status()).toBe(200);
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }


    // =====================================
    // 3. GENERAL DETAILS
    // =====================================

    await page.locator('#name')
        .fill('Rupesh');

    await page.locator('#email_id')
        .fill('dm443790@gmail.com');

    await page.getByRole('combobox', { name: 'Selected country' })
        .click();
    await page.getByRole('combobox', { name: 'Search' })
        .fill('ind');
    await page.getByRole('option', { name: 'India +' })
        .click();

    await page.getByRole('textbox', { name: 'Contact/WhatsApp Number' })
        .fill('98765 43214');


    // =====================================
    // 4. DATES
    // =====================================

    const arrival = getArrivalDate();
    await page.getByLabel('Arrival year')
        .selectOption(arrival.year);
    await page.getByLabel('Arrival month')
        .selectOption(arrival.month);
    await page.getByLabel('Arrival day')
        .selectOption(arrival.day);

    // Select by label: portal option values are DB-driven and drift (India moved 42 -> 30).
    await selectOptionByLabel(page, '#nationality_gen', 'India');


    // =====================================
    // 5. CAPTCHA
    // =====================================

    const captcha = await captchaPromise;
    console.log('Decoded CAPTCHA:', captcha);
    await page.getByRole('textbox', { name: 'Captcha' })
        .fill(captcha);


    // =====================================
    // 6. REGISTER
    // =====================================

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '01-registration-filled');
    await page.getByRole('button', { name: 'Register' })
        .click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    await page.getByRole('textbox', {
        name: 'Name as per Passport',
        exact: true
    }).waitFor();


    // =====================================
    // 7. APPLICANT DETAILS
    // =====================================

    await page.getByRole('textbox', {
        name: 'Name as per Passport',
        exact: true
    }).fill('Rupesh');

    await page.getByRole('textbox', { name: 'Surname as per Passport' })
        .fill('na');

    await page.locator('#pass_no_0')
        .fill(PASSPORT);
    recordPopupCredentials({ passportNumber: PASSPORT });

    const passExp = getPassportExpiryDate();
    await page.locator('#yr_pass_exp_0')
        .selectOption(passExp.year);
    await page.locator('#mon_pass_exp_0')
        .selectOption(passExp.month);
    await page.locator('#day_pass_exp_0')
        .selectOption(passExp.day);

    await page.locator('#occupation_0')
        .selectOption('LAWYER');
    await page.locator('#not_above_house_no_0')
        .fill('na');
    await page.locator('#not_above_city_0')
        .fill('na');
    await page.locator('#accomodation_address_0')
        .fill('na');


    // =========================================================================
    // STAGE-AWARE LOOKUP HELPER
    // Both forms are submitted with Order ID + passport + captcha, and the page
    // they land on must match the stage the application is actually on.
    // =========================================================================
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


    // =====================================
    // 8. SUBMIT & PREVIEW
    // =====================================

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '02-application-detail-filled');
    await page.getByRole('button', { name: 'Submit & Preview' })
        .click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }
    await page.waitForTimeout(1000);
    await capturescreenshot(page, '03-preview-page');

    // The Order ID is captured once here and reused for every checkpoint: later pages
    // (documents, payment) do not reliably print it, and re-reading it there can pick up
    // unrelated prose instead of the ID.
    orderId = (await extractOrderId(page, '#order_id_spn, #order_id, [data-order-id]')) || '';
    expect(orderId, 'Portal did not show an Order ID on the preview page — stopping before any lookup').not.toBe('');

    // =========================================================================
    // DIRECT URL VERIFICATION: PREVIEW STAGE
    // =========================================================================
    await checkStage('preview');

    // Verify the captured preview link immediately, before the flow continues.
    if (process.env.RUN_POPUP_TEST === 'true') {
        const previewPopup = await runPopupCredentialVerification({
            specKey: 'djibouti-evisa.spec.ts',
            browserName: 'chromium',
        });
        expect(previewPopup.status, previewPopup.reason || 'Preview link credential popup failed').toBe('PASS');
        clearCapturedPopupContext();
    }

    await page.getByRole('button', { name: 'Confirm & Submit' })
        .click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }


    // =====================================
    // 9. UPLOAD FILES
    // =====================================

    await expect(page.locator('[id^="passport_form_"]'))
        .toBeVisible({ timeout: 15000 });

    const uploadFile = getUploadFile();

    // Upload Passport
    await page.locator('[id^="passport_form_"] input[type="file"]')
        .setInputFiles(uploadFile);
    await expect(page.locator('[id^="passport_delete_"] #XMLID_86_ path'))
        .toBeVisible({ timeout: 30000 });

    // Upload Photo (Note: Uses #Layer_1 instead of #XMLID_86_ path based on your snippet)
    await page.locator('[id^="photo_form_"] input[type="file"]')
        .setInputFiles(uploadFile);
    await expect(page.locator('[id^="photo_delete_"] #Layer_1'))
        .toBeVisible({ timeout: 30000 });

    // Upload Travel Itinerary
    await page.locator('[id^="travel_itinerary_form_"] input[type="file"]')
        .setInputFiles(uploadFile);
    await expect(page.locator('[id^="travel_itinerary_delete_"] #XMLID_86_ path'))
        .toBeVisible({ timeout: 30000 });

    // Upload Hotel Booking
    await page.locator('[id^="hotel_booking_form_"] input[type="file"]')
        .setInputFiles(uploadFile);
    await expect(page.locator('[id^="hotel_booking_delete_"] #XMLID_86_ path'))
        .toBeVisible({ timeout: 30000 });


    // =====================================
    // 10. SAVE & CONTINUE
    // =====================================

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '06-document-uploaded');

    // =========================================================================
    // DIRECT URL VERIFICATION: DOCUMENT UPLOAD STAGE
    // =========================================================================
    await checkStage('document-upload');

    // Verify the captured document link immediately, before the flow continues.
    if (process.env.RUN_POPUP_TEST === 'true') {
        const documentPopup = await runPopupCredentialVerification({
            specKey: 'djibouti-evisa.spec.ts',
            browserName: 'chromium',
        });
        expect(documentPopup.status, documentPopup.reason || 'Document link credential popup failed').toBe('PASS');
        clearCapturedPopupContext();
    }

    await page.getByRole('button', { name: 'Save & Continue' })
        .click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }


    // =====================================
    // 11. PAYMENT
    // =====================================

    await expect(
        page.getByRole('heading', { name: 'Pay Your Application Fee' })
    ).toBeVisible({ timeout: 30000 });

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '09-payment-page');

    await expect(
        page.getByRole('heading', { name: 'Application Detail' })
    ).toBeVisible();

    // =========================================================================
    // DIRECT URL VERIFICATION: PAYMENT STAGE
    // =========================================================================
    await checkStage('payment');

    await expect(
        page.getByText('dm443790@gmail.com')
    ).toBeVisible();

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

test.describe('Djibouti Visa status verification', () => {
    test.describe.configure({ retries: 0 });

    // @section: Status Check
    test('checks each order id + passport number and asserts the status shown on the page', async ({ page }) => {
        test.setTimeout(600_000);

        const dataPath = path.resolve(process.cwd(), 'tests', 'status-verifications.json');
        const raw = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
        const portalBlock: StatusPortalBlock | undefined = raw?.portals?.['djibouti-evisa'];
        expect(portalBlock, 'No "bahrain-visas" block in tests/status-verifications.json').toBeTruthy();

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

                    // Djibouti now redirects the status lookup to the applicant dashboard, which shows
                    // every traveller on the order. Isolate the card for this passport number so the
                    // expected status is checked against the right applicant instead of the whole page.
                    let resultText = '';
                    const applicantCard = captureTarget
                        .locator('div, section, article, li')
                        .filter({ hasText: new RegExp('Passport:\\s*' + String(entry.passportNumber) + '\\b', 'i') })
                        .first();
                    if (await applicantCard.isVisible({ timeout: 10_000 }).catch(() => false)) {
                        resultText = (await applicantCard.innerText().catch(() => ''))
                            .replace(/\s+/g, ' ')
                            .trim();
                    } else {
                        const visibleResults = captureTarget.locator(resultSelector);
                        await visibleResults.first().waitFor({ state: 'visible', timeout: 20_000 }).catch(() => {});
                        resultText = (((await visibleResults.allInnerTexts().catch(() => [])) || []).join(' '))
                            .replace(/\s+/g, ' ')
                            .trim();
                    }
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
test.describe('Djibouti Evisa contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'djibouti-evisa');
        expect(result.status, result.reason || 'Djibouti Evisa Contact Us submission failed').toBe('PASS');
    });
});
