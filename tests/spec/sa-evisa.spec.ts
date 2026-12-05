import { test, expect, capturescreenshot, verifyDirectUrls } from '../../utils/baseTest';
import fs from 'fs';
import path from 'path';
import {
    getArrivalDate,
    getDepartureDate,
    getDateOfBirth,
    getPassportIssueDate,
    getPassportExpiryDate,
} from '../../utils/date';

// ── Portal facts, in one place ───────────────────────────────────────
// Verified without a browser (curl + the page's own JS), 2026-11-30:
//   /registration/         200  entry point; Register -> applicant block
//   /visa-status/          200  #application_id_status + #passport_no_status + #chk,
//                               button[name=check_status]#check_status -> visastatus()
//   /complete-partially/   200  #temporary_application_id + #chk,
//                               #complete_partially_btn -> get_data()
//   /application-status/, /track-application/, /complete-application/,
//   /complete-ongoing-application/, /check-status/, /apply-now/  -> 404
// Stage URLs the portal itself redirects to (read from the two lookup pages' JS):
//   preview          /registration/?a=edit&o=<b64>
//   document-upload  /document-upload/<b64>/
//   payment          /visa-payment/<b64>
// Nationality: the page's own option list has India = 30; 123 is Indonesia.
// The applicant block's selects (appli_country_0, occupation_0, port_of_arrival_0 …)
// are filled from /api/ after Register, so they are chosen by LABEL at runtime and
// never by a number copied from another portal.
const PORTAL = 'https://sa-evisa.com';
const LOOKUP_URLS = [
    `${PORTAL}/visa-status/`,
    `${PORTAL}/complete-partially/`,
];
const PASSPORT = '111'; // the exact value typed into #pass_no_0 below

