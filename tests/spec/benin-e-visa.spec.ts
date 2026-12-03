import { test, expect, capturescreenshot, verifyDirectUrls, extractOrderId } from '../../utils/baseTest';
import {
    getArrivalDate,
    getPassportExpiryDate,
} from '../../utils/date';

// ── Portal facts, in one place ───────────────────────────────────────
const PORTAL = 'https://benin-e-visa.com';
// The old /visa-status/ + /complete-partially/ paths are 404s on this portal.
// These two are the live pages, checked without a browser (HTTP 200, lookup forms present):
//   /application-status/    -> application_id_status + passport_no_status + captcha (Check Status)
//   /complete-application/  -> temporary_application_id + captcha (Continue Application)
const LOOKUP_URLS = [
    `${PORTAL}/application-status/`,
    `${PORTAL}/complete-application/`,
];
const PASSPORT = '111'; // the exact value typed into the application below

test('benin-e-visa.com — Benin e-Visa Application', async ({ page, waitForCaptcha, getUploadFile }) => {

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
        .selectOption('41');


    // =====================================
    // CAPTCHA & REGISTER
    // =====================================

    const captcha = await captchaPromise;
    await page.getByRole('textbox', { name: 'Captcha' })
        .fill(captcha);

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
    // PASSPORT / APPLICANT DETAILS
    // =====================================

    await page.getByRole('textbox', {
        name: 'Name as per Passport',
        exact: true
    }).fill('Rupesh');

    await page.getByRole('textbox', { name: 'Surname as per Passport' })
        .fill('testing');

    const expiry = getPassportExpiryDate();
    await page.locator('#yr_pass_exp_0')
        .selectOption(expiry.year);
    await page.locator('#mon_pass_exp_0')
        .selectOption(expiry.month);

    await page.locator('#pass_no_0')
        .fill(PASSPORT);

    await page.locator('#occupation_0')
        .selectOption('JOURNALIST');

    await page.locator('#address_0')
        .fill('testing');

    await page.locator('#appli_country_0')
        .selectOption('44');

    await page.locator('#depart_country_0')
        .selectOption('45');

    await page.locator('#purpose_of_visit_0')
        .selectOption('SUMMER CAMP');

    await page.locator('#return_ticket_0')
        .fill('testing');

    await page.locator('#accomodation_address_0')
        .fill('testing');

    await page.locator('#maintenance_means_0')
        .fill('testing');

    await page.locator('#destination_0')
        .fill('testing');


    // =====================================
    // UPLOAD FILE
    // The Passport Bio Page is REQUIRED before "Submit & Preview": without it the form
    // stays on the application page with "Please select passport" and no Order ID exists.
    // The upload lives ON the applicant-detail page, so it is not a separate stage:
    // this script therefore has two checkpoints (preview, payment), not three.
    // =====================================

    const uploadFile = getUploadFile();
    await page.locator('#passport_0')
        .setInputFiles(uploadFile);

    // The page reads the file, fills the hidden base64 input and shows the thumbnail.
    await expect(page.locator('#passport_doc_input_0'))
        .not.toHaveValue('', { timeout: 15000 });
    await expect(page.locator('.img_pre_passport_0'))
        .toBeVisible({ timeout: 15000 });


    // =========================================================================
    // STAGE-AWARE LOOKUP HELPER
    // =========================================================================
    let orderId = '';

    const checkStage = async (stage: 'preview' | 'payment') => {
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

    await expect(page.locator('#order_id_p'))
        .toBeVisible({ timeout: 30000 });
    await page.waitForTimeout(1000);
    await capturescreenshot(page, '03-preview-page');

    // Captured once, on the preview page, and reused for every later checkpoint.
    orderId = (await extractOrderId(page, '#order_id_spn, #order_id, [data-order-id]')) || '';
    expect(orderId, 'Portal did not show an Order ID on the preview page — stopping before any lookup').not.toBe('');

    // =========================================================================
    // DIRECT URL VERIFICATION: PREVIEW STAGE
    // =========================================================================
    await checkStage('preview');


    // =====================================
    // CONFIRM & SUBMIT -> PAYMENT
    // =====================================

    await page.getByRole('button', { name: 'Submit & Preview' })
        .click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    await expect(
        page.getByRole('heading', {
            name: /Pay Application Processing Fee|Pay Visa Processing Fee|Payment/i
        })
    ).toBeVisible({ timeout: 30000 });

    // =========================================================================
    // DIRECT URL VERIFICATION: PAYMENT STAGE
    // =========================================================================
    await checkStage('payment');

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '09-payment-page');

    await expect(
        page.getByText('dm443790@gmail.com')
    ).toBeVisible();

});

// =====================================
// SECTION: Contact Us
// =====================================
test.describe('Benin E Visa contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'benin-e-visa');
        expect(result.status, result.reason || 'Benin E Visa Contact Us submission failed').toBe('PASS');
    });
});
