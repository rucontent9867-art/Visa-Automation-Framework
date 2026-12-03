/**
 * Kyrgyzstan eVisa Application - E2E Test
 *
 * Refactored to use shared baseTest, captcha helper, date utilities, and post-payment checks.
 */

import { test, expect, capturescreenshot, getUploadFile, verifyDirectUrls, extractOrderId } from '../../utils/baseTest';
import {
    getArrivalDate,
    getPassportExpiryDate,
} from '../../utils/date';
import fs from 'fs';
import path from 'path';

// ── Portal facts, in one place ───────────────────────────────────────
const PORTAL = 'https://kyrgyzstan-evisa.com';
// /application-status/, /visa-status/, /complete-application/ and
// /complete-ongoing-application/ are all 404 on this portal. The two live lookup pages,
// checked without a browser (HTTP 200, forms present):
//   /track-application/   -> application_id_status + passport_no_status + #chk (check_status)
//   /complete-partially/  -> temporary_application_id + #chk (complete_partially_filled)
// Both redirect to /apply-now/?a=edit&o=…, /document-upload/<b64>/ and /visa-payment/<b64>.
const LOOKUP_URLS = [
    `${PORTAL}/track-application/`,
    `${PORTAL}/complete-partially/`,
];
const PASSPORT = '111'; // the exact value typed into the application below

