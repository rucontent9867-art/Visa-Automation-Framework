/**
 * Fiji Visa Application - E2E Test
 *
 * Refactored to use shared baseTest, captcha helper, exact date methods,
 * and stage-ordered direct-URL verification at preview, document-upload, and payment.
 */

import { test, expect, capturescreenshot, verifyDirectUrls, extractOrderId } from '../../utils/baseTest';
import {
    getArrivalDate,
    getPassportExpiryDate,
} from '../../utils/date';

// ── Portal facts, in one place ───────────────────────────────────────
// Verified via curl + HTML inspection on 2026-11-28:
// - /visa-status/ -> 404
// - /check-application-status/ -> 200 (#application_id_status, #passport_no_status, #check_status_btn)
// - /complete-partially/ -> 200 (#temporary_application_id, #complete_btn)
const PORTAL = 'https://fiji-evisa.com';
const LOOKUP_URLS = [
    `${PORTAL}/check-application-status/`,
    `${PORTAL}/complete-partially/`,
];
const PASSPORT = '111'; // exact value typed into #pass_no_0 below

test('fiji-evisa.com — Fiji Visa Application', async ({ page, waitForCaptcha, getUploadFile }) => {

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

    // ── General details ──
    await page.getByRole('textbox', { name: 'name' }).fill('Rupesh');
    await page.getByRole('textbox', { name: 'email' }).fill('dm443790@gmail.com');

    await page.getByRole('combobox', { name: 'Selected country' }).click();
    await page.getByRole('combobox', { name: 'Search' }).fill('ind');
    await page.getByRole('option', { name: 'India +' }).click();

    await page.getByRole('textbox', { name: 'phone' }).fill('78945 61239');
    await page.locator('#nationality_gen').selectOption('53');

    // ── Date fields (Using exact date methods) ──
    const arrival = getArrivalDate();
    await page.getByLabel('Year').selectOption(arrival.year);
    await page.getByLabel('Mon').selectOption(arrival.month);
    await page.getByLabel('Day', { exact: true }).selectOption(arrival.day);

    // ── Fill captcha ──
    const captchaText = await captchaPromise;
    console.log('Decoded CAPTCHA:', captchaText);
    await page.getByRole('textbox', { name: 'Captcha' }).fill(captchaText);

    // ── Register ──
    await page.waitForTimeout(1000);
    await capturescreenshot(page, '01-registration-filled');
    await page.getByRole('button', { name: 'Register' }).click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    await page.getByRole('textbox', {
        name: 'Name as per Passport',
        exact: true,
    }).waitFor();

    // ── Passport details ──
    await page.getByRole('textbox', {
        name: 'Name as per Passport',
        exact: true,
    }).fill('Rupesh');

    await page.locator('#pass_no_0').fill(PASSPORT);

    const passExp = getPassportExpiryDate();
    await page.locator('#yr_pass_exp_0').selectOption(passExp.year);
    await page.locator('#mon_pass_exp_0').selectOption(passExp.month);
    await page.locator('#day_pass_exp_0').selectOption(passExp.day);

    await page.getByRole('textbox', { name: 'Surname as per Passport' }).fill('na');
    await page.locator('#occupation_0').selectOption('JOURNALIST');
    await page.locator('#emp_address_0').fill('na');
    await page.locator('#employer_name_0').fill('na');
    await page.locator('#emp_phone_0').fill('na');
    await page.locator('#address_0').fill('na');
    await page.locator('#purpose_of_visit_0').selectOption('Transit');
    await page.locator('#depart_country_0').selectOption('45');
    await page.locator('#host_address_0').fill('a');

    // ── Stage-aware lookup helper ──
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
    await page.getByRole('button', { name: 'Submit & Preview' }).click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    await expect(page.locator('#order_id_spn, #order_id, [data-order-id]').first()).toBeVisible({ timeout: 30_000 });
    orderId = (await extractOrderId(page, '#order_id_spn, #order_id, [data-order-id]')) || '';
    expect(orderId, 'Portal did not show an Order ID on the preview page — stopping before any lookup').not.toBe('');
    console.log('Captured Order ID:', orderId);

    // ── Checkpoint 1: Preview ──
    await page.waitForTimeout(1000);
    await capturescreenshot(page, '03-preview-page');
    await checkStage('preview');

    // ── Confirm & Submit → Document Upload ──
    await page.getByRole('button', { name: 'Confirm & Submit' }).click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    await expect(page.locator('[id^="passport_form_"]')).toBeVisible({ timeout: 15_000 });

    const uploadFilePath = getUploadFile();
    const uploadSections = [
        'passport_form_',
        'photo_form_',
        'flight_itinerary_form_',
    ];

    for (const section of uploadSections) {
        const sectionLocator = page.locator(`[id^="${section}"]`);
        await sectionLocator.locator('input[type="file"]').setInputFiles(uploadFilePath);
        await expect(sectionLocator).toContainText(/Uploaded/i, { timeout: 20_000 });
        console.log(`Uploaded: ${section.replace(/_/g, ' ')}`);
    }

    // ── Checkpoint 2: Document Upload ──
    await page.waitForTimeout(1000);
    await capturescreenshot(page, '06-document-uploaded');
    await checkStage('document-upload');

    // ── Save & Continue → Payment ──
    await page.getByRole('button', { name: 'Save & Continue' }).click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    await expect(
        page.getByRole('heading', { name: 'Pay Application Processing Fee' })
    ).toBeVisible({ timeout: 30_000 });

    // ── Checkpoint 3: Payment ──
    await page.waitForTimeout(1000);
    await capturescreenshot(page, '09-payment-page');
    await checkStage('payment');

    await expect(page.getByText('dm443790@gmail.com')).toBeVisible();

    console.log(
        `\n================ PAYMENT PAGE URL ================\n` +
        `${page.url()}\n` +
        `====================================================\n`
    );
});

// =====================================
// SECTION: Contact Us
// =====================================
test.describe('Fiji Evisa contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'fiji-evisa');
        expect(result.status, result.reason || 'Fiji Evisa Contact Us submission failed').toBe('PASS');
    });
});