test('sa-evisa.com — South Africa Visa Application', async ({ page, waitForCaptcha, getUploadFile }) => {
    test.setTimeout(300_000);

    // =====================================
    // 1. CAPTCHA LISTENER
    // =====================================

    const captchaPromise = waitForCaptcha(page);


    // =====================================
    // 2. NAVIGATION
    // =====================================

    const response = await page.goto(`${PORTAL}/registration/`);
    expect(response?.status()).toBe(200);
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }


    // =====================================
    // 3. GENERAL DETAILS
    // =====================================

    await page.locator('#name').fill('Rupesh');

    await page.locator('#email_id').fill('dm443790@gmail.com');

    await page.getByRole('combobox', { name: 'Selected country' }).click();
    await page.getByRole('combobox', { name: 'Search' }).fill('india');
    await page.getByRole('option', { name: 'India +' }).click();

    await page.getByRole('textbox', { name: 'Phone *' }).fill('98765 43214');


    // =====================================
    // 4. DATES
    // =====================================

    const departure = getDepartureDate();
    await page.locator('#yr_departure').selectOption(departure.year);
    await page.locator('#mon_departure').selectOption(departure.month);
    await page.locator('#day_departure').selectOption(departure.day);

    const arrival = getArrivalDate();
    await page.getByLabel('Arrival Year').selectOption(arrival.year);
    await page.getByLabel('Arrival Month').selectOption(arrival.month);
    await page.getByLabel('Date of Arrival *').selectOption(arrival.day);

    // India is 30 in this page's own option list (123 is Indonesia).
    await page.locator('#nationality_gen').selectOption('30');


    // =====================================
    // 5. CAPTCHA
    // =====================================

    const captchaText = await captchaPromise;
    console.log('Decoded CAPTCHA:', captchaText);
    await page.getByRole('textbox', { name: 'Captcha' }).fill(captchaText);


    // =====================================
    // 6. REGISTER
    // =====================================

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '01-registration-filled');
    await page.getByRole('button', { name: 'Register' }).click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    await page.getByRole('textbox', { name: 'Given/First Name as per' }).waitFor();


    // =========================================================================
    // HELPERS: the applicant block is rendered from /api/ after Register, so
    // every select is chosen by its visible label, never by a foreign number.
    // =========================================================================

    const fillIfPresent = async (selector: string, value: string) => {
        const el = page.locator(selector).first();
        if (!(await el.count().catch(() => 0))) return false;
        if (!(await el.isVisible().catch(() => false))) return false;
        await el.fill(value).catch(() => {});
        return true;
    };

    const pickOption = async (selector: string, prefer?: RegExp) => {
        const el = page.locator(selector).first();
        if (!(await el.count().catch(() => 0))) return false;
        const options = await el
            .locator('option')
            .evaluateAll((opts) =>
                opts.map((o) => ({
                    value: (o as HTMLOptionElement).value,
                    label: (o as HTMLOptionElement).textContent?.trim() || '',
                }))
            )
            .catch(() => [] as { value: string; label: string }[]);
        const real = options.filter(
            (o) => o.value && !/^-+$/.test(o.label) && !/^select\s/i.test(o.label)
        );
        const chosen = (prefer && real.find((o) => prefer.test(o.label))) || real[0];
        if (!chosen) return false;
        await el.selectOption(chosen.value).catch(() => {});
        return true;
    };

    const clickIfVisible = async (selector: string) => {
        const el = page.locator(selector).first();
        if (!(await el.count().catch(() => 0))) return false;
        if (!(await el.isVisible().catch(() => false))) return false;
        await el.click().catch(() => {});
        return true;
    };

    // The portal answers a rejected applicant block with "Please fill Detail" inside
    // #show_<field>_<id>; read those, fill what they name, and submit again.
    const repairNamedFields = async (applicantId = '0') => {
        const spans = await page
            .locator('[id^="show_"]')
            .evaluateAll((els) =>
                els
                    .map((e) => ({
                        id: e.id,
                        text: (e.textContent || '').trim(),
                        visible: !!(e as HTMLElement).offsetParent,
                    }))
                    .filter((s) => s.visible && s.text)
            )
            .catch(() => [] as { id: string; text: string; visible: boolean }[]);
        if (!spans.length) return 0;
        const fieldIds = Array.from(
            new Set(
                spans
                    .map((s) => s.id.replace(/^show_/, ''))
                    .map((f) => (f.endsWith(`_${applicantId}`) ? f : `${f}_${applicantId}`))
            )
        );
        let repaired = 0;
        for (const fieldId of fieldIds) {
            const selector = `#${fieldId}`;
            const tagName = await page
                .locator(selector)
                .first()
                .evaluate((e) => e.tagName.toLowerCase())
                .catch(() => '');
            if (!tagName) continue;
            if (tagName === 'select') {
                if (await pickOption(selector)) repaired++;
            } else if (tagName === 'textarea' || tagName === 'input') {
                const type = await page
                    .locator(selector)
                    .first()
                    .evaluate((e) => (e as HTMLInputElement).type)
                    .catch(() => 'text');
                if (type === 'file' || type === 'checkbox' || type === 'radio') continue;
                const value = /email/i.test(fieldId)
                    ? 'dm443790@gmail.com'
                    : /phone|tel/i.test(fieldId)
                      ? '9876543214'
                      : /amount|funds/i.test(fieldId)
                        ? '5000'
                        : /pass_no/i.test(fieldId)
                          ? PASSPORT
                          : /dob|date/i.test(fieldId)
                            ? '01-01-2000'
                            : 'testing';
                if (await fillIfPresent(selector, value)) repaired++;
            }
        }
        console.log(`Repair pass filled ${repaired} named field(s): ${spans.map((s) => s.text).join(' | ')}`);
        return repaired;
    };


    // =====================================
    // 7. APPLICANT DETAILS
    // =====================================

    await page.getByRole('textbox', { name: 'Given/First Name as per' }).fill('testing');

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

    await pickOption('#gender_0', /^male$/i);
    await pickOption('#nationality_0', /^india$/i);
    await pickOption('#edu_qualification_0', /graduate|degree/i);
    await pickOption('#occupation_0');
    await pickOption('#appli_country_0', /^india$/i);
    await pickOption('#marital_status_0', /single|unmarried|never/i);
    await pickOption('#visa_type_0', /tourist|holiday|single|short/i);
    await pickOption('#travel_document_0', /ordinary|passport/i);
    await pickOption('#passport_type_0', /ordinary/i);
    await pickOption('#purpose_of_visit_0', /tourism|holiday|visit/i);
    await pickOption('#country_of_birth_0', /^india$/i);
    await pickOption('#available_funds_curr_0', /usd|us dollar/i);
    if (await fillIfPresent('#address_0', 'testing')) { /* filled */ }

    await clickIfVisible('.step_2_show_btn, input[value="Next"]');
    await clickIfVisible('input[value="Next"]');


    // =====================================
    // 8. EMPLOYMENT & FAMILY
    // =====================================

    await fillIfPresent('#employer_name_0', 'testing');
    await fillIfPresent('#emp_address_0', 'testing');
    await fillIfPresent('#emp_phone_0', '9876543214');
    await fillIfPresent('#emp_joining_date_0', '01-01-2020');
    await fillIfPresent('#reason_for_travel_0', 'testing');
    await fillIfPresent('#depart_place_for_visit_0', 'testing');
    await pickOption('#port_of_arrival_0');
    await pickOption('#airline_0');

    await pickOption('#father_birth_country_0', /^india$/i);
    await pickOption('#father_nationality_0', /^india$/i);
    await fillIfPresent('#father_name_0', 'testing');
    await pickOption('#father_prev_nationality_0', /^india$/i);

    await fillIfPresent('#mother_name_0', 'testing');
    await pickOption('#mother_birth_country_0', /^india$/i);
    await pickOption('#mother_nationality_0', /^india$/i);
    await pickOption('#mother_prev_nationality_0', /^india$/i);

    await clickIfVisible('.step_3_show_btn, input[value="Next"]');


    // =====================================
    // 9. REFERENCES & FUNDS
    // =====================================

    await fillIfPresent('#ref_name_cn_0', 'testing');
    await fillIfPresent('#your_contry_phone_0', '9876543214');
    await fillIfPresent('#your_contry_address_0', 'testing');
    await fillIfPresent('#ref_name_in_0', 'testing');
    await fillIfPresent('#ref_phone_in_0', '9876543214');
    await fillIfPresent('#ref_add_in_0', 'testing');
    await fillIfPresent('#available_funds_amount_0', '5000');
    await pickOption('#ref_relationsip_in_0', /friend|relative|self/i);


    // =========================================================================
    // STAGE-AWARE LOOKUP HELPER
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

    // Screenshot + lookups with the settle-and-retry the Egypt-family gate needs:
    // a freshly registered order can answer the lookup with "Verify Order Access"
    // for a minute before it is indexed.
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


    // =====================================
    // 10. SUBMIT & PREVIEW
    // =====================================

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '02-application-detail-filled');

    const submitPreview = async () => {
        if (await clickIfVisible('#register_data')) return;
        await page.getByRole('button', { name: /Submit & Preview|Confirm & Submit/ }).click();
    };

    // The order ID only exists after the portal accepts the applicant block: submit,
    // wait for #order_id_p (the label line) and read #order_id_spn.
    let previewReached = false;
    for (let attempt = 1; attempt <= 3 && !previewReached; attempt++) {
        await submitPreview();
        try {
            await page.waitForLoadState('networkidle', { timeout: 5000 });
        } catch {
            console.log('Network never went idle, continuing anyway');
        }
        previewReached = await page
            .locator('#order_id_p')
            .waitFor({ state: 'visible', timeout: 20_000 })
            .then(() => true)
            .catch(() => false);
        if (!previewReached) {
            const repaired = await repairNamedFields('0');
            if (!repaired) break;
        }
    }

    await capturescreenshot(page, '03-preview-page');
    expect(
        previewReached,
        'Submit & Preview was rejected: the portal never showed #order_id_p (no Order ID, so no lookup may run)'
    ).toBe(true);

    // Captured once, on the preview page, and reused for every later checkpoint.
    const orderFromSpan = (await page.locator('#order_id_spn').first().textContent().catch(() => ''))?.trim() || '';
    const orderFromInput = await page
        .locator('#or')
        .first()
        .inputValue()
        .catch(() => '');
    orderId = /[A-Z0-9]{6,}/.test(orderFromSpan) && !/^your/i.test(orderFromSpan)
        ? orderFromSpan
        : (orderFromInput || '').trim();
    expect(
        orderId,
        'Portal did not show an Order ID on the preview page — stopping before any lookup'
    ).not.toBe('');

    await page.waitForTimeout(3000); // let the portal index the new order
    await verifyWithRetry('preview');


    // =====================================
    // 11. UPLOAD FILES
    // =====================================

    // Keep the wizard on the document page (a reload can re-serve the confirm page).
    if (!(await page.locator('[id^="passport_form_"]').first().isVisible().catch(() => false))) {
        await page.getByRole('button', { name: /Confirm & Submit|Submit & Preview/ }).click().catch(() => {});
    }
    await expect(page.locator('[id^="passport_form_"]').first()).toBeVisible({ timeout: 30_000 });

    const uploadFile = getUploadFile();
    const uploadSections = [
        'passport',
        'flight_itinerary',
        'visit_confirming',
        'funds',
        'vaccine_certificate',
    ];

    // The portal's own acceptance signal is #<name>_uplod_<applicantId> = 1 — the value
    // final_submit() validates. A thumbnail is not proof: it is painted before /api/ answers.
    const uploadWithProof = async (name: string) => {
        const flag = page.locator(`input[id^="${name}_uplod_"]`).first();
        if ((await flag.count().catch(() => 0)) === 0) {
            console.log(`${name}: no upload slot on this page — skipped`);
            return false;
        }
        const flagged = async () =>
            (await flag.inputValue().catch(() => '0')).trim() === '1' ||
            (await flag.evaluate((el) => (el as HTMLInputElement).value).catch(() => '0')) === '1';

        for (let attempt = 1; attempt <= 2; attempt++) {
            if (await flagged()) return true;
            await page
                .locator(`[id^="${name}_form_"] input[type="file"]`)
                .first()
                .setInputFiles(uploadFile)
                .catch(() => {});
            try {
                await page.waitForLoadState('networkidle', { timeout: 20_000 });
            } catch {
                /* the page keeps long-polling */
            }
            await page.waitForTimeout(2500);
        }
        if (await flagged()) return true;
        console.log(`${name}: flag never flipped to 1 after two attempts`);
        return false;
    };

    let uploadsProven = 0;
    for (const section of uploadSections) {
        if (await uploadWithProof(section)) uploadsProven++;
    }
    console.log(`Uploads proven by the portal's own flags: ${uploadsProven}/${uploadSections.length}`);
    expect(uploadsProven, 'No document slot was accepted by the portal').toBeGreaterThan(0);

    await capturescreenshot(page, '06-document-uploaded');
    await verifyWithRetry('document-upload');


    // =====================================
    // 12. SAVE & CONTINUE
    // =====================================

    const documentUrl = `${PORTAL}/document-upload/${Buffer.from(orderId).toString('base64')}/`;

    const continueToPayment = async () => {
        const control = page.locator('#save_continue_btn, button:has-text("Save & Continue")').first();
        if (await control.count().catch(() => 0)) {
            await control.click({ timeout: 20_000 }).catch(async () => {
                await control.click({ force: true, timeout: 10_000 }).catch(() => {});
            });
        } else {
            const inputCtl = page.locator('input[value="Save & Continue"], input[name="temporary_save"]').first();
            await inputCtl.click({ force: true, timeout: 20_000 }).catch(() => {});
        }
        return page
            .getByRole('heading', { name: /Pay|Payment/i })
            .waitFor({ state: 'visible', timeout: 30_000 })
            .then(() => true)
            .catch(() => false);
    };

    let onPayment = await continueToPayment();
    for (let attempt = 1; attempt <= 2 && !onPayment; attempt++) {
        console.log(`Save & Continue did not reach payment — reopening ${documentUrl} (attempt ${attempt}/2)`);
        const reopenResponse = await page.goto(documentUrl);
        expect(reopenResponse?.status()).toBe(200);
        try {
            await page.waitForLoadState('networkidle', { timeout: 10_000 });
        } catch {
            /* noop */
        }
        const modalOk = page.locator('#temporary_popup .btn-primary, .modal.show .btn-primary').first();
        if (await modalOk.isVisible().catch(() => false)) await modalOk.click().catch(() => {});
        onPayment = await continueToPayment();
    }
    expect(onPayment, 'Save & Continue never reached the payment page').toBe(true);


    // =====================================
    // 13. PAYMENT
    // =====================================

    await capturescreenshot(page, '09-payment-page');
    await verifyWithRetry('payment');

    await expect(page.getByText('dm443790@gmail.com')).toBeVisible();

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
// under portals["sa-evisa"] — nothing is hard-coded in this block.

