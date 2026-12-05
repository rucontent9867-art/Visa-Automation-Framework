import { test, expect, capturescreenshot, verifyDirectUrls } from '../../utils/baseTest';
import {
    getArrivalDate,
    getDepartureDate,
    getDateOfBirth,
    getPassportIssueDate,
    getPassportExpiryDate,
} from '../../utils/date';
import fs from 'fs';
import path from 'path';
import {
    clickIfVisible,
    continueToPayment,
    dismissDatePicker,
    fillIfPresent,
    listUploadSections,
    pickOption,
    readOrderId,
    repairNamedFields,
    selectDateParts,
    sweepEmptyRequiredFields,
    uploadWithProof,
    TEST_EMAIL,
    TEST_PHONE,
} from '../../utils/portalForm';

// ── Portal facts, in one place ───────────────────────────────────────
// Verified without a browser (curl + the pages' own JS), 2026-11-30:
//   /apply-now/                 200  entry; #name + #email_id + #phn_num + #nationality_gen + #chk
//   /check-application-status/  200  #application_id_status + #passport_no_status + #chk,
//                                    button#check_status_btn[name=check_status]
//   /complete-partially/        200  #temporary_application_id + #chk,
//                                    button#complete_btn[name=complete_partially_filled]
//   /visa-status/, /application-status/, /track-application/, /status/  -> 404
// Stages: /apply-now/?a=edit&o=<b64>, /document-upload/<b64>/, /visa-payment/<b64>
// NATIONALITY: India = 30 in the live 221-option list (the old spec sent 41 = Argentina).
const PORTAL = 'https://sri-lanka-evisa.info';
const LOOKUP_URLS = [
    `${PORTAL}/check-application-status/`,
    `${PORTAL}/complete-partially/`,
];
const NATIONALITY_VALUE = '30';
const NATIONALITY_LABEL = /^india$/i;
const PASSPORT = '111'; // the exact value typed into #pass_no_0 below

