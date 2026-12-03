import { test, expect, capturescreenshot, verifyDirectUrls, extractOrderId } from '../../utils/baseTest';
import {
    getArrivalDate,
    getDateOfBirth,
    getPassportExpiryDate
} from '../../utils/date';

const PORTAL = 'https://evisa-mongolia.com';
const LOOKUP_URLS = [
    `${PORTAL}/check-status/`,
    `${PORTAL}/complete-partially/`,
];
const PASSPORT = '111';

test('evisa-mongolia.com — Mongolia Visa Application', async ({ page, waitForCaptcha, getUploadFile }) => {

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

    await page.getByRole('combobox', { name: 'Selected country' })
        .click();
    await page.getByRole('combobox', { name: 'Search' })
        .fill('ind');
    await page.getByRole('option', { name: 'India +' })
        .click();

    await page.getByRole('textbox', { name: 'phone' })
        .fill('9876543210');

    const arrival = getArrivalDate();
    await page.getByLabel('Year')
        .selectOption(arrival.year);
    await page.getByLabel('Mon')
        .selectOption(arrival.month);
    await page.getByLabel('Day', { exact: true })
        .selectOption(arrival.day);

    await page.locator('#nationality_gen')
        .selectOption('61');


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

    const expiry = getPassportExpiryDate();
    await page.locator('#yr_pass_exp_0')
        .selectOption(expiry.year);
    await page.locator('#mon_pass_exp_0')
        .selectOption(expiry.month);
    await page.locator('#day_pass_exp_0')
        .selectOption(expiry.day);

    await page.locator('#pass_no_0')
        .fill(PASSPORT);

    await page.locator('#nationality_0').selectOption('30');

    const visaType = page.locator('#visa_type_0');
    await visaType.waitFor({ state: 'visible', timeout: 30000 });
    await page.waitForFunction(() => {
        const select = document.querySelector('#visa_type_0') as HTMLSelectElement | null;
        return !!select && select.options.length > 1;
    });
    await visaType.selectOption({ index: 1 });

    await page.waitForTimeout(3000);
    await page.locator('.app_form_0').waitFor({ state: 'attached', timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(2000);

    const gender = page.locator('#gender_0');
    if (await gender.count()) {
        await gender.selectOption({ index: 1 }).catch(() => {});
    }

    // Dynamic fields are rendered after nationality/visa type selection. Fill every
    // visible text field and choose the first real option in every visible select.
    const dynamicTextFields = page.locator(
        '#applicant_d_0 input[type="text"]:visible, #collapse_0 input[type="text"]:visible'
    );
    for (let i = 0; i < await dynamicTextFields.count(); i++) {
        const field = dynamicTextFields.nth(i);
        const id = await field.getAttribute('id').catch(() => null);
        if (!id || ['givenname_0', 'surname_0', 'pass_no_0'].includes(id)) continue;
        if (await field.inputValue()) continue;
        const phone = /phone|tel/i.test(id);
        const email = /email/i.test(id);
        await field.fill(phone ? '9876543210' : email ? 'dm443790@gmail.com' : 'testing').catch(() => {});
    }

    const dynamicSelects = page.locator(
        '#applicant_d_0 select:visible, #collapse_0 select:visible'
    );
    for (let i = 0; i < await dynamicSelects.count(); i++) {
        const select = dynamicSelects.nth(i);
        const id = await select.getAttribute('id').catch(() => null);
        if (!id || /^(day_|mon_|yr_|nationality_0|visa_type_0)/.test(id)) continue;
        const options = select.locator('option:not([value=""]):not([disabled])');
        if (await options.count() > 0) {
            const value = await options.first().getAttribute('value').catch(() => null);
            if (value) await select.selectOption(value).catch(() => {});
        }
    }

    const knownDynamicFields: Array<[string, string]> = [
        ['#address_0', 'testing'],
        ['#accomodation_address_0', 'testing'],
        ['#accommodation_city_0', 'testing'],
        ['#accommodation_state_0', 'testing'],
        ['#accommodation_phone_0', '9876543210'],
        ['#accommodation_email_0', 'dm443790@gmail.com'],
        ['#emergency_givenname_0', 'testing'],
        ['#emergency_phone_0', '9876543210'],
    ];
    for (const [selector, value] of knownDynamicFields) {
        const field = page.locator(selector);
        if (await field.count()) {
            await field.first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
            if (!(await field.first().inputValue().catch(() => ''))) {
                await field.first().fill(value).catch(() => {});
            }
        }
    }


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

    await page.locator('#order_id_p, #order_id_spn, #order_id')
        .first()
        .waitFor({ state: 'visible', timeout: 30000 })
        .catch(() => {});
    const orderId =
        (await extractOrderId(page, '#order_id_spn, #order_id, [data-order-id]')) || '';
    expect(
        orderId,
        'Portal did not show an Order ID on the preview page; a required dynamic field may still be invalid'
    ).not.toBe('');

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

    await page.locator('#register_data')
        .waitFor({ state: 'visible', timeout: 30000 });
    await page.locator('#register_data').click();
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});


    // =====================================
    // UPLOAD FILE
    // =====================================

    const uploadFile = getUploadFile();

    const uploadSections = [
        'passport_form_',
        'photo_form_',
        'hotel_booking_form_',
        'travel_itinerary_form_'
    ];

    for (const section of uploadSections) {
        await page.locator(`[id^="${section}"] input[type="file"]`)
            .setInputFiles(uploadFile);
        await expect(page.locator(`[id^="${section}"]`))
            .toContainText('Document has been uploaded!');
    }

    await capturescreenshot(page, '06-document-uploaded');
    await checkStage('document-upload');


    // =====================================
    // PAYMENT
    // =====================================

    await page.waitForTimeout(1000);
    await page.getByRole('button', { name: 'Save & Continue' })
        .click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    await expect(
        page.getByRole('heading', { name: 'Pay Processing Fee' })
    ).toBeVisible();

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '09-payment-page');
    await checkStage('payment');

    await expect(
        page.getByText('dm443790@gmail.com')
    ).toBeVisible();

});

// =====================================
// SECTION: Contact Us
// =====================================
test.describe('Evisa Mongolia contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'evisa-mongolia');
        expect(result.status, result.reason || 'Evisa Mongolia Contact Us submission failed').toBe('PASS');
    });
});
