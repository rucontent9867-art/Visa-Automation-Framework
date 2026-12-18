import { test, expect, getUploadFile, capturescreenshot, verifyDirectUrls, extractOrderId, registerPortalLogin } from '../../utils/baseTest';
import fs from 'fs';
import path from 'path';
import {
    getArrivalDate,
    getDateOfBirth,
    getPassportExpiryDate
} from '../../utils/date';

// ── Portal facts, in one place ───────────────────────────────────────
const PORTAL = 'https://visit-cameroon.info';
// /visa-status/ and /complete-partially/ are 404s on this portal. The two live lookup
// pages, both linked from the portal itself and checked without a browser (HTTP 200):
//   /application-status/  -> application_id_status + passport_no_status + #chk (check_status)
//   /complete-ongoing/    -> temporary_application_id + #chk (complete_partially_filled)
const LOOKUP_URLS = [
    `${PORTAL}/application-status/`,
    `${PORTAL}/complete-ongoing/`,
];
const PASSPORT = '111'; // the exact value typed into the application below

// The lookups submit through the portal's own buttons. The shared verifier's text-based
// selectors (`button:has-text("Status")`) match the status page's FAQ accordion button, which
// sits earlier in the DOM and opens a question instead of running the lookup — so the form
// was never submitted. These ids are the real controls, one per page.
const SUBMIT_BUTTONS = '#check_status_btn, #complete_btn';

// Logged-In Mode ("Test on Login"): the Cameroon dashboard uses a two-step login
// (email -> Access Dashboard -> password -> Login). Direct JS calls to user_login2()
// avoid a passkey auto-check race on the button click. Credentials come from Login Settings;
// a saved session/cookies can also be used. The portal may ask for an image captcha after
// repeated sign-in attempts; use a saved session in Login Settings if that appears.
async function isCameroonLoggedIn(page: any): Promise<boolean> {
    const emailVisible = await page.locator('#crn-email_login').isVisible().catch(() => false);
    if (emailVisible) return false;
    const logout = page.locator('.crn-logout-button:visible, #crn-user_logout:visible, .crn-dash-tab-logout:visible').first();
    if (await logout.isVisible().catch(() => false)) return true;
    const bodyText = await page.locator('body').innerText().catch(() => '');
    return /\bLogout\b/i.test(bodyText) && !emailVisible;
}

async function assertCameroonLoggedIn(page: any): Promise<void> {
    await expect(page.locator('#crn-email_login')).toBeHidden({ timeout: 15000 });
    const logout = page.locator('.crn-logout-button:visible, .crn-dash-tab-logout:visible, #crn-user_logout:visible').first();
    await expect(logout).toBeVisible({ timeout: 15000 });
}

