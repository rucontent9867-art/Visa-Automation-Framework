import { test, expect, capturescreenshot, verifyDirectUrls, extractOrderId } from '../../utils/baseTest';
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
