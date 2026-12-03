/**
 * Bahrain Visa Application - E2E Test
 *
 * Refactored to use shared baseTest, captcha helper, and stage-ordered lookups.
 */

import { test, expect, capturescreenshot, verifyDirectUrls, extractOrderId } from '../../utils/baseTest';
import { getArrivalDate, getPassportExpiryDate } from '../../utils/date';

// ── Portal facts, in one place ───────────────────────────────────────
const PORTAL = 'https://bahrain-visas.com';
const LOOKUP_URLS = [
    `${PORTAL}/application-status/`,
    `${PORTAL}/complete-application/`,
];
const PASSPORT = '111'; // the exact value typed into the application below

test('bahrain-visas.com — Bahrain Visa Application', async ({ page, waitForCaptcha, getUploadFile }) => {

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

    await page.getByRole('textbox', { name: 'Name *' })
        .fill('testing');

    await page.getByRole('textbox', { name: 'Email ID *' })
        .fill('dm443790@gmail.com');

    await page.getByRole('combobox', { name: 'Selected country' })
        .click();

    await page.getByRole('combobox', { name: 'Search' })
        .fill('ind');

    await page.getByRole('option', { name: 'India +' })
        .click();

    await page.getByRole('textbox', { name: 'Phone *' })
        .fill('9876543210');

    const arrival = getArrivalDate();

    await page.getByLabel('Arrival Year')
        .selectOption(arrival.year);

    await page.getByLabel('Arrival Month')
        .selectOption(arrival.month);

    await page.locator('#nationality_gen')
        .selectOption('45');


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

    const expiry = getPassportExpiryDate();

    await page.locator('#yr_pass_exp_0')
        .selectOption(expiry.year);

    await page.locator('#mon_pass_exp_0')
        .selectOption(expiry.month);

    await page.locator('#pass_no_0')
        .fill(PASSPORT);

    await page.locator('#occupation_0')
        .selectOption('MILITARY');

    await page.locator('#emp_designation_0')
        .fill('testing');

    await page.locator('#emp_address_0')
        .fill('testing');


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

    // Copy the Order ID once, from the preview page, and reuse it everywhere.
    orderId = (await extractOrderId(page, '#order_id_spn, #order_id, [data-order-id]')) || '';
    expect(orderId, 'Portal did not show an Order ID on the preview page — stopping before any lookup').not.toBe('');

    // =========================================================================
    // DIRECT URL VERIFICATION: PREVIEW STAGE
    // =========================================================================
    await checkStage('preview');


    // =====================================
    // CONFIRM & SUBMIT
    // =====================================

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

    const uploadSections = [
        { idPrefix: 'passport_form_',         label: 'Passport document' },
        { idPrefix: 'travel_itinerary_form_', label: 'Travel itinerary' },
        { idPrefix: 'hotel_booking_form_',    label: 'Hotel booking' },
        { idPrefix: 'funds_form_',            label: 'Proof of funds' },
    ];

    for (const section of uploadSections) {
        const sectionLocator = page.locator(`[id^="${section.idPrefix}"]`);
        await sectionLocator
            .locator('input[type="file"]')
            .setInputFiles(uploadFile);
        await expect(sectionLocator).toContainText(/Uploaded/i, { timeout: 30000 });
        console.log(`${section.label} uploaded`);
    }


    // =========================================================================
    // DIRECT URL VERIFICATION: DOCUMENT UPLOAD STAGE
    // =========================================================================
    await page.reload();
    await page.waitForTimeout(1000);
    await capturescreenshot(page, '06-document-uploaded');
    await checkStage('document-upload');


    // =====================================
    // SAVE & CONTINUE
    // =====================================

    await page.getByRole('button', { name: 'Save & Continue' })
        .click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }


    // =====================================
    // PAYMENT
    // =====================================

    await expect(
        page.getByRole('heading', {
            name: 'Pay Application Processing Fee'
        })
    ).toBeVisible({ timeout: 30000 });

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '09-payment-page');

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
test.describe('Bahrain visa contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'bahrain-visa');
        expect(result.status, result.reason || 'Bahrain Contact Us submission failed').toBe('PASS');
    });
});