registerPortalLogin({
    loginUrl: `${PORTAL}/my-applications-dashboard/`,
    verifyUrl: `${PORTAL}/my-applications-dashboard/`,
    verifyLoggedIn: async (page) => {
        await assertCameroonLoggedIn(page);
        return true;
    },
    async login({ page, credentials }) {
        await page.goto(`${PORTAL}/my-applications-dashboard/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await page.locator('#crn-email_login').waitFor({ state: 'visible', timeout: 30000 });
        if (!(await page.locator('#crn-email_login').isVisible().catch(() => false))) return;

        await page.locator('#crn-email_login').fill(credentials.email);
        await page.waitForTimeout(1000);
        await page.evaluate(() => (window as any).user_login2());

        const captchaRow = page.locator('#crn-login_captcha_row');
        const passwordField = page.locator('#crn-password_login');
        const stepDeadline = Date.now() + 20000;
        while (Date.now() < stepDeadline) {
            if (await passwordField.isVisible().catch(() => false)) break;
            if (await captchaRow.isVisible().catch(() => false)) {
                throw new Error('Cameroon login requires the image security check (captcha). Use a saved session in Login Settings.');
            }
            await page.waitForTimeout(500);
        }
        if (!(await passwordField.isVisible().catch(() => false))) {
            throw new Error('Cameroon login did not open the password step.');
        }

        await passwordField.fill(credentials.password);
        await page.waitForTimeout(300);
        await page.evaluate(() => (window as any).user_login2());

        const verifyDeadline = Date.now() + 25000;
        while (Date.now() < verifyDeadline) {
            if (await captchaRow.isVisible().catch(() => false)) {
                throw new Error('Cameroon login requires the image security check (captcha). Use a saved session in Login Settings.');
            }
            if (await isCameroonLoggedIn(page).catch(() => false)) {
                await assertCameroonLoggedIn(page);
                return;
            }
            const errorText = (
                (await page.locator('.crn-forget_email_success').innerText().catch(() => '')) ||
                (await page.locator('#crn-pass_msg_login').innerText().catch(() => '')) ||
                (await page.locator('.crn-email_msg_login').innerText().catch(() => ''))
            ).trim();
            if (errorText) throw new Error(`Cameroon login failed: ${errorText}`);
            await page.waitForTimeout(500);
        }
        throw new Error('Cameroon login did not reach a signed-in state.');
    },
});

test('visit-cameroon.info — Cameroon Visa Application', async ({ page, waitForCaptcha }) => {
    // The flow plus two lookup pages per checkpoint runs past the config's 120 s default: on
    // the 2026-11-30 re-run the payment-stage lookup was still on the form when the global
    // timeout fired, which closed the page mid-submit ("Target page, context or browser has
    // been closed") and reported the lookup as failed even though the flow itself was fine.
    test.setTimeout(300_000);

    // =====================================
    // SET UP CAPTCHA LISTENER BEFORE NAV
    // =====================================

    const captchaPromise = waitForCaptcha(page);


    // =====================================
    // NAVIGATE
    // =====================================

    const response = await page.goto(`${PORTAL}/application/`);
    expect(response?.status()).toBe(200);
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }


    // =====================================
    // GENERAL DETAILS
    // =====================================

    await page.locator('#name')
        .fill('Rupesh');

    await page.locator('#email_id')
        .fill('dm443790@gmail.com');

    await page.getByRole('textbox', { name: 'Your Working Contact/WhatsApp' })
        .click();
    await page.getByRole('combobox', { name: 'Selected country' })
        .click();
    await page.getByRole('combobox', { name: 'Search' })
        .fill('india');
    await page.getByRole('option', { name: 'India +' })
        .click();
    await page.getByRole('textbox', { name: 'Your Working Contact/WhatsApp' })
        .click();
    await page.getByRole('textbox', { name: 'Your Working Contact/WhatsApp' })
        .fill('9876543210');

    const arrival = getArrivalDate();
    await page.locator('#yr_arrival')
        .selectOption(arrival.year);
    await page.locator('#mon_arrival')
        .selectOption(arrival.month);
    await page.locator('#day_arrival')
        .selectOption(arrival.day);

    await page.locator('#nationality_gen')
        .selectOption('42');

    await page.locator('#chk')
        .click();


    // =====================================
    // CAPTCHA
    // =====================================

    const captcha = await captchaPromise;
    await page.locator('#chk')
        .fill(captcha);


    // =====================================
    // REGISTER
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
    // PASSPORT
    // =====================================

    await page.getByRole('textbox', {
        name: 'Name as per Passport',
        exact: true
    }).fill('Rupesh');

    await page.getByRole('textbox', { name: 'Surname as per Passport' })
        .fill('testing');

    const dob = getDateOfBirth();
    await page.locator('#yr_dob_0')
        .selectOption(dob.year);
    await page.locator('#mon_dob_0')
        .selectOption(dob.month);

    const expiry = getPassportExpiryDate();
    await page.locator('#yr_pass_exp_0')
        .selectOption(expiry.year);
    await page.locator('#mon_pass_exp_0')
        .selectOption(expiry.month);

    await page.locator('#pass_no_0')
        .fill(PASSPORT);

    await page.locator('#occupation_0')
        .selectOption('CHARITY-SOCIAL WORKER');

    await page.locator('#not_above_house_no_0')
        .fill('testing');

    await page.locator('#purpose_of_visit_0')
        .selectOption('Mission');


    // =========================================================================
    // STAGE-AWARE LOOKUP HELPER
    // =========================================================================
    let orderId = '';

    // Two checkpoints only. `/document-upload/<b64>/` is guarded by "Verify Order Access" for
    // any visit that does not come from the flow (the page hides its uploads behind that gate),
    // so a lookup landing there cannot be told apart from the gate. The documents are walked in
    // the flow below and proven by the page's own `<name>_uplod_<applicantId>` flags instead
    // (the "✓ Uploaded" badge this generation ships is dead code: its container never renders).
    const checkStage = async (stage: 'preview' | 'payment') => {
        expect(orderId, `Order ID missing before the ${stage} checkpoint`).not.toBe('');
        const { results } = await verifyDirectUrls(page, {
            orderId,
            passportNumber: PASSPORT,
            stageName: stage,
            urls: LOOKUP_URLS,
            customSelectors: { submitBtn: SUBMIT_BUTTONS },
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
    // PREVIEW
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

    // Captured once, on the preview page, and reused for every later checkpoint.
    await page.locator('#order_id_p, #order_id_spn, #order_id')
        .first()
        .waitFor({ state: 'visible', timeout: 30000 })
        .catch(() => {});
    await page.waitForTimeout(1000);
    orderId = (await extractOrderId(page, '#order_id_spn, #order_id, [data-order-id]')) || '';
    expect(orderId, 'Portal did not show an Order ID on the preview page — stopping before any lookup').not.toBe('');

    // =========================================================================
    // DIRECT URL VERIFICATION: PREVIEW STAGE
    // =========================================================================
    await checkStage('preview');
    await page.getByRole('button', { name: 'Confirm & Submit' })
        .click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }


    // =====================================
    // UPLOAD FILE
    // =====================================

    const uploadFile = getUploadFile();

    // The document page (reached only from the flow) renders one slot per document, id
    // `<name>_<applicantId>`, and keeps the page's own accepted-upload flag in
    // `<name>_uplod_<applicantId>`: '1' only after the server answered SUCCESS (§11.12).
    await page.locator('input[type="file"][id^="passport_"]').first()
        .waitFor({ state: 'attached', timeout: 30000 });
    const uploadSections = [
        'passport',
        'round_ticket',
        'vaccine_certificate',
        'hotel_booking',
        'funds',
        'business_invitation'
    ];

    for (const section of uploadSections) {
        await page.locator(`input[type="file"][id^="${section}_"]`)
            .first()
            .setInputFiles(uploadFile);
        await expect
            .poll(
                async () => {
                    const flag = page.locator(`input[type="hidden"][id^="${section}_uplod_"]`).first();
                    return (await flag.count()) ? await flag.inputValue() : '';
                },
                { timeout: 60000, message: `${section} upload was not accepted by the portal` }
            )
            .toBe('1');
    }


    // =====================================
    // PAYMENT
    // =====================================

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '06-document-uploaded');

    await page.getByRole('button', { name: 'Save & Continue' })
        .click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    await expect(
        page.getByRole('heading', { name: 'Pay Application Processing Fee' })
    ).toBeVisible();

    // =========================================================================
    // DIRECT URL VERIFICATION - STAGE 3: PAYMENT STAGE
    // =========================================================================
    await checkStage('payment');

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '09-payment-page');

    await expect(
        page.getByText('dm443790@gmail.com')
    ).toBeVisible();

      console.log(
        `\n================ PAYMENT PAGE URL ================\n${page.url()}\n====================================================\n`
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

test.describe('Cameroon Visa status verification', () => {
    test.describe.configure({ retries: 0 });

    // @section: Status Check
    test('checks each order id + passport number and asserts the status shown on the page', async ({ page }) => {
        test.setTimeout(600_000);

        const dataPath = path.resolve(process.cwd(), 'tests', 'status-verifications.json');
        const raw = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
        const portalBlock: StatusPortalBlock | undefined = raw?.portals?.['cameroon-evisa'];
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
test.describe('Cameroon Visa contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'cameroon-visa');
        expect(result.status, result.reason || 'Cameroon Visa Contact Us submission failed').toBe('PASS');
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
// // Run alone with: npx playwright test cameroon-evisa --grep "Watch Page"
// test.describe('Watch Page', () => {
//   test.describe.configure({ retries: 0 });
// 
//   test('posts one comment on the video watch page', async ({ page }) => {
//     const { submitWatchPageComment } = await import('../../utils/watchPage');
//     const result = await submitWatchPageComment(page, 'cameroon-evisa');
//     expect(result.status, result.reason || 'Cameroon E-Visa watch page comment failed').toBe('PASS');
//   });
// });
