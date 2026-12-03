/**
 * Georgia Visa Application - E2E Test
 *
 * Refactored to use shared baseTest, captcha helper, exact date methods,
 * and stage-ordered direct-URL verification at preview, document-upload, and payment.
 */

import { test, expect, capturescreenshot, verifyDirectUrls, extractOrderId } from '../../utils/baseTest';
import {
    getArrivalDate,
    getDepartureDate,
    getDateOfBirth,
    getPassportIssueDate,
    getPassportExpiryDate,
} from '../../utils/date';

// ── Portal facts, in one place ───────────────────────────────────────
// Verified via curl + HTML inspection on 2026-11-28:
// - /visa-status/ and /complete-partially/ -> 404
// - /application-status/ -> 200 (#application_id_status, #passport_no_status, #check_status_btn)
// - /complete-ongoing-application/ -> 200 (#temporary_application_id, #complete_partially_btn)
const PORTAL = 'https://georgia-evisa.info';
const LOOKUP_URLS = [
    `${PORTAL}/application-status/`,
    `${PORTAL}/complete-ongoing-application/`,
];
const PASSPORT = '111'; // exact value typed into #pass_no_0 below

test('georgia-evisa.info — Georgia Visa Application', async ({ page, waitForCaptcha, getUploadFile }) => {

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
    await page.getByRole('textbox', { name: 'name' }).fill('Rupesh');
    await page.getByRole('textbox', { name: 'email' }).fill('dm443790@gmail.com');

    await page.getByRole('combobox', { name: 'Selected country' }).click();
    await page.getByRole('combobox', { name: 'Search' }).fill('ind');
    await page.getByRole('option', { name: 'India +' }).click();

    await page.getByRole('textbox', { name: 'phone' }).fill('78945 61239');

    // ── Date fields (Using exact date methods) ──
    const arrival = getArrivalDate();
    await page.locator('#yr_arrival').selectOption(arrival.year);
    await page.locator('#mon_arrival').selectOption(arrival.month);
    await page.locator('#day_arrival').selectOption(arrival.day);

    const departure = getDepartureDate();
    await page.locator('#yr_departure').selectOption(departure.year);
    await page.locator('#mon_departure').selectOption(departure.month);
    await page.locator('#day_departure').selectOption(departure.day);

    // ── State ──
    await page.getByLabel('State').selectOption('153');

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

    await page.locator('#visa_type_0').selectOption({ label: 'Tourist eVisa - 120 days, Multiple entry' });

    await page.getByRole('textbox', {
        name: 'Name as per Passport',
        exact: true,
    }).waitFor();

    // ── Passport details ──
    await page.getByRole('textbox', {
        name: 'Name as per Passport',
        exact: true,
    }).fill('Rupesh');

    const dob = getDateOfBirth();
    await page.locator('#yr_dob_0').selectOption(dob.year);
    await page.locator('#mon_dob_0').selectOption(dob.month);
    await page.locator('#day_dob_0').selectOption(dob.day);

    const passIssue = getPassportIssueDate();
    await page.locator('#yr_pass_issue_0').selectOption(passIssue.year);
    await page.locator('#mon_pass_issue_0').selectOption(passIssue.month);
    await page.locator('#day_pass_issue_0').selectOption(passIssue.day);

    const passExp = getPassportExpiryDate();
    await page.locator('#yr_pass_exp_0').selectOption(passExp.year);
    await page.locator('#mon_pass_exp_0').selectOption(passExp.month);
    await page.locator('#day_pass_exp_0').selectOption(passExp.day);

    await page.locator('#pass_no_0').fill(PASSPORT);

    const passportDropdown = page.locator('#passport_type_0');
    await page.waitForSelector('#passport_type_0', { state: 'attached' });
    if (await passportDropdown.isVisible()) {
        await passportDropdown.selectOption({ label: 'Ordinary Passport' });
        console.log('Passport type selected successfully.');
    } else {
        console.log('Passport dropdown not visible — skipping selection.');
    }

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

    // ── Submit & Preview (first click shows preview + Order ID) ──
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

    // ── Confirm preview → Document Upload ──
    await page.getByRole('button', { name: 'Submit & Preview' }).click();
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
test.describe('Georgia Evisa contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'georgia-evisa');
        expect(result.status, result.reason || 'Georgia Evisa Contact Us submission failed').toBe('PASS');
    });
});
