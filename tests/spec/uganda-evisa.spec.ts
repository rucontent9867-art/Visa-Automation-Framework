/**
 * Uganda Visa Application - E2E Test
 */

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
import { continueToPayment } from '../../utils/portalForm';

// ── Portal facts, one place ───────────────────────────────────────────
const PORTAL = 'https://uganda-evisa.com';
const LOOKUP_URLS = [
    `${PORTAL}/track-application/`,
    `${PORTAL}/complete-partially/`,
];
const PASSPORT = '111';

test('uganda-evisa.com — Uganda Visa Application', async ({ page, waitForCaptcha, getUploadFile }) => {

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

    await page.getByRole('textbox', { name: 'name' })
        .fill('Rupesh');

    await page.getByRole('textbox', { name: 'email' })
        .fill('dm443790@gmail.com');

    await page.getByRole('combobox', { name: 'Selected country' })
        .click();
    await page.getByRole('combobox', { name: 'Search' })
        .fill('ind');
    await page.getByRole('option', { name: 'India +' })
        .click();

    await page.getByRole('textbox', { name: 'phone' })
        .fill('78945 61239');

    await page.locator('#nationality_gen')
        .selectOption('45');


    // ── Date fields ──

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


    // ── Fill captcha ──

    const captchaText = await captchaPromise;
    console.log('Decoded CAPTCHA:', captchaText);

    await page.getByRole('textbox', { name: 'Captcha' })
        .fill(captchaText);


    // ── Register ──

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '01-registration-filled');
    await page.getByRole('button', { name: 'Register' })
        .click();

    await page.getByRole('textbox', {
        name: 'Name as per Passport',
        exact: true
    }).waitFor();


    // ── Applicant details ──

    await page.getByRole('textbox', {
        name: 'Name as per Passport',
        exact: true
    }).fill('Rupesh');

    const dob = getDateOfBirth();
    await page.locator('#yr_dob_0')
        .selectOption(dob.year);
    await page.locator('#mon_dob_0')
        .selectOption(dob.month);
    await page.locator('#day_dob_0')
        .selectOption(dob.day);

    await page.getByRole('textbox', { name: 'Surname as per Passport' })
        .fill('testing');

    const passIssue = getPassportIssueDate();
    await page.locator('#yr_pass_issue_0')
        .selectOption(passIssue.year);
    await page.locator('#mon_pass_issue_0')
        .selectOption(passIssue.month);
    await page.locator('#day_pass_issue_0')
        .selectOption(passIssue.day);

    const passExp = getPassportExpiryDate();
    await page.locator('#yr_pass_exp_0')
        .selectOption(passExp.year);
    await page.locator('#mon_pass_exp_0')
        .selectOption(passExp.month);
    await page.locator('#day_pass_exp_0')
        .selectOption(passExp.day);

    await page.locator('#pass_no_0')
        .fill(PASSPORT);

    await page.locator('#address_0')
        .fill('testing');

    await page.locator('#accomodation_0')
        .fill('testing');

    await page.getByRole('button', { name: 'Next' })
        .click();


    // ── Travel History ──

    await page.locator('#year_visited_cn_10_0')
        .fill('testing');


    // ── Submit & Preview ──

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '02-application-detail-filled');
    await page.getByRole('button', { name: 'Submit & Preview' })
        .click();

    await expect(page.locator('#order_id_p')).toBeVisible({ timeout: 30000 });

    // ── Order ID captured once ──

    const orderId =
        (await page.locator('#order_id_spn').textContent())?.trim()
        || (await page.locator('#or').inputValue()).trim()
        || '';
    expect(orderId, 'Portal did not show an Order ID — stopping before any lookup').not.toBe('');

    // ── One helper enforces the stage rule ──

    const checkStage = async (stage: 'preview' | 'document-upload' | 'payment') => {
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

    // =======================================================================
    // CHECKPOINT: preview
    // =======================================================================
    await capturescreenshot(page, '03-preview-page');
    await checkStage('preview');


    // ── Confirm & Submit ──

    await page.getByRole('button', { name: 'Confirm & Submit' })
        .click();


    // ── Wait for dynamic upload page to load ──

    await expect(page.locator('[id^="passport_form_"]'))
        .toBeVisible({ timeout: 15000 });


    // ── Resolve upload file path ──

    const uploadFilePath = getUploadFile();

    if (!fs.existsSync(uploadFilePath)) {
        throw new Error(`No upload file found at ${uploadFilePath}`);
    }

    const uploadFileName = path.basename(uploadFilePath);


    // ── Upload files with validation ──

    // Hotel Booking is mandatory on this portal: leaving it empty blocks Save & Continue with
    // "Please upload a file!" even when the verification checkbox is ticked.
    const uploadSections = [
        'passport_form_',
        'photo_form_',
        'round_ticket_form_',
        'hotel_booking_form_'
    ];

    // Authoritative upload proof: the hidden #<name>_uplod_<appId> flag. The portal's own
    // final_submit(1) reads exactly that flag and, on a 0, paints "Please upload a file!" in
    // #<name>_error_ and returns before navigating. Run 15's failure DOM shows that red error
    // under Hotel Booking even though the section had displayed its "Uploaded" glyph, so the
    // glyph alone is not proof.
    const flagFor = (prefix: string) =>
        page.locator(`input[id^="${prefix.replace(/_form_$/, '')}_uplod_"]`).first();
    const isFlagged = async (prefix: string) =>
        (await flagFor(prefix).inputValue().catch(() => '0')).trim() === '1';

    const uploadOneDocument = async (prefix: string) => {
        const sectionLocator = page.locator(`[id^="${prefix}"]`).first();
        const fileInput = sectionLocator.locator('input[type="file"]').first();
        await fileInput.waitFor({ state: 'attached', timeout: 20000 });

        for (let attempt = 1; attempt <= 3; attempt++) {
            if (await isFlagged(prefix)) return;
            // The upload widget only accepts a file after its drop zone is clicked.
            await sectionLocator.getByText('Drag & drop your file').click().catch(() => {});
            await fileInput.setInputFiles(uploadFilePath);
            const deadline = Date.now() + 20000;
            while (Date.now() < deadline) {
                if (await isFlagged(prefix)) {
                    console.log(`Uploaded: ${prefix.replace(/_/g, ' ')} (${uploadFileName})`);
                    return;
                }
                await page.waitForTimeout(1000);
            }
            console.log(`[uganda] ${prefix} flag stayed 0 after attempt ${attempt} - retrying`);
        }

        await expect(
            await isFlagged(prefix),
            `The portal never accepted the ${prefix} upload with ${uploadFileName} (the flag final_submit checks)`
        ).toBe(true);
    };

    // A re-rendered panel can silently drop an upload back to 0, and the document-upload
    // lookups reload the page, so every flag is re-proven immediately before submitting.
    const ensureUploads = async () => {
        for (const section of uploadSections) {
            for (let round = 0; round < 2 && !(await isFlagged(section)); round++) {
                await page.waitForTimeout(1500);
                if (!(await isFlagged(section))) await uploadOneDocument(section);
            }
            await expect(
                await isFlagged(section),
                `#${section.replace(/_form_$/, '')}_uplod_ is still 0 before Save & Continue, so final_submit will refuse to move`
            ).toBe(true);
        }
    };

    // final_submit(1) also returns early while #varified ("I have verified that all the
    // documents are uploaded") is unticked - it only focuses the box and turns the label red,
    // so Save & Continue looks like a dead button.
    const markVerified = async () => {
        const box = page.locator('#varified').first();
        if (!(await box.count().catch(() => 0))) {
            console.log('[uganda] #varified is not rendered on this page - relying on the upload flags');
            return;
        }
        if (await box.isChecked().catch(() => false)) return;
        await box
            .check({ force: true })
            .catch(async () => box.click({ force: true, timeout: 10000 }).catch(() => {}));
        if (!(await box.isChecked().catch(() => false))) {
            console.log('[uganda] #varified is still unticked - final_submit will refuse to navigate');
        }
    };

    for (const section of uploadSections) {
        await uploadOneDocument(section);
    }

    await ensureUploads();
    await markVerified();


    // =======================================================================
    // CHECKPOINT: document-upload
    // =======================================================================
    await capturescreenshot(page, '06-document-uploaded');
    await checkStage('document-upload');


    // ── Save & Continue ──

    // The button only navigates on an AJAX SUCCESS from /api/ (transfer_to_main), otherwise it
    // alerts and stays put, so the stage is proven by URL/heading and the page is reopened and
    // pressed again if the click did not take.
    const documentUrl = `${PORTAL}/document-upload/${Buffer.from(orderId).toString('base64')}/`;
    const reachedPayment = await continueToPayment(page, documentUrl);
    if (!reachedPayment) {
        const portalErrors = (
            await page
                .locator('[id$="_error_"], [id^="show_"]')
                .allTextContents()
                .catch(() => [] as string[])
        )
            .map((t) => t.trim())
            .filter(Boolean);
        console.log(`[uganda] portal errors: ${portalErrors.slice(0, 6).join(' | ') || 'none reported'}`);
    }
    expect(
        reachedPayment,
        `Save & Continue never reached the payment page (url=${page.url()})`
    ).toBe(true);


    // ── Final assertions ──

    await expect(
        page.getByRole('heading', { name: 'Pay Application Processing Fee' })
    ).toBeVisible({ timeout: 30000 });

    await capturescreenshot(page, '09-payment-page');

    // =======================================================================
    // CHECKPOINT: payment
    // =======================================================================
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

test.describe('Uganda Evisa status verification', () => {
    test.describe.configure({ retries: 0 });

    // @section: Status Check
    test('checks each order id + passport number and asserts the status shown on the page', async ({ page }) => {
        test.setTimeout(600_000);

        const dataPath = path.resolve(process.cwd(), 'tests', 'status-verifications.json');
        const raw = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
        const portalBlock: StatusPortalBlock | undefined = raw?.portals?.['uganda-evisa'];
        expect(portalBlock, 'No "uganda-evisa" block in tests/status-verifications.json').toBeTruthy();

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
test.describe('Uganda Evisa contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'uganda-evisa');
        expect(result.status, result.reason || 'Uganda Evisa Contact Us submission failed').toBe('PASS');
    });
});
