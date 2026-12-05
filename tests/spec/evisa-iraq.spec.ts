import { test, expect, capturescreenshot, verifyDirectUrls, extractOrderId } from '../../utils/baseTest';
import {
    getArrivalDate,
    getDepartureDate,
    getDateOfBirth,
    getPassportIssueDate,
    getPassportExpiryDate
} from '../../utils/date';
import fs from 'fs';
import path from 'path';

// Portal facts confirmed from the Iraq site's own application page.
const PORTAL = 'https://evisa-iraq.org';
const LOOKUP_URLS = [
    `${PORTAL}/track-application/`,
    `${PORTAL}/complete-partially/`,
];
const PASSPORT = '111';

test('evisa-iraq.org — Iraq Visa Application', async ({ page, waitForCaptcha, getUploadFile }) => {
    // Six lookups over three stages plus captcha and upload settling do not fit the 120s budget.
    test.setTimeout(300_000);

    // =====================================
    // SET UP CAPTCHA LISTENER BEFORE NAV
    // =====================================

    const captchaPromise = waitForCaptcha(page);


    // =====================================
    // NAVIGATE
    // =====================================

    const response = await page.goto(`${PORTAL}/apply-now/`);
    expect(response?.status()).toBe(200);
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }


    // =====================================
    // GENERAL DETAILS
    // =====================================

    await page.getByRole('textbox', { name: 'name' })
        .fill('Rupesh');

    await page.getByRole('textbox', { name: 'email' })
        .fill('dm443790@gmail.com');

    // The phone country already defaults to India (+91) on this portal — the picker has no
    // search box, so the number goes in as-is. The cookie banner covers the form until closed.
    const cookieAccept = page.locator('#cookie_action_accept');
    if (await cookieAccept.isVisible()) {
        await cookieAccept.click();
    }

    await page.getByRole('textbox', { name: 'phone' })
        .fill('9876543210');

    const arrival = getArrivalDate();
    await page.locator('#yr_arrival')
        .selectOption(arrival.year);
    await page.locator('#mon_arrival')
        .selectOption(arrival.month);
    await page.locator('#day_arrival')
        .selectOption(arrival.day);

    const departure = getDepartureDate();
    await page.locator('#yr_departure')
        .selectOption(departure.year);
    await page.locator('#mon_departure')
        .selectOption(departure.month);
    await page.locator('#day_departure')
        .selectOption(departure.day);

    // This portal lists only the eligible nationalities; India is not one of them, so the
    // option values differ from the other portals on this engine (`105` is Germany here).
    await page.locator('#nationality_gen')
        .selectOption('105');


    // =====================================
    // CAPTCHA
    // =====================================

    const captcha = await captchaPromise;
    await page.getByRole('textbox', { name: 'Captcha' })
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

    // This portal rebuilds the applicant block from /api/ whenever a select changes
    // (`change_visa_type`), and that rebuild drops every value typed before it landed. The
    // trigger selects are therefore set first and given time to settle, and the plain fields
    // are filled afterwards; the submit step repeats the fill if the rebuild still ate one.
    const fillPlainFields = async () => {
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
        await page.locator('#day_dob_0')
            .selectOption(dob.day);

        const issue = getPassportIssueDate();
        await page.locator('#yr_pass_issue_0')
            .selectOption(issue.year);
        await page.locator('#mon_pass_issue_0')
            .selectOption(issue.month);
        await page.locator('#day_pass_issue_0')
            .selectOption(issue.day);

        const expiry = getPassportExpiryDate();
        await page.locator('#yr_pass_exp_0')
            .selectOption(expiry.year);
        await page.locator('#mon_pass_exp_0')
            .selectOption(expiry.month);
        await page.locator('#day_pass_exp_0')
            .selectOption(expiry.day);

        await page.locator('#pass_no_0')
            .fill(PASSPORT);

        await page.locator('#gender_0').selectOption('Male');

        await page.locator('#passport_type_0')
            .selectOption('Ordinary Passport')
            .catch(() => {});

        // "Accommodation name and full address" exists only once the block is built.
        await page
            .locator('#host_address_0, [id*="accommodation" i][id$="_0"], input[name*="accommodation" i]')
            .first()
            .fill('testing')
            .catch(() => {});
    };

    const fillRequiredSelects = async () => {
        // The applicant's own nationality is required, and the visa-type list is only fetched
        // once a nationality is chosen (`change_visa_type` -> /api/).
        if (!(await page.locator('#nationality_0').inputValue().catch(() => ''))) {
            await page.locator('#nationality_0').selectOption('105');
        }

        const visaType = page.locator('#visa_type_0');
        await expect(visaType.locator('option').nth(1), 'Visa Type list was never populated')
            .toBeAttached({ timeout: 30_000 });
        if (!(await visaType.inputValue().catch(() => ''))) {
            const visaTypeLabels = (await visaType.locator('option').allTextContents())
                .map((text) => text.trim())
                .filter((text) => text && !/select/i.test(text) && !/urgent/i.test(text));
            expect(visaTypeLabels.length, 'Visa Type list has no selectable option').toBeGreaterThan(0);
            await visaType.selectOption({ label: visaTypeLabels[0] });
            console.log(`Visa type: ${visaTypeLabels[0]}`);
        }

        // Occupation, Accommodation type and anything else this portal marks required are drawn
        // from the order form the /api/ release builds, so their option values differ from the
        // other portals on this engine. A select still showing its placeholder text is empty no
        // matter what value that placeholder carries, and it is filled from the portal's list.
        const applicantSelects = page.locator('select:visible');
        const applicantSelectCount = await applicantSelects.count();
        const unfillable: string[] = [];
        for (let i = 0; i < applicantSelectCount; i++) {
            const select = applicantSelects.nth(i);
            const id = (await select.getAttribute('id')) || `select#${i}`;
            if (['nationality_gen', 'nationality_0', 'visa_type_0'].includes(id)) {
                continue;
            }
            const chosen = await select.evaluate((element) => {
                const option = (element as HTMLSelectElement).selectedOptions[0];
                const text = (option?.textContent || '').trim();
                return {
                    empty: !option || !option.value || /^(select|choose|--)/i.test(text),
                };
            });
            if (!chosen.empty) {
                continue;
            }
            const values = await select.locator('option').evaluateAll((options) =>
                options
                    .filter((option) => {
                        const opt = option as HTMLOptionElement;
                        return opt.value && !/^(select|choose|--)/i.test((opt.textContent || '').trim());
                    })
                    .map((option) => (option as HTMLOptionElement).value)
            );
            if (!values.length) {
                unfillable.push(id);
                continue;
            }
            await select.selectOption(values[0]);
            console.log(`Filled required select #${id} with "${(await select.locator('option:checked').innerText()).trim()}"`);
            await page.waitForTimeout(1_500);
        }
        expect(unfillable, `Required selects with no selectable option: ${unfillable.join(', ')}`).toEqual([]);
    };

    const emptyApplicantFields = async (): Promise<string[]> =>
        page
            .locator('input[id$="_0"]:visible, select[id$="_0"]:visible')
            .evaluateAll((elements) =>
                elements.filter((element) => !(element as HTMLInputElement).value).map((element) => element.id)
            );

    await fillRequiredSelects();
    await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
    await fillPlainFields();
    await page.waitForTimeout(500);


    await page.waitForTimeout(1000);
    await capturescreenshot(page, '02-application-detail-filled');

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

    // "Submit & Preview" is the step that mints the temporary order id: it is awaited between
    // attempts, so a rebuild that ate a value costs one retry and never a second application.
    for (let attempt = 1; attempt <= 3 && !orderId; attempt++) {
        const missing = await emptyApplicantFields();
        if (missing.length) {
            console.log(`Attempt ${attempt}: refilling applicant fields ${missing.join(', ')}`);
            await fillRequiredSelects();
            await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
            await fillPlainFields();
        }

        await page.getByRole('button', { name: 'Submit & Preview' })
            .click();
        try {
            await page.waitForLoadState('networkidle', { timeout: 5000 });
        } catch {
            console.log('Network never went idle, continuing anyway');
        }

        await page.locator('#order_id_p, #order_id_spn, #order_id')
            .first()
            .waitFor({ state: 'visible', timeout: 30_000 })
            .catch(() => {});
        await page.waitForTimeout(500);
        orderId = (await extractOrderId(page, '#order_id_spn, #order_id, [data-order-id]')) || '';

        if (!orderId) {
            // The portal refused: log what it objects to instead of failing blind.
            const messages = await page.locator('.err_spn, .text-danger, .invalid-feedback').allInnerTexts().catch(() => []);
            console.log(`Attempt ${attempt}: no order id. Validation:`, messages.map((m) => m.trim()).filter(Boolean).join(' | ') || '(none shown)');
            console.log(`Attempt ${attempt}: empty applicant fields:`, (await emptyApplicantFields()).join(', ') || '(none)');
        }
    }
    expect(orderId, 'Portal did not show an Order ID on the preview page — stopping before any lookup').not.toBe('');

    await page.waitForTimeout(500);
    await capturescreenshot(page, '03-preview-page');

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

    // This portal renders the upload sections from the order itself (a direct visit with no
    // order answers `alert("Application not found.")`), so the sections are read live here
    // instead of being assumed: every file input on the page is one required document.
    await page.waitForURL((url) => url.pathname.includes('document-upload'), { timeout: 45_000 });
    await page.waitForTimeout(2_000);

    const fileInputs = page.locator('input[type="file"]');
    await fileInputs.first().waitFor({ state: 'attached', timeout: 30_000 });
    const fileInputCount = await fileInputs.count();
    const sectionIds = await fileInputs.evaluateAll((inputs) => inputs.map((input) => {
        const form = (input as HTMLElement).closest('form');
        return form?.id || (input as HTMLInputElement).name || '(unnamed)';
    }));
    console.log(`Document page offers ${fileInputCount} upload field(s): ${sectionIds.join(', ')}`);
    expect(fileInputCount, 'Document page has no upload field to attach the file to').toBeGreaterThan(0);

    for (let i = 0; i < fileInputCount; i++) {
        await fileInputs.nth(i).setInputFiles(uploadFile);
        console.log(`Uploaded into ${sectionIds[i]}`);
        await page.waitForTimeout(1_500);
    }

    // The template raises `ajax-in-progress` on <body> while an upload is still in flight.
    await expect(page.locator('body')).not.toHaveClass(/ajax-in-progress/, { timeout: 60_000 });
    await page.waitForTimeout(1_000);
    await capturescreenshot(page, '06-document-uploaded');


    // =====================================
    // PAYMENT
    // =====================================

    // ── CHECKPOINT: document upload (verified while still on the page) ──
    await checkStage('document-upload');

    await page.locator('#save_continue_btn, .sub_of, button:has-text("Save & Continue")')
        .first()
        .click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    // A missing document keeps the order on this page (the portal re-validates every upload
    // flag before moving), so the payment stage is what proves the uploads were accepted.
    const movedToPayment = await page
        .waitForURL((url) => url.pathname.includes('visa-payment'), { timeout: 60_000 })
        .then(() => true)
        .catch(() => false);
    if (!movedToPayment) {
        const pageText = await page.locator('body').innerText().catch(() => '');
        console.log('Save & Continue did not reach payment. Page says:', pageText.replace(/\s+/g, ' ').slice(0, 400));
        await capturescreenshot(page, 'doc-page-stuck');
    }
    expect(page.url(), 'Save & Continue did not move the order to the payment stage')
        .toContain('/visa-payment/');

    await page.waitForTimeout(1_000);
    await capturescreenshot(page, '09-payment-page');

    // ── CHECKPOINT: payment ─────────────────────────────────────
    await checkStage('payment');

});

// =====================================
// SECTION: Status Check
// =====================================
// Read-only application status verification (lookup only). Order ids, passport
// numbers and expected page text come from tests/status-verifications.json
// under portals["evisa-iraq"] — nothing is hard-coded in this block.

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

test.describe('Evisa Iraq status verification', () => {
    test.describe.configure({ retries: 0 });

    // @section: Status Check
    test('checks each order id + passport number and asserts the status shown on the page', async ({ page }) => {
        test.setTimeout(600_000);

        const dataPath = path.resolve(process.cwd(), 'tests', 'status-verifications.json');
        const raw = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
        const portalBlock: StatusPortalBlock | undefined = raw?.portals?.['evisa-iraq'];
        expect(portalBlock, 'No "evisa-iraq" block in tests/status-verifications.json').toBeTruthy();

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
test.describe('Evisa Iraq contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'evisa-iraq');
        expect(result.status, result.reason || 'Evisa Iraq Contact Us submission failed').toBe('PASS');
    });
});
