/**
 * Indonesia Visa Application - E2E Test
 *
 * Refactored to use shared baseTest, captcha helper, and exact date methods.
 * Starts directly from the application page URL.
 */

import { test, expect, capturescreenshot, verifyDirectUrls, extractOrderId } from '../../utils/baseTest';
import {
    getArrivalDate,
    getDepartureDate,
    getDateOfBirth,
    getPassportIssueDate,
    getPassportExpiryDate,
} from '../../utils/date';
import fs from 'fs';
import path from 'path';

// ── Portal facts, in one place ───────────────────────────────────────
const PORTAL = 'https://indonesia-e-visa.com';
// /visa-status/ is a 404 on this portal. The two live lookup pages, both linked from
// /application/ and checked without a browser (HTTP 200, forms present):
//   /application-status/  -> application_id_status + passport_no_status + #chk (check_status)
//   /complete-partially/  -> temporary_application_id + #chk (complete_partially_filled)
// Both redirect to /application/?a=edit&o=…, /document-upload/<id>/ and /visa-payment/<id>.
const LOOKUP_URLS = [
    `${PORTAL}/application-status/`,
    `${PORTAL}/complete-partially/`,
];
const PASSPORT = '111'; // the exact value typed into the application below

test('indonesia-e-visa.com — Indonesia Visa Application', async ({ page, waitForCaptcha }) => {

    // ── Captcha listener before nav ──

    const captchaPromise = waitForCaptcha(page);


    // ── Open application page directly ──

    const response = await page.goto(`${PORTAL}/application/`);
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
        .fill('98765 43214');


    // ── Date fields (Using exact date methods) ──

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


    // ── Nationality ──

    await page.locator('#nationality_gen')
        .selectOption('48');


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
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    await page.getByRole('textbox', {
        name: 'Name as per Passport',
        exact: true
    }).waitFor();


    // ── Applicant details ──

    await page.getByRole('textbox', {
        name: 'Name as per Passport',
        exact: true
    }).fill('Rupesh');

    // Date of Birth (Auto-calculated: 25 years old)
    const dob = getDateOfBirth();
    await page.locator('#yr_dob_0')
        .selectOption(dob.year);
    await page.locator('#mon_dob_0')
        .selectOption(dob.month);
    await page.locator('#day_dob_0')
        .selectOption(dob.day);

    await page.getByRole('textbox', { name: 'Surname as per Passport' })
        .fill('kumar');

    // Passport Issue Date (Auto-calculated: 6 months ago)
    const passIssue = getPassportIssueDate();
    await page.locator('#yr_pass_issue_0')
        .selectOption(passIssue.year);
    await page.locator('#mon_pass_issue_0')
        .selectOption(passIssue.month);
    await page.locator('#day_pass_issue_0')
        .selectOption(passIssue.day);

    // Passport Expiry Date (Auto-calculated: 5 years ahead)
    const passExp = getPassportExpiryDate();
    await page.locator('#yr_pass_exp_0')
        .selectOption(passExp.year);
    await page.locator('#mon_pass_exp_0')
        .selectOption(passExp.month);
    await page.locator('#day_pass_exp_0')
        .selectOption(passExp.day);

    await page.locator('#pass_no_0')
        .fill(PASSPORT);

    await page.locator('#mother_name_0')
        .fill('na');

    await page.locator('#accomodation_0')
        .selectOption('HOTEL');

    await page.locator('#accomodation_address_0')
        .fill('ana');

    await page.locator('#accomodation_zip_code_0')
        .fill('na');

    await page.locator('#app_fill_place_0')
        .fill('na');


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


    // ── Submit & Preview ──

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


    // ── Wait for dynamic upload page to load ──

    await expect(page.locator('[id^="passport_form_"]'))
        .toBeVisible({ timeout: 15000 });


    // ── Resolve upload file path ──

    // Order matters: the 1.8 KB placeholder PNG is refused by this portal's /api/ upload
    // endpoint (it answers SUCCESS for tests/assets/10kb.jpg and leaves the slot empty for
    // the placeholder), so the real JPEG is tried first.
    const uploadCandidates = [
        path.resolve(process.cwd(), 'tests', 'assets', '10kb.jpg'),
        path.resolve(__dirname, '..', '..', 'tests', 'assets', '10kb.jpg'),
        path.resolve(__dirname, '..', '..', 'debug-chromium-desktop.png'),
        path.resolve(process.cwd(), 'debug-chromium-desktop.png'),
    ];

    const uploadFilePath = uploadCandidates.find(
        candidate => fs.existsSync(candidate)
    );

    if (!uploadFilePath) {
        throw new Error(
            `No upload file found. Checked: ${uploadCandidates.join(', ')}`
        );
    }


    // ── Upload files with validation ──

    const uploadSections = [
        'passport_form_',
        'photo_form_',
        'funds_form_',
        'referring_letter_form_',
        'hospital_letter_form_',
        'travel_itinerary_form_'
    ];

    for (const section of uploadSections) {
        const sectionLocator = page.locator(`[id^="${section}"]`);

        await sectionLocator
            .locator('input[type="file"]')
            .setInputFiles(uploadFilePath);

        await expect(sectionLocator)
            .toContainText('✓ Uploaded', { timeout: 15000 });

        console.log(`Uploaded: ${section.replace(/_/g, ' ')}`);
    }

        try {
  await page.waitForLoadState('networkidle', { timeout: 5000 });
} catch {
  console.log('Network never went idle, continuing anyway');
}

    // ── Save & Continue ──

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '06-document-uploaded');

    // =========================================================================
    // DIRECT URL VERIFICATION: DOCUMENT UPLOAD STAGE
    // =========================================================================
    await checkStage('document-upload');

    // This portal's document page has NO "Save & Continue" button: its continue control is
    // <input type="submit" name="temporary_save" value="OK"> (onclick final_submit(0)).
    const saveContinue = page.getByRole('button', { name: 'Save & Continue' });
    if (await saveContinue.count()) {
        await saveContinue.first().click();
    } else {
        await page.locator('input[name="temporary_save"]').first().click();
    }
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }


    // ── Final assertions ──

    await expect(
        page.getByRole('heading', { name: 'Pay Application Processing Fee' })
    ).toBeVisible({ timeout: 30000 });

    // =========================================================================
    // DIRECT URL VERIFICATION - STAGE 3: PAYMENT STAGE
    // =========================================================================
    await checkStage('payment');

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '09-payment-page');

    await expect(
        page.getByText('dm443790@gmail.com')
    ).toBeVisible();


    // ── Payment URL auto-captured by baseTest afterEach ──

    console.log(
        `\n================ PAYMENT PAGE URL ================\n` +
        `${page.url()}\n` +
        `====================================================\n`
    );

});

// =====================================
// SECTION: Contact Us
// =====================================
test.describe('Indonesia E Visa contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'indonesia-e-visa');
        expect(result.status, result.reason || 'Indonesia E Visa Contact Us submission failed').toBe('PASS');
    });
});