test('sri-lanka-evisa.info — Sri Lanka Visa Application', async ({ page, waitForCaptcha, getUploadFile }) => {
    test.setTimeout(300_000);

    // ── Captcha listener before nav ──
    const captchaPromise = waitForCaptcha(page);

    const response = await page.goto(`${PORTAL}/apply-now/`);
    expect(response?.status()).toBe(200);
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }


    // ── General details ──

    await page.locator('#name').fill('Rupesh');
    await page.locator('#email_id').fill(TEST_EMAIL);

    const countryBox = page.getByRole('combobox', { name: 'Selected country' });
    await countryBox.click().catch(() => {});
    if (!(await page.getByRole('combobox', { name: 'Search' }).isVisible().catch(() => false))) {
        await countryBox.locator('div').nth(1).click().catch(() => {});
    }
    await page.getByRole('combobox', { name: 'Search' }).fill('india');
    await page.getByRole('option', { name: 'India +' }).first().click();
    await page.getByRole('textbox', { name: /phone/i }).fill(TEST_PHONE);

    await page.locator('#nationality_gen').selectOption(NATIONALITY_VALUE);

    await selectDateParts(page, 'arrival', getArrivalDate());
    await selectDateParts(page, 'departure', getDepartureDate());

    const captcha = await captchaPromise;
    console.log('Decoded CAPTCHA:', captcha);
    await page.locator('#chk').fill(captcha);

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '01-registration-filled');
    await page.getByRole('button', { name: 'Register' }).click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    // The applicant block is rendered from /api/ after Register; wait for the field itself.
    await page.locator('#givenname_0, #pass_no_0').first().waitFor({ state: 'visible', timeout: 30_000 });


    // ── Applicant details ──

    if (!(await fillIfPresent(page, '#givenname_0', 'testing'))) {
        await page.getByRole('textbox', { name: /given\/first name|name as per passport/i }).first().fill('Rupesh').catch(() => {});
    }
    if (!(await fillIfPresent(page, '#surname_0', 'testing'))) {
        await page.getByRole('textbox', { name: /surname|last name/i }).first().fill('testing').catch(() => {});
    }

    await page.locator('#pass_no_0').fill(PASSPORT);

    await selectDateParts(page, 'dob_0', getDateOfBirth());
    await selectDateParts(page, 'pass_issue_0', getPassportIssueDate());
    await selectDateParts(page, 'pass_exp_0', getPassportExpiryDate());

    // Address / contact fields are rendered from /api/; filled only when present.
    await fillIfPresent(page, '#address_0', 'testing');
    await fillIfPresent(page, '#ref_add_in_0', 'testing');
    await fillIfPresent(page, '#ref_phone_in_0', TEST_PHONE);

    await pickOption(page, '#gender_0', /^male$/i);
    await pickOption(page, '#nationality_0', NATIONALITY_LABEL);
    await pickOption(page, '#country_of_birth_0', NATIONALITY_LABEL);
    await pickOption(page, '#occupation_0');
    await pickOption(page, '#marital_status_0', /single|unmarried|never/i);
    await pickOption(page, '#visa_type_0', /tourist|holiday|single|short/i);
    await pickOption(page, '#purpose_of_visit_0', /tourism|holiday|visit|sight/i);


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


    // ── Submit & Preview ──

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '02-application-detail-filled');
    await sweepEmptyRequiredFields(page, PASSPORT);
    await dismissDatePicker(page);

    const submitPreview = async () => {
        if (await clickIfVisible(page, '#register_data')) return;
        await page.getByRole('button', { name: /Submit & Preview|Confirm & Submit/ }).click();
    };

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
        await dismissDatePicker(page);
    }

    await capturescreenshot(page, '03-preview-page');
    expect(
        previewReached,
        'Submit & Preview was rejected: the portal never showed #order_id_p (no Order ID, so no lookup may run)'
    ).toBe(true);

    await page.waitForTimeout(3000);
    await verifyWithRetry('preview');


    // ── Confirm & Submit -> document page ──

    // The preview page re-renders the applicant block: the address filled before the
    // visa-type/purpose selects is reset, and "Address in Sri Lanka" (#host_address_0) is a
    // separate required field. Both showed "Please fill correct Detail" on the last run and
    // blocked the document page. Fill them at confirm time, and if the portal still refuses,
    // read its own error labels, repair them, and try once more (two submits, no blind wait).
    const fillApplicantAddresses = async () => {
        await fillIfPresent(page, '#address_0', 'testing');
        await fillIfPresent(page, '#host_address_0', 'testing');
    };

    // The document page is a separate route (/document-upload/<b64>/) whose upload slots are
    // rendered after the navigation as `<name>_uplod_<id>`, and it has no "Confirm & Submit"
    // button at all - only "Save & Continue". Run 18 proved this: the confirm had already
    // worked, the old guard looked for a `passport_form_` block that this portal never
    // renders, then clicked the submit control a second time on the document page and timed
    // out. Detect by route plus upload slot, and never click a submit that is not on screen.
    // A predicate, not a regex literal: the escaped form used previously could never match a
    // URL at all (run 19 reached the document page and still reported it as unreachable).
    const isDocumentUrl = (url: URL) => url.pathname.includes('/document-upload/');
    const onDocumentPage = async (timeout: number): Promise<boolean> => {
        const navigated = await page
            .waitForURL(isDocumentUrl, { timeout })
            .then(() => true)
            .catch(() => false);
        if (!navigated) return false;
        // Presence, not visibility: this portal hides both signals on purpose (input[type=file]
        // carries style="display: none" and #<name>_uplod_<id> is type="hidden"), so a
        // visibility wait could never pass even with the page fully rendered.
        return page
            .locator('input[type="file"], input[id*="_uplod_"]')
            .first()
            .waitFor({ state: 'attached', timeout: 20_000 })
            .then(() => true)
            .catch(() => false);
    };

    const openDocumentPage = async (): Promise<boolean> => {
        for (let attempt = 1; attempt <= 2; attempt++) {
            if (await onDocumentPage(1_000)) return true;
            const submitControl = page
                .getByRole('button', { name: /Confirm & Submit|Submit & Preview/ })
                .first();
            if (!(await submitControl.isVisible().catch(() => false))) break;
            await fillApplicantAddresses();
            await submitControl.click();
            try {
                await page.waitForLoadState('networkidle', { timeout: 5000 });
            } catch {
                console.log('Network never went idle, continuing anyway');
            }
            if (await onDocumentPage(30_000)) return true;
            const repaired = await repairNamedFields(page, PASSPORT, '0');
            if (!repaired) await sweepEmptyRequiredFields(page, PASSPORT);
            await fillApplicantAddresses();
            await dismissDatePicker(page);
        }
        return false;
    };

    const documentPageReached = await openDocumentPage();
    const remainingErrors = await page
        .locator('[id^="show_"]')
        .evaluateAll((els) =>
            els
                .filter((e) => (e as HTMLElement).offsetParent && (e.textContent || '').trim())
                .map((e) => `${e.id}: ${(e.textContent || '').trim()}`)
        )
        .catch(() => [] as string[]);
    expect(
        documentPageReached,
        `The document page never became usable. url=${page.url()} Portal errors: ${
            remainingErrors.slice(0, 6).join(' | ') || 'none reported'
        }`
    ).toBe(true);

    // The portal refuses to move while any #<name>_uplod_<id> is still 0, so every rendered
    // slot is discovered and proven rather than assumed.
    const preferred = path.resolve(process.cwd(), 'tests', 'assets', '10kb.jpg');
    const uploadFile = fs.existsSync(preferred) ? preferred : getUploadFile();
    const sections = await listUploadSections(page);
    expect(sections.length, 'The document page rendered no upload sections').toBeGreaterThan(0);

    let proven = 0;
    for (const section of sections) {
        if (await uploadWithProof(page, section, uploadFile)) proven++;
    }
    console.log(`Uploads proven: ${proven}/${sections.length} (${sections.join(', ')})`);
    expect(proven, `${sections.length - proven} document slot(s) were not accepted by the portal`).toBe(
        sections.length
    );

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

test.describe('Sri Lanka Evisa status verification', () => {
    test.describe.configure({ retries: 0 });

    // @section: Status Check
    test('checks each order id + passport number and asserts the status shown on the page', async ({ page }) => {
        test.setTimeout(600_000);

        const dataPath = path.resolve(process.cwd(), 'tests', 'status-verifications.json');
        const raw = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
        const portalBlock: StatusPortalBlock | undefined = raw?.portals?.['sri-lanka-evisa'];
        expect(portalBlock, 'No "sri-lanka-evisa" block in tests/status-verifications.json').toBeTruthy();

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
test.describe('Sri Lanka Evisa contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'sri-lanka-evisa');
        expect(result.status, result.reason || 'Sri Lanka Evisa Contact Us submission failed').toBe('PASS');
    });
});
