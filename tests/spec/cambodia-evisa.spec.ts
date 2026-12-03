import { test, expect, getUploadFile, capturescreenshot, verifyDirectUrls, extractOrderId } from '../../utils/baseTest';
import {
    getArrivalDate,
    getDepartureDate,
    getDateOfBirth,
    getPassportIssueDate,
    getPassportExpiryDate
} from '../../utils/date';

// ── Portal facts, in one place ───────────────────────────────────────
const PORTAL = 'https://cambodia-evisa.info';
// /visa-status/ is a 404 on this portal. The two live lookup pages, linked from
// /apply-evisa/ and checked without a browser (HTTP 200, forms present):
//   /track-application/   -> application_id_status + passport_no_status + #chk (check_status)
//   /complete-partially/  -> temporary_application_id + #chk (complete_partially_filled)
const LOOKUP_URLS = [
    `${PORTAL}/track-application/`,
    `${PORTAL}/complete-partially/`,
];
const PASSPORT = '111'; // the exact value typed into the application below

test('cambodia-evisa.info — E-Visa Application', async ({ page, waitForCaptcha }) => {

    // =====================================
    // SET UP CAPTCHA LISTENER BEFORE NAV
    // =====================================

    const captchaPromise = waitForCaptcha(page);


    // =====================================
    // NAVIGATE
    // =====================================

    const response = await page.goto(`${PORTAL}/apply-evisa/`);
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

    await page.locator('#nationality_gen')
        .selectOption('38');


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

    await page.locator('#gender_0')
        .selectOption('Other');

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

    await page.locator('#address_0')
        .fill('testing');

    await page.locator('#state_0')
        .fill('testing');

    await page.locator('#occupation_0')
        .selectOption('MEDIA');

    await page.locator('#accomodation_address_0')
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
    await page.getByRole('button', { name: 'Submit & Preview' })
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

    // Passport
    const passportInput = page.locator('[id^="passport_form_"] input[type="file"]');
    await passportInput.setInputFiles(uploadFile);
    await expect(page.locator('[id^="passport_result_"]').getByText('Document has been uploaded!')).toBeVisible();

    // Photo
    const photoInput = page.locator('[id^="photo_form_"] input[type="file"]');
    await photoInput.setInputFiles(uploadFile);
    await expect(page.locator('[id^="photo_result_"]').getByText('Document has been uploaded!')).toBeVisible();

    // Flight itinerary (if required on page)
    const flightInput = page.locator('[id^="flight_itinerary_form_"] input[type="file"]');
    if (await flightInput.count() > 0) {
        await flightInput.setInputFiles(uploadFile);
        await expect(page.locator('[id^="flight_itinerary_result_"]')).toContainText('Document has been uploaded!');
    }

    // Hotel booking (if required on page)
    const hotelInput = page.locator('[id^="hotel_booking_form_"] input[type="file"]');
    if (await hotelInput.count() > 0) {
        await hotelInput.setInputFiles(uploadFile);
        await expect(page.locator('[id^="hotel_booking_result_"]')).toContainText('Document has been uploaded!');
    }

    // Check confirmation checkbox if present
    const docCheckbox = page.locator('input[type="checkbox"]').first();
    if (await docCheckbox.count() > 0) {
        await docCheckbox.check().catch(() => {});
    }

    // =====================================
    // PAYMENT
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

    await expect(
        page.getByRole('heading', { name: 'Pay Processing Fee' })
    ).toBeVisible();

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '09-payment-page');

    // =========================================================================
    // DIRECT URL VERIFICATION - PAYMENT STAGE
    // =========================================================================
    await checkStage('payment');

    await expect(
        page.getByText('dm443790@gmail.com')
    ).toBeVisible();

});

// =====================================
// SECTION: Contact Us
// =====================================
test.describe('Cambodia Evisa contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'cambodia-evisa');
        expect(result.status, result.reason || 'Cambodia Evisa Contact Us submission failed').toBe('PASS');
    });
});