test('kyrgyzstan-evisa.com — Kyrgyzstan eVisa Application', async ({ page, waitForCaptcha }) => {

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

    await page.getByRole('textbox', { name: 'name' }).click();
    await page.getByRole('textbox', { name: 'name' }).fill('Rupesh');
    await page.getByRole('textbox', { name: 'email' }).click();
    await page.getByRole('textbox', { name: 'email' }).fill('dm443790@gmail.com');
    await page.getByRole('combobox', { name: 'Selected country' }).click();
    await page.getByRole('combobox', { name: 'Search' }).fill('india');
    await page.getByRole('option', { name: 'India +' }).click();
    await page.getByRole('textbox', { name: 'phone' }).click();
    await page.getByRole('textbox', { name: 'phone' }).fill('1234 567 890');

    const arrival = getArrivalDate();
    await page.getByLabel('Year').selectOption(arrival.year);
    await page.getByLabel('Mon').selectOption(arrival.month);
    await page.getByLabel('Day', { exact: true }).selectOption(arrival.day);

    await page.locator('#nationality_gen').selectOption('45');

    const captchaText = await captchaPromise;
    console.log('Decoded CAPTCHA:', captchaText);
    await page.getByRole('textbox', { name: 'Captcha' }).fill(captchaText);

    await page.waitForTimeout(1500);
    await capturescreenshot(page, '01-registration-filled');
    await page.getByRole('button', { name: 'Register' }).click();

    await page.getByRole('textbox', { name: 'Name as per Passport', exact: true }).click();
    await page.getByRole('textbox', { name: 'Name as per Passport', exact: true }).fill('Rupesh');
    await page.getByRole('textbox', { name: 'Surname as per Passport' }).click();
    await page.getByRole('textbox', { name: 'Surname as per Passport' }).fill('Kumar');

    const passExp = getPassportExpiryDate();
    await page.locator('#yr_pass_exp_0').selectOption(passExp.year);
    await page.locator('#mon_pass_exp_0').selectOption(passExp.month);

    await page.locator('#pass_no_0').fill(PASSPORT);
    await page.locator('#reason_for_travel_0').fill('test');
    await page.locator('#accomodation_address_0').fill('test');
    await page.locator('#host_fullname_0').fill('test');
    await page.locator('#host_phone_0').fill('test');
    await page.locator('#host_email_0').fill('dm443790@gmail.com');
    await page.locator('#host_address_0').fill('test');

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

    await page.waitForTimeout(1500);
    await capturescreenshot(page, '02-application-detail-filled');
    await page.getByRole('button', { name: 'Submit & Preview' }).click();
    await page.waitForTimeout(1500);
    await capturescreenshot(page, '03-preview-page');

    // Captured once, on the preview page, and reused for every later checkpoint.
    await page.locator('#order_id_spn')
        .waitFor({ state: 'visible', timeout: 30000 })
        .catch(() => {});
    await page.waitForTimeout(500);
    orderId = (await extractOrderId(page, '#order_id_spn, #order_id, #or, [data-order-id]')) || '';
    expect(orderId, 'Portal did not show an Order ID on the preview page — stopping before any lookup').not.toBe('');

    // =========================================================================
    // DIRECT URL VERIFICATION: PREVIEW STAGE
    // =========================================================================
    await checkStage('preview');

    await page.getByRole('button', { name: 'Confirm & Submit' }).click();

    await expect(page.locator('[id^="passport_form_"]')).toBeVisible({ timeout: 15000 });

    // Order matters on this portal family: the 1.8 KB placeholder PNG is refused by the
    // upload endpoint, so the real JPEG is tried first.
    const uploadCandidates = [
        path.resolve(process.cwd(), 'tests', 'assets', '10kb.jpg'),
        path.resolve(__dirname, '..', '..', 'tests', 'assets', '10kb.jpg'),
        getUploadFile(),
        path.resolve(__dirname, '..', '..', 'debug-chromium-desktop.png'),
    ];
    const uploadFilePath = uploadCandidates.find(candidate => fs.existsSync(candidate));
    if (!uploadFilePath) {
        throw new Error(`No upload file found. Checked: ${uploadCandidates.join(', ')}`);
    }

    const uploadSections = [
        'passport_form_',
        'photo_form_',
        'event_clearance_form_',
        'poli_clearance_form_',
        'company_registration_form_',
        'business_card_form_',
        'tin_certificate_form_',
        'erfs_registration_form_',
        'company_extract_form_',
    ];

    // Only the passport and photo slots are unconditional; the rest depend on the visa type
    // (business / event documents do not exist for this application), so each is uploaded
    // only when its slot is actually on the page.
    const requiredSections = new Set(['passport_form_', 'photo_form_']);

    for (const section of uploadSections) {
        const sectionLocator = page.locator(`[id^="${section}"]`);
        if ((await sectionLocator.count()) === 0) {
            if (requiredSections.has(section)) {
                throw new Error(`Required document slot missing from the upload page: ${section}`);
            }
            console.log(`Skipped (not required for this visa type): ${section.replace(/_/g, ' ')}`);
            continue;
        }
        await sectionLocator.locator('input[type="file"]').setInputFiles(uploadFilePath);
        await expect(sectionLocator).toContainText('✓ Uploaded', { timeout: 15000 });

        const sectionId = await sectionLocator.first().getAttribute('id');
        if (!sectionId) throw new Error(`Could not identify uploaded document section: ${section}`);
        const uploadStatusId = sectionId.replace('_form_', '_uplod_');
        await expect(page.locator(`#${uploadStatusId}`)).toHaveValue('1', { timeout: 15000 });
        console.log(`Uploaded: ${section.replace(/_/g, ' ')}`);
    }

    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {}

    await page.locator('input[type="checkbox"]').last().check();
    await expect(page.locator('#top-progress-bar')).toBeHidden({ timeout: 15000 });

    // =========================================================================
    // DIRECT URL VERIFICATION: DOCUMENT UPLOAD STAGE (while still on this page)
    // =========================================================================
    await page.waitForTimeout(1000);
    await capturescreenshot(page, '06-document-uploaded');
    await checkStage('document-upload');

    await page.getByRole('button', { name: 'Save & Continue' }).click();
    await page.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});

    const paymentHeading = page.getByRole('heading', { name: /Pay .*Processing Fee/i });
    try {
        await expect(paymentHeading).toBeVisible({ timeout: 30000 });
    } catch {
        const visibleAlerts = await page.locator('[role="alert"], .alert, .invalid-feedback, .text-danger')
            .allTextContents()
            .catch(() => [] as string[]);
        const alertText = visibleAlerts.map(text => text.trim()).filter(Boolean).join(' | ');
        throw new Error(`Payment page did not appear after Save & Continue.${alertText ? ` Page validation: ${alertText}` : ''}`);
    }

    await expect(page.getByText('dm443790@gmail.com')).toBeVisible();
    await capturescreenshot(page, '09-payment-page');
    process.env.PAYMENT_PAGE_URL = page.url();

    console.log(
        `\n================ PAYMENT PAGE URL ================\n${page.url()}\n====================================================\n`
    );

    // The order ID was captured once on the preview page; the payment page's own label is
    // only a cross-check that we are looking at the same application.
    const paymentLabel = (await page.locator('#app_of').textContent().catch(() => '')) || '';
    if (paymentLabel.trim()) {
        expect(paymentLabel.trim()).toContain(orderId);
    }

    // =========================================================================
    // DIRECT URL VERIFICATION - STAGE 3: PAYMENT STAGE
    // Both lookup forms are submitted and their results ASSERTED. The old version ran the
    // same two pages by hand inside a try/catch that swallowed every failure, so a broken
    // lookup could never fail the test.
    // =========================================================================
    await checkStage('payment');
});

// =====================================
// SECTION: Contact Us
// =====================================
test.describe('Kyrgyzstan Evisa contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'Kyrgyzstan-evisa');
        expect(result.status, result.reason || 'Kyrgyzstan Evisa Contact Us submission failed').toBe('PASS');
    });
});
