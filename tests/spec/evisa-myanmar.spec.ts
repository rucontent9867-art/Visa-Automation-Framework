import { test, expect, capturescreenshot, verifyDirectUrls, extractOrderId } from '../../utils/baseTest';
import { getArrivalDate, getPassportExpiryDate } from '../../utils/date';

const PORTAL = 'https://evisa-myanmar.com';
/**
 * Both lookup pages are real forms (the other candidate paths answer a soft 404 with HTTP 200):
 *  - /visa-application-status/               #application_id + #passport_no + #inp_c -> #btn-login -> visastatus()
 *  - /complete-partially-filled-application/ #application_id + #inp_c              -> #btn-login -> complete
 * The page compares btoa(btoa(btoa(code))) against its global `capt`, which the verifier decodes.
 */
const LOOKUP_URLS = [
    `${PORTAL}/visa-application-status/`,
    `${PORTAL}/complete-partially-filled-application/`,
];
const PASSPORT = '111';
const SURNAME = 'testing';
const EMAIL = 'dm443790@gmail.com';
const PHONE = '9876543210';
const INDIA = '30';

test('evisa-myanmar.com — Myanmar Visa Application', async ({ page, waitForCaptcha, getUploadFile }) => {
    test.setTimeout(300_000);

    // =====================================
    // SET UP CAPTCHA LISTENER BEFORE NAV
    // =====================================

    const captchaPromise = waitForCaptcha(page);


    // =====================================
    // NAVIGATE
    // =====================================

    const response = await page.goto(`${PORTAL}/apply-visa/`);
    expect(response?.status()).toBe(200);
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }


    // =====================================
    // GENERAL DETAILS
    // =====================================

    await page.locator('#name').fill('Rupesh');
    await page.locator('#email_id').fill(EMAIL);
    // The phone field is an intl-tel input with initialCountry "auto" (IP based). Pin it to India
    // first: the page submits iti.getNumber(), which returns '' for a number invalid in the
    // detected country, and an empty phone silently blocks Register.
    await page.evaluate(() => {
        const iti = (window as any).iti;
        if (iti && typeof iti.setCountry === 'function') iti.setCountry('in');
    }).catch(() => {});
    await page.locator('#phn_num').fill(PHONE);

    const arrival = getArrivalDate();
    await page.locator('#yr_arrival').selectOption(arrival.year);
    await page.locator('#mon_arrival').selectOption(arrival.month);
    await page.locator('#day_arrival').selectOption(arrival.day);

    // Nationality select only holds values (India = 30), no free text.
    await page.locator('#nationality_gen').selectOption(INDIA);


    // =====================================
    // CAPTCHA
    // =====================================

    const captcha = await captchaPromise;
    await page.locator('#chk').fill(captcha);


    // =====================================
    // REGISTER  (creates the application)
    // =====================================

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '01-registration-filled');
    await page.locator('[data-cnt="reg"]:visible').first().click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    // The applicant block is only rendered once the order exists.
    await page.locator('#givenname_0').waitFor({ state: 'visible', timeout: 90_000 });


    // =====================================
    // PASSPORT / APPLICANT
    // =====================================

    // Nationality + visa type rebuild the applicant block over AJAX, so they are set first:
    // anything typed before that rebuild is discarded (Madagascar/Iraq run logs).
    await page.waitForFunction(() => {
        const select = document.querySelector('#nationality_0') as HTMLSelectElement | null;
        return !!select && select.options.length > 1;
    }, undefined, { timeout: 30_000 });
    await page.locator('#nationality_0').selectOption(INDIA);

    const visaType = page.locator('#visa_type_0');
    await page.waitForFunction(() => {
        const select = document.querySelector('#visa_type_0') as HTMLSelectElement | null;
        return !!select && select.options.length > 1;
    }, undefined, { timeout: 60_000 });
    const visaOptions = await visaType.evaluate((el) =>
        Array.from((el as HTMLSelectElement).options).map((o) => ({
            value: o.value,
            text: (o.textContent ?? '').trim(),
        }))
    );
    const chosenVisa =
        visaOptions.find((o) => o.value && /tourist|holiday/i.test(o.text)) ??
        visaOptions.find((o) => o.value);
    if (!chosenVisa) throw new Error('Myanmar visa type select had no selectable option');
    await visaType.selectOption(chosenVisa.value);
    console.log(`[myanmar] visa type: ${chosenVisa.text} (${chosenVisa.value})`);

    // The visa type releases its own field set (port of arrival, accommodation, ...).
    await page.waitForTimeout(3000);

    const expiry = getPassportExpiryDate();
    const fillIfPresent = async (selector: string, value: string) => {
        const locator = page.locator(selector).first();
        if (!(await locator.count())) return false;
        if (await locator.evaluate((el) => el instanceof HTMLSelectElement).catch(() => false)) {
            await locator.selectOption(value).catch(() => {});
            return true;
        }
        if (!(await locator.inputValue().catch(() => ''))) {
            await locator.fill(value).catch(() => {});
        }
        return true;
    };

    await fillIfPresent('#yr_pass_exp_0', expiry.year);
    await fillIfPresent('#mon_pass_exp_0', expiry.month);
    await fillIfPresent('#day_pass_exp_0', expiry.day);
    await fillIfPresent('#givenname_0', SURNAME);
    await fillIfPresent('#surname_0', SURNAME);
    await fillIfPresent('#pass_no_0', PASSPORT);

    const knownFields: Array<[string, string]> = [
        ['#occupation_0', 'COLLEGE-UNIVERSITY TEACHER'],
        ['#address_0', 'testing'],
        ['#postal_code_0', 'testing'],
        ['#port_of_arrival_0', '457'],
        ['#accomodation_address_0', 'testing'],
        ['#accommodation_phone_0', PHONE],
        ['#accommodation_email_0', EMAIL],
        ['#emergency_givenname_0', 'testing'],
        ['#emergency_phone_0', PHONE],
    ];
    for (const [selector, value] of knownFields) {
        const locator = page.locator(selector);
        if (!(await locator.count())) continue;
        await locator.first().waitFor({ state: 'attached', timeout: 10_000 }).catch(() => {});
        if (await locator.first().evaluate((el) => el instanceof HTMLSelectElement)) {
            // Options are portal specific; any real option satisfies the validator.
            const first = locator.first().locator('option:not([value=""]):not([disabled])').first();
            const optionValue = await first.getAttribute('value').catch(() => null);
            if (optionValue) await locator.first().selectOption(optionValue).catch(() => {});
        } else if (!(await locator.first().inputValue().catch(() => ''))) {
            await locator.first().fill(value).catch(() => {});
        }
    }

    const dynamicTextFields = page.locator(
        '#applicant_d_0 input[type="text"]:visible, #collapse_0 input[type="text"]:visible'
    );
    for (let i = 0; i < await dynamicTextFields.count(); i++) {
        const field = dynamicTextFields.nth(i);
        const id = await field.getAttribute('id').catch(() => null);
        if (!id || ['givenname_0', 'surname_0', 'pass_no_0', 'name', 'email_id', 'phn_num'].includes(id)) continue;
        if (await field.inputValue()) continue;
        const value = /phone|tel|mobile/i.test(id)
            ? PHONE
            : /email/i.test(id)
                ? EMAIL
                : /zip|postal|pin/i.test(id)
                    ? '400001'
                    : 'testing';
        await field.fill(value).catch(() => {});
    }

    const dynamicSelects = page.locator('#applicant_d_0 select:visible, #collapse_0 select:visible');
    for (let i = 0; i < await dynamicSelects.count(); i++) {
        const select = dynamicSelects.nth(i);
        const id = await select.getAttribute('id').catch(() => null);
        if (!id || /^(day_|mon_|yr_|nationality_0$|visa_type_0$)/.test(id)) continue;
        if (await select.inputValue().catch(() => '')) continue;
        const options = select.locator('option:not([value=""]):not([disabled])');
        if (await options.count() > 0) {
            const value = await options.first().getAttribute('value').catch(() => null);
            if (value) await select.selectOption(value).catch(() => {});
        }
    }

    // A late release can still wipe the identity fields; refill until they hold.
    const requiredFields: Array<[string, string]> = [
        ['#givenname_0', SURNAME],
        ['#surname_0', SURNAME],
        ['#pass_no_0', PASSPORT],
    ];
    for (let pass = 1; pass <= 3; pass++) {
        for (const [selector, value] of requiredFields) {
            const field = page.locator(selector).first();
            if (!(await field.count())) continue;
            if (!(await field.inputValue().catch(() => ''))) {
                await field.fill(value).catch(() => {});
            }
        }
        await page.waitForTimeout(500);
    }

    for (const [selector] of requiredFields) {
        expect(
            await page.locator(selector).first().inputValue().catch(() => ''),
            `${selector} is empty before Submit & Preview`
        ).not.toBe('');
    }
    expect(
        await page.locator('#nationality_0').inputValue().catch(() => ''),
        'Nationality was reset before Submit & Preview'
    ).not.toBe('');
    expect(
        await page.locator('#visa_type_0').inputValue().catch(() => ''),
        'Visa type was reset before Submit & Preview'
    ).not.toBe('');


    // =====================================
    // PREVIEW  (checkpoint 1)
    // =====================================

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '02-application-detail-filled');
    await page.locator('#register_data').click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    await page.locator('#order_id_p').waitFor({ state: 'visible', timeout: 90_000 });
    await page.waitForFunction(() => {
        const span = document.querySelector('#order_id_spn');
        return !!span && (span.textContent ?? '').trim().length > 0;
    }, undefined, { timeout: 60_000 });

    const orderId = (
        (await extractOrderId(page, '#order_id_spn, #order_id, [data-order-id]')) ||
        (await page.locator('#order_id_spn').innerText().catch(() => ''))
    ).trim();
    expect(orderId, 'Portal did not show an Order ID on the preview page').not.toBe('');
    console.log(`[myanmar] order id: ${orderId}`);

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '03-preview-page');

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

    await checkStage('preview');


    // =====================================
    // DOCUMENT UPLOAD PAGE
    // =====================================

    // On preview the same button becomes Confirm & Submit (data-act="payment") and redirects to
    // /document-upload/<btoa(order)>/ — a separate page, so wait for the URL, not a networkidle.
    const confirmBtn = page.locator('#register_data');
    await expect(confirmBtn, 'Preview did not switch the submit button into payment mode').toHaveAttribute('data-act', 'payment');
    await confirmBtn.click();
    await page.waitForURL(/document-upload/i, { timeout: 90_000 }).catch(() => {});
    expect(page.url(), 'Confirm & Submit did not open the document upload page').toMatch(/document-upload/i);

    await page.waitForTimeout(2000);
    console.log(`[myanmar] document page: ${page.url()}`);

    const uploadFile = getUploadFile();
    // The slots are built from the order's document list over AJAX, so wait for the markup:
    // counting right after load finds zero inputs and silently skips every upload.
    const docInputs = page.locator('input.document_change');
    await docInputs.first().waitFor({ state: 'attached', timeout: 90_000 });
    const docCount = await docInputs.count();
    console.log(`[myanmar] document page shows ${docCount} upload slot(s)`);

    let accepted = 0;
    for (let i = 0; i < docCount; i++) {
        const input = docInputs.nth(i);
        const mediaName = (await input.getAttribute('name').catch(() => null)) ?? `slot${i}`;
        const src = (await input.getAttribute('data-src').catch(() => null)) ?? '';
        // Picking a file posts it immediately; the page exposes the result as #<name>_uplod_<id>.
        await input.setInputFiles(uploadFile);
        const flag = page.locator(`#${mediaName}_uplod_${src}`);
        let value = '';
        for (let attempt = 0; attempt < 30; attempt++) {
            value = await flag.inputValue().catch(() => '');
            if (value === '1') break;
            await page.waitForTimeout(1000);
        }
        if (value === '1') accepted += 1;
        console.log(`[myanmar] ${mediaName}/${src}: upload flag ${value || '(empty)'}`);
    }
    console.log(`[myanmar] ${accepted}/${docCount} upload slot(s) accepted by the portal`);
    expect(
        accepted,
        `only ${accepted}/${docCount} Myanmar documents were accepted; Save & Continue refuses an empty slot`
    ).toBe(docCount);

    await capturescreenshot(page, '06-document-uploaded');
    await checkStage('document-upload');


    // =====================================
    // PAYMENT  (checkpoint 3)
    // =====================================

    // Save & Continue also refuses to advance while the declaration box is unchecked.
    const declaration = page.locator('#varified');
    if (await declaration.count()) {
        if (!(await declaration.isChecked().catch(() => false))) await declaration.check();
        await expect(declaration, 'Document page declaration checkbox is not set').toBeChecked();
    }

    await page.waitForTimeout(1000);
    await page.locator('#save_continue_btn').click({ timeout: 30_000 });
    await page.waitForURL(/visa-payment/i, { timeout: 90_000 }).catch(() => {});
    if (!/visa-payment/i.test(page.url())) {
        const messages = await page
            .locator('.err_spn:visible, .error_message:visible, .alert:visible, .swal2-content:visible')
            .allInnerTexts()
            .catch(() => []);
        const pageText = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
        throw new Error(
            `Document page did not advance to payment. url=${page.url()} ` +
            `messages=${messages.join(' | ') || '(none)'} text=${pageText.slice(0, 500)}`
        );
    }

    console.log(`[myanmar] payment page: ${page.url()}`);
    await expect(
        page.getByText('Pay Application Processing Fee').first(),
        'Payment page did not show the processing-fee section'
    ).toBeVisible({ timeout: 30_000 });

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '09-payment-page');
    await checkStage('payment');

});

// =====================================
// SECTION: Contact Us
// =====================================
test.describe('Evisa Myanmar contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'evisa-myanmar');
        expect(result.status, result.reason || 'Evisa Myanmar Contact Us submission failed').toBe('PASS');
    });
});