type StatusEntry = {
    orderId: string;
    passportNumber: string;
    // One text, or several acceptable variants (e.g. Progress / Processing).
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

test.describe('Sa Evisa status verification', () => {
    test.describe.configure({ retries: 0 });

    // @section: Status Check
    test('checks each order id + passport number and asserts the status shown on the page', async ({ page }) => {
        test.setTimeout(600_000);

        const dataPath = path.resolve(process.cwd(), 'tests', 'status-verifications.json');
        const raw = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
        const portalBlock: PortalBlock | undefined = raw?.portals?.['sa-evisa'];
        expect(portalBlock, 'No "sa-evisa" block in tests/status-verifications.json').toBeTruthy();

        const block = portalBlock as PortalBlock;
        const baseUrl = block.baseUrl;
        const lookupUrls = Array.isArray(block.lookupUrls) && block.lookupUrls.length > 0
            ? block.lookupUrls
            : ['/visa-status/'];
        const entries = Array.isArray(block.entries) ? block.entries : [];
        expect(entries.length, 'No status verification entries configured').toBeGreaterThan(0);

        // The portal keeps every status block in the DOM and only reveals the one matching
        // the lookup, so the assert must read the *visible* result container (hidden
        // templates also contain the words "under review", "Cancelled", …).
        const resultSelector =
            block.resultSelector ||
            '#bottom_div:visible, #bottom_div_up:visible, #bottom_div_down_up:visible, #bottom_div_close:visible, #bottom_div_reject:visible';
        const failures: string[] = [];

        // One row at a time: open the lookup page, fill, verify, capture, then the next row.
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
                            // Read and decode the page's own value — no OCR/extension needed.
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

                    // Read the status the lookup actually revealed, then compare it against
                    // the expected text or any accepted variant (Progress / Processing, …).
                    const visibleResult = captureTarget.locator(resultSelector).first();
                    await visibleResult.waitFor({ state: 'visible', timeout: 20_000 }).catch(() => {});
                    const resultText = ((await visibleResult.innerText().catch(() => '')) || '')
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

        // Every row ran; report all mismatches together instead of stopping at the first.
        expect(failures, failures.join('\n')).toEqual([]);
    });
});

// =====================================
// SECTION: Contact Us
// =====================================
test.describe('Sa Evisa contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'sa-evisa');
        expect(result.status, result.reason || 'Sa Evisa Contact Us submission failed').toBe('PASS');
    });
});
