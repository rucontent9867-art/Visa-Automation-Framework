/**
 * Israel Visa Application - E2E Test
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
// - /track-application/ -> 200 (#application_id_status, #passport_no_status, #check_status_btn)
// - /complete-partially/ -> 200 (#temporary_application_id, #complete_btn)
const PORTAL = 'https://israel-evisa.com';
const LOOKUP_URLS = [
    `${PORTAL}/track-application/`,
    `${PORTAL}/complete-partially/`,
];
const PASSPORT = '111'; // exact value typed into #pass_no_0 below
const EMAIL = 'dm443790@gmail.com'; // registration email, also shown on the payment page

test('israel-evisa.com — Israel Visa Application', async ({ page, waitForCaptcha, getUploadFile }) => {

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

    // The portal stores the last email in localStorage and re-fills every empty email input on
    // load/focus. This profile is persistent, so the saved value had grown one copy per run
    // (localStorage: "dm443790@gmail.com", then "...comdm443790@gmail.com", then three copies)
    // and the field submitted as "dm443790@gmail.comdm443790@gmail.com"; the server-side check
    // then flagged #show_email_id with "Please fill Detail" and the applicant block never opened.
    // Drop the saved copies and set the value in one shot so it can never be appended to.
    const setRegistrationEmail = async () => {
        await page.evaluate((value) => {
            try {
                localStorage.removeItem('newsletter_email');
                localStorage.removeItem('gen_email_id');
            } catch {
                /* storage unavailable: nothing to clear */
            }
            const input = document.querySelector('#email_id') as HTMLInputElement | null;
            if (!input) return;
            input.value = '';
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.value = value;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
        }, EMAIL);
        await expect(page.locator('#email_id')).toHaveValue(EMAIL);
    };
    await setRegistrationEmail();

    await page.getByRole('combobox', { name: 'Selected country' }).click();
    await page.getByRole('combobox', { name: 'Search' }).fill('ind');
    await page.getByRole('option', { name: 'India +' }).click();

    await page.getByRole('textbox', { name: 'phone' }).fill('9876543214');
    await page.locator('#nationality_gen').selectOption('79');

    // ── Arrival Date ──
    const arrival = getArrivalDate();
    try {
        await page.locator('#yr_arrival').selectOption(arrival.year);
        await page.locator('#mon_arrival').selectOption(arrival.month);
        await page.locator('#day_arrival').selectOption(arrival.day);
    } catch {
        await page.getByLabel('Year').selectOption(arrival.year);
        await page.getByLabel('Month').selectOption(arrival.month);
        await page.getByLabel('Day', { exact: true }).selectOption(arrival.day);
    }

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

    // Registration is what opens the applicant block; while it is rejected #givenname_0 stays
    // hidden inside the collapsed #applicant_d_0. If the first submit is refused, re-set the
    // email once and retry, then report the portal's own validation text instead of a bare
    // locator timeout. The given-name input's accessible name comes from its placeholder, which
    // the role+exact query did not resolve reliably; its id is stable on this portal.
    const registerButton = page.getByRole('button', { name: 'Register' });
    const waitForApplicantForm = (timeout: number) =>
        page.locator('#givenname_0')
            .waitFor({ state: 'visible', timeout })
            .then(() => true)
            .catch(() => false);
    if (!(await waitForApplicantForm(30_000))) {
        // Only a rejection of the email field justifies a second submit: re-clicking a slow but
        // accepted registration would create a second application.
        const emailRejected = (await page.locator('#show_email_id').innerText().catch(() => '')).trim().length > 0;
        if (emailRejected) {
            await setRegistrationEmail();
            await registerButton.click();
            try {
                await page.waitForLoadState('networkidle', { timeout: 5000 });
            } catch {
                console.log('Network never went idle, continuing anyway');
            }
        }
        if (!(await waitForApplicantForm(30_000))) {
            const errors = (await page.locator('.err_spn').allInnerTexts().catch(() => []))
                .map((text) => text.trim())
                .filter(Boolean);
            throw new Error(
                `Registration was rejected and the applicant form never opened. ` +
                `Visible validation errors: ${errors.join(' | ') || '(none)'}`
            );
        }
    }

    // ── Passport details ──
    await page.locator('#givenname_0').fill('Rupesh');

    await page.locator('#pass_no_0').fill(PASSPORT);

    const passExp = getPassportExpiryDate();
    await page.locator('#yr_pass_exp_0').selectOption(passExp.year);
    await page.locator('#mon_pass_exp_0').selectOption(passExp.month);
    await page.locator('#day_pass_exp_0').selectOption(passExp.day);

    await page.getByRole('textbox', { name: 'Surname as per Passport' }).fill('na');
    await page.locator('#address_0').fill('na');
    await page.locator('#father_name_0').fill('na');
    await page.locator('#mother_name_0').fill('na');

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
    console.log(`Using upload file: ${uploadFilePath}`);

    const uploadForms = page.locator('form[id*="_form_"]');
    const formCount = await uploadForms.count();
    if (formCount > 0) {
        for (let i = 0; i < formCount; i++) {
            const form = uploadForms.nth(i);
            if (!(await form.isVisible().catch(() => false))) continue;
            const input = form.locator('input[type="file"]');
            if ((await input.count()) === 0) continue;
            await input.first().setInputFiles(uploadFilePath);
            await expect(form).toContainText(/Uploaded|Document has been uploaded/i, { timeout: 20_000 });
            const formId = await form.getAttribute('id');
            console.log(`Uploaded: ${formId}`);
        }
    } else {
        const uploadSectionLocators = page.locator('input[type="file"]');
        expect(await uploadSectionLocators.count(), 'No file upload inputs found on the page.').toBeGreaterThan(0);
        await uploadSectionLocators.first().setInputFiles(uploadFilePath);
        await expect(page.getByText(/Document has been uploaded!|Uploaded/i).first()).toBeVisible({ timeout: 20_000 });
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
        page.getByRole('heading', { name: /Pay Application Processing Fee|Application Detail/i }).first()
    ).toBeVisible({ timeout: 30_000 });

    // ── Checkpoint 3: Payment ──
    await page.waitForTimeout(1000);
    await capturescreenshot(page, '09-payment-page');
    await checkStage('payment');

    await expect(page.getByText(EMAIL)).toBeVisible();

    console.log(
        `\n================ PAYMENT/CONFIRM PAGE URL ================\n` +
        `${page.url()}\n` +
        `====================================================\n`
    );
});

// =====================================
// SECTION: Contact Us
// =====================================
test.describe('Israel Evisa contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'israel-evisa');
        expect(result.status, result.reason || 'Israel Evisa Contact Us submission failed').toBe('PASS');
    });
});
