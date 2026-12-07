import { test, expect, capturescreenshot, verifyDirectUrls, extractOrderId, getUploadFile } from '../../utils/baseTest';
import {
    getArrivalDate,
    getDateOfBirth,
    getPassportExpiryDate
} from '../../utils/date';
import fs from 'fs';
import path from 'path';

const PORTAL = 'https://evisa-madagascar.it.com';
const LOOKUP_URLS = [
    `${PORTAL}/application-status/`,
    `${PORTAL}/complete-partially/`,
];
// The status page's FAQ accordion carries a question containing "status", and the verifier's
// default submit union (button:has-text("Status") …) resolves in DOM order, so the real control is
// named explicitly: each `name` exists on its own page only (Cameroon's lesson).
const LOOKUP_SUBMIT = '[name="check_status"], [name="complete_partially_filled"]';
const PASSPORT = '111';
const EMAIL = 'dm443790@gmail.com';
const INDIA = '30'; // value of "India" in both #nationality_gen and #nationality_0

test('evisa-madagascar.it.com — Madagascar Visa Application', async ({ page, waitForCaptcha }) => {
    // Four lookups (two stages x two forms) plus the register/settle waits do not fit the
    // global 120 s budget.
    test.setTimeout(300_000);

    const captchaPromise = waitForCaptcha(page);

    // =====================================
    // REGISTRATION
    // =====================================

    const response = await page.goto(`${PORTAL}/apply-evisa/`);
    expect(response?.status()).toBe(200);
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    await page.locator('#name').fill('Rupesh');
    await page.locator('#email_id').fill(EMAIL);

    // intl-tel-input is initialised with initialCountry "auto" and already shows "India +91" for
    // this connection (probed live), so the number is typed straight into the control instead of
    // driving the picker. Pin the country defensively so the number stays valid even if the
    // auto-detected country changes.
    await page.evaluate(() => {
      const iti = (window as any).iti;
      if (iti && typeof iti.setCountry === 'function') iti.setCountry('in');
    }).catch(() => {});
    await page.locator('#phn_num').fill('9876543210');

    // The registration-level nationality list is the full 238-entry country list; `30` is India.
    await page.locator('#nationality_gen').selectOption(INDIA);

    const arrival = getArrivalDate();
    await page.locator('#yr_arrival').selectOption(arrival.year);
    await page.locator('#mon_arrival').selectOption(arrival.month);
    await page.locator('#day_arrival').selectOption(arrival.day);

    const captcha = await captchaPromise;
    await page.locator('#chk').fill(captcha);

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '01-registration-filled');

    await page.getByRole('button', { name: 'Register' }).click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    // A rejected registration leaves this page as it is, so log what it objects to.
    try {
        await page.locator('#pass_no_0').waitFor({ state: 'visible', timeout: 30_000 });
    } catch {
        const messages = await page.locator('.err_spn, .text-danger, .invalid-feedback').allInnerTexts().catch(() => []);
        console.log('Registration did not open the applicant block. Messages:',
            messages.map((m) => m.trim()).filter(Boolean).join(' | ') || '(none shown)');
        await capturescreenshot(page, 'registration-failed');
        throw new Error('Register did not reveal the applicant form');
    }

    // =====================================
    // APPLICANT
    // =====================================

    // This engine rebuilds the applicant block from /api/ whenever a select changes
    // (`nationality_change`, `change_visa_type`); the release lands after the click and drops
    // what was typed before it, so trigger selects go first and the plain fields last.
    // The `/api/` release rewrites the applicant block wholesale, so a field that exists in the
    // static markup can be gone afterwards: this variant renders no date-of-birth, gender, city,
    // occupation or emergency block at all. Every fill is therefore guarded by presence, and the
    // empty-field assertion below is what proves the required ones really got a value.
    const fillIfVisible = async (
        selector: string,
        value: string,
        kind: 'text' | 'select' = 'text'
    ): Promise<boolean> => {
        const field = page.locator(selector);
        if (!(await field.isVisible().catch(() => false))) {
            return false;
        }
        if (kind === 'select') {
            await field.selectOption(value);
        } else {
            await field.fill(value);
        }
        return true;
    };

    const fillPlainFields = async () => {
        await fillIfVisible('#givenname_0', 'testing');
        await fillIfVisible('#surname_0', 'testing');
        await fillIfVisible('#pass_no_0', PASSPORT);

        const dob = getDateOfBirth();
        for (const [selector, value] of [
            ['#yr_dob_0', dob.year],
            ['#mon_dob_0', dob.month],
            ['#day_dob_0', dob.day],
            ['#gender_0', 'Male'],
        ] as Array<[string, string]>) {
            await fillIfVisible(selector, value, 'select');
        }

        const expiry = getPassportExpiryDate();
        await fillIfVisible('#yr_pass_exp_0', expiry.year, 'select');
        await fillIfVisible('#mon_pass_exp_0', expiry.month, 'select');
        await fillIfVisible('#day_pass_exp_0', expiry.day, 'select');
    };

    const alreadyHandled = ['nationality_gen', 'nationality_0', 'visa_type_0'];

    // Every select still showing its placeholder is empty whatever value the placeholder carries;
    // each is filled from the portal's own list and given time for its release to settle.
    const fillRequiredSelects = async (): Promise<string[]> => {
        const selects = page.locator('select:visible');
        const unfillable: string[] = [];
        const count = await selects.count();
        for (let i = 0; i < count; i++) {
            const select = selects.nth(i);
            const id = (await select.getAttribute('id')) || `select#${i}`;
            if (alreadyHandled.includes(id)) {
                continue;
            }
            const chosen = await select.evaluate((element) => {
                const option = (element as HTMLSelectElement).selectedOptions[0];
                const text = (option?.textContent || '').trim();
                return { empty: !option || !option.value || /^(select|choose|--)/i.test(text) };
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
        return unfillable;
    };

    // The per-order release publishes these as required text fields (they are in the page's own
    // validator list); each is filled only if it is rendered.
    const fillRequiredTexts = async () => {
        const required = [
            'passport_issue_place',
            'city_of_birth',
            'father_name',
            'mother_name',
            'accomodation',
            'accomodation_address',
            'accommodation_city',
            'accommodation_state',
            'emergency_givenname',
            'emergency_phone',
        ];
        for (const base of required) {
            const field = page.locator(`#${base}_0`);
            if (!(await field.isVisible().catch(() => false))) {
                continue;
            }
            if ((await field.inputValue().catch(() => '')) !== '') {
                continue;
            }
            await field.fill(/phone|mobile/i.test(base) ? '9876543210' : 'testing');
            console.log(`Filled required field #${base}_0`);
        }
    };

    // File slots are excluded on purpose: they carry no value until a file is attached, and the
    // passport slot is gated by its own two-marker check further down. Counting it here would fail
    // the form before the upload ever ran.
    const emptyApplicantFields = async (): Promise<string[]> =>
        page
            .locator(
                'input[id$="_0"]:visible:not([type="file"]), select[id$="_0"]:visible, textarea[id$="_0"]:visible'
            )
            .evaluateAll((elements) =>
                elements
                    .filter((element) => !(element as HTMLInputElement).value)
                    .map((element) => element.id)
            );

    // Trigger selects first, then the plain fields, then verify — repeating if a late release
    // wiped something, so the submit is never sent with a missing value.
    for (let attempt = 1; attempt <= 3; attempt++) {
        if (attempt === 1) {
            await page.locator('#nationality_0').selectOption(INDIA);
            await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
        }

        const visaType = page.locator('#visa_type_0');
        await expect(visaType.locator('option').nth(1), 'Visa Type list was never populated')
            .toBeAttached({ timeout: 30_000 });
        if (!(await visaType.inputValue().catch(() => ''))) {
            const labels = (await visaType.locator('option').allTextContents())
                .map((text) => text.trim())
                .filter((text) => text && !/select|urgent/i.test(text));
            expect(labels.length, 'Visa Type list has no selectable option').toBeGreaterThan(0);
            await visaType.selectOption({ label: labels[0] });
            console.log(`Visa type: ${labels[0]}`);
            await page.waitForTimeout(1_500);
        }

        const unfillable = await fillRequiredSelects();
        expect(unfillable, `Required selects with no selectable option: ${unfillable.join(', ')}`).toEqual([]);

        await fillRequiredTexts();
        await fillPlainFields();
        await page.waitForTimeout(700);

        const missing = await emptyApplicantFields();
        if (!missing.length) {
            break;
        }
        console.log(`Attempt ${attempt}: applicant fields empty after filling: ${missing.join(', ')}`);
    }

    expect(await emptyApplicantFields(), 'Applicant fields are still empty before submit').toEqual([]);

    await page.waitForTimeout(500);
    await capturescreenshot(page, '02-application-detail-filled');

    // =====================================
    // PASSPORT BIO PAGE
    // =====================================

    // The portal's own pre-submit gate for this slot, read from the page JS (`save_applicants`):
    //
    //   if (String($('#passport_doc_input_' + a).val() || '').trim() == '')  -> "Please select passport"
    //   else if (String($('#passport_' + a).val() || '').trim() != '') { documents = {
    //       field_name: 'passport', input_img: $('#passport_doc_input_' + a).val() }; ... }
    //
    // so **both** halves must hold when the button is clicked: the hidden base64 payload and the
    // file input's own filename. The slot is
    // `<input type="file" id="passport_0" name="passport_0" data-name="passport" data-src="0"
    //  class="form-control docs document_0 check_step_green"
    //  accept="image/png,image/jpeg,application/pdf">` plus `<input type="hidden"
    //  id="passport_doc_input_0">`, built by the page's own release renderer.
    //
    // Nothing is POSTed for a fresh application: `change` -> `valiate_doc` -> `ValidateSize` ->
    // `readURL` base64s the file into the hidden field, and `upload_doc` (act=doc_upload1) only
    // runs for inputs carrying class `edit`. So the base64 payload *is* the upload, and a `png`,
    // `jpeg`, `jpg` or `pdf` is what `ValidateSize` accepts (`tests/assets/10kb.jpg`, 15 KB, is
    // under its 10 MB ceiling).
    const readDocState = async () =>
        page.evaluate(() => {
            const slot = document.querySelector('#passport_0') as HTMLInputElement | null;
            const payload = document.querySelector('#passport_doc_input_0') as HTMLInputElement | null;
            return {
                slots: document.querySelectorAll('input[type="file"][data-name]').length,
                files: slot?.files?.length ?? 0,
                fileName: (slot?.value || '').split(/[\\/]/).pop() || '',
                payload: (payload?.value || '').length,
                message: (document.querySelector('#show_passport_0')?.textContent || '').trim(),
            };
        });

    const attachDocuments = async (): Promise<boolean> => {
        const file = getUploadFile();
        // The slot is attached without a visibility requirement: a hidden file input is normal on
        // this family and setInputFiles fires the page's own change handler either way.
        await page.locator('input[type="file"][data-name]').first()
            .waitFor({ state: 'attached', timeout: 30_000 })
            .catch(() => {});

        for (let attempt = 1; attempt <= 3; attempt++) {
            // Data-driven, not id-assumed: the release renders one slot per required document
            // (only the passport page for this visa type).
            const slots = page.locator('input[type="file"][data-name]');
            const count = await slots.count();
            for (let i = 0; i < count; i++) {
                await slots.nth(i).setInputFiles(file);
            }
            await page.waitForFunction(
                () => {
                    const slot = document.querySelector('#passport_0') as HTMLInputElement | null;
                    const payload = document.querySelector('#passport_doc_input_0') as HTMLInputElement | null;
                    return (payload?.value || '').length > 100 && (slot?.files?.length ?? 0) > 0;
                },
                undefined,
                { timeout: 10_000 }
            ).catch(() => {});

            const state = await readDocState();
            console.log(
                `Documents attempt ${attempt}: ${state.slots} slot(s), passport file "${state.fileName || '(none)'}", ` +
                `base64 ${state.payload} chars, portal message: ${state.message || '(none)'}`
            );
            if (state.files > 0 && state.payload > 100) {
                return true;
            }
            await page.waitForTimeout(1000);
        }
        return false;
    };

    const docsAttached = await attachDocuments();
    await capturescreenshot(page, 'applicant-uploaded');
    const docState = await readDocState();
    expect(
        docsAttached,
        `Passport Bio Page was not accepted by the portal (file="${docState.fileName}", ` +
        `${docState.files} file(s), base64 ${docState.payload} chars, portal says ` +
        `"${docState.message || 'nothing'}") — submitting now would be rejected with "Please select passport"`
    ).toBe(true);

    // =====================================
    // PREVIEW
    // =====================================

    // "Submit & Preview" is this button's own `#submit_btn_text`; the portal mints the order ID
    // from it (`save_form_value(1)` -> `save_applicants`). It only becomes visible once the
    // registration captcha was accepted (`#cp_v === '1'`).
    const submitPreview = page.locator('#register_data');
    await submitPreview.waitFor({ state: 'visible', timeout: 30_000 });

    // The gate is evaluated at click time, and the block is rebuilt from /api/ on every select
    // change, so the slot is re-checked here and re-attached if a release dropped it.
    const beforeSubmit = await readDocState();
    if (beforeSubmit.files === 0 || beforeSubmit.payload <= 100) {
        console.log('Passport slot was empty again before submit — re-attaching');
        expect(
            await attachDocuments(),
            `Passport Bio Page was lost before submit (file="${beforeSubmit.fileName}", base64 ${beforeSubmit.payload} chars)`
        ).toBe(true);
    }

    await submitPreview.click();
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

    const orderId =
        (await extractOrderId(page, '#order_id_spn, #order_id, [data-order-id]')) || '';

    if (!orderId) {
        const messages = await page.locator('.err_spn, .text-danger, .invalid-feedback').allInnerTexts().catch(() => []);
        console.log('Validation messages:', messages.map((m) => m.trim()).filter(Boolean).join(' | ') || '(none shown)');
        console.log('Empty applicant fields:', (await emptyApplicantFields()).join(', ') || '(none)');
        await capturescreenshot(page, 'preview-failed');
    }
    expect(orderId, 'Portal did not show an Order ID on the preview page — stopping before any lookup').not.toBe('');
    console.log('Captured order ID:', orderId);

    await capturescreenshot(page, '03-preview-page');

    const checkStage = async (stage: 'preview' | 'document-upload' | 'payment') => {
        const { results } = await verifyDirectUrls(page, {
            orderId,
            passportNumber: PASSPORT,
            stageName: stage,
            urls: LOOKUP_URLS,
            waitForCaptcha,
            networkIdleTimeoutMs: 5000,
            customSelectors: { submitBtn: LOOKUP_SUBMIT },
        });
        for (const r of results) {
            expect(
                r.success,
                `${stage} | ${r.slug}: ${r.error ?? 'lookup failed'} (landed on ${r.resolvedUrl})`
            ).toBe(true);
        }
    };

    // ── CHECKPOINT: preview ─────────────────────────────────────
    await checkStage('preview');

    // =====================================
    // PAYMENT
    // =====================================

    // On this portal "Confirm & Submit" is the same button with `data-act="payment"`; it posts
    // `update_applicant_flag` and redirects straight to /visa-payment/<b64>/ — the commented-out
    // `/document-upload/` redirect in the page's own JS is why there is no document checkpoint.
    await expect(submitPreview, 'The submit button was not switched to the payment step')
        .toHaveAttribute('data-act', 'payment', { timeout: 30_000 });
    await submitPreview.click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    try {
        await page.waitForURL(/visa-payment/, { timeout: 60_000 });
    } catch {
        const headings = await page.locator('h1, h2, h3').allInnerTexts().catch(() => []);
        console.log('Did not reach the payment page. URL:', page.url());
        console.log('Headings on the page:', headings.map((h) => h.trim()).filter(Boolean).slice(0, 6).join(' | '));
        await capturescreenshot(page, 'payment-stuck');
    }
    expect(page.url(), 'Confirm & Submit did not open the payment page').toContain('/visa-payment/');

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '09-payment-page');

    // ── CHECKPOINT: payment ─────────────────────────────────────
    await checkStage('payment');
});

// =====================================
// SECTION: Status Check
// =====================================
// Read-only application status verification (lookup only). Order ids, passport
// numbers and expected page text come from tests/status-verifications.json
// under portals["evisa-madagascar"] — nothing is hard-coded in this block.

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

test.describe('Evisa Madagascar status verification', () => {
    test.describe.configure({ retries: 0 });

    // @section: Status Check
    test('checks each order id + passport number and asserts the status shown on the page', async ({ page }) => {
        test.setTimeout(600_000);

        const dataPath = path.resolve(process.cwd(), 'tests', 'status-verifications.json');
        const raw = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
        const portalBlock: StatusPortalBlock | undefined = raw?.portals?.['evisa-madagascar'];
        expect(portalBlock, 'No "evisa-madagascar" block in tests/status-verifications.json').toBeTruthy();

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
test.describe('Evisa Madagascar contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'evisa-madagascar');
        expect(result.status, result.reason || 'Evisa Madagascar Contact Us submission failed').toBe('PASS');
    });
});
