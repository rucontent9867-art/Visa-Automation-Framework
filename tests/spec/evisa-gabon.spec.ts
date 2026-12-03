import { test, expect, capturescreenshot, verifyDirectUrls, extractOrderId } from '../../utils/baseTest';
import {
    getArrivalDate,
    getPassportExpiryDate
} from '../../utils/date';

test('evisa-gabon.com — Gabon Visa Application', async ({ page, waitForCaptcha, getUploadFile }) => {
    // Six lookups over three stages plus a payment settle do not fit the 120s global budget.
    test.setTimeout(300_000);

    // ── Portal facts ────────────────────────────────────────────
    const PORTAL = 'https://evisa-gabon.com';
    // Verified live: both pages answer 200 with real forms.
    const LOOKUP_URLS = [`${PORTAL}/application-status/`, `${PORTAL}/complete-partially/`];
    const PASSPORT = '111';

    // ── checkStage helper ───────────────────────────────────────
    // The order ID is captured once on the preview page and passed to every checkpoint.
    // A missing ID is a failure here, never a silent skip (it used to skip payment).
    const checkStage = async (stage: 'preview' | 'document-upload' | 'payment', orderIdFromStep4: string) => {
        expect(orderIdFromStep4, `Order ID missing before the ${stage} checkpoint`).not.toBe('');
        const { results } = await verifyDirectUrls(page, {
            orderId: orderIdFromStep4,
            passportNumber: PASSPORT,
            stageName: stage,
            urls: LOOKUP_URLS,
            waitForCaptcha,
            networkIdleTimeoutMs: 5_000,
        });
        for (const r of results) {
            expect(
                r.success,
                `${stage} | ${r.slug}: ${r.error ?? 'lookup failed'} (landed on ${r.resolvedUrl})`
            ).toBe(true);
        }
    };

    // =====================================
    // SET UP CAPTCHA LISTENER BEFORE NAV
    // =====================================

    const captchaPromise = waitForCaptcha(page);

    // =====================================
    // NAVIGATE
    // =====================================

    const response = await page.goto('https://evisa-gabon.com/apply-evisa/');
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

    await page.locator('#nationality_gen')
        .selectOption('49');

    const arrival = getArrivalDate();
    await page.getByLabel('Year')
        .selectOption(arrival.year);
    await page.getByLabel('Mon')
        .selectOption(arrival.month);
    await page.getByLabel('Day', { exact: true })
        .selectOption(arrival.day);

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

    const expiry = getPassportExpiryDate();
    await page.locator('#yr_pass_exp_0')
        .selectOption(expiry.year);
    await page.locator('#mon_pass_exp_0')
        .selectOption(expiry.month);
    await page.locator('#day_pass_exp_0')
        .selectOption(expiry.day);

    await page.locator('#pass_no_0')
        .fill('111');

    await page.locator('#city_of_birth_0')
        .fill('testing');

    await page.locator('#ref_name_in_0')
        .fill('testing');

    await page.locator('#occupation_0')
        .selectOption('MEDIA');

    // =====================================
    // PREVIEW
    // =====================================

    await page.getByRole('button', { name: 'Next' })
        .click();

    await page.locator('#ref_add_in_0')
        .fill('testing');

    await page.getByRole('combobox', { name: 'Selected country' })
        .click();
    await page.getByRole('combobox', { name: 'Search' })
        .fill('ind');
    await page.getByRole('option', { name: 'India +' })
        .click();

    await page.locator('#ref_phone_in_0')
        .fill('9876543210');

    await page.locator('#ref_relationsip_in_0')
        .fill('testing');

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '02-application-detail-filled');
    await page.getByRole('button', { name: 'Submit & Preview' })
        .click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    await page.locator('#order_id_spn, #order_id, [data-order-id]').first()
        .waitFor({ state: 'visible', timeout: 30_000 });
    await page.waitForTimeout(500);
    await capturescreenshot(page, '03-preview-page');

    // Capture the order ID once on the preview page.
    const orderId = (await extractOrderId(page, '#order_id_spn, #order_id, [data-order-id]')) || '';
    expect(orderId, 'Portal did not show an Order ID — stopping before any lookup').not.toBe('');
    console.log('Captured order ID:', orderId);

    // ── CHECKPOINT: preview ─────────────────────────────────────
    await checkStage('preview', orderId);

    // =====================================
    // Confirm & Submit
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

    // The document stage is a real, separate page on this portal (no access gate: a direct
    // visit answers 200 with the upload forms), so it gets its own checkpoint below.
    await page.waitForURL((url) => url.pathname.includes('document-upload'), { timeout: 30_000 }).catch(() => {});
    await page.locator('input[type="file"]').first().waitFor({ state: 'attached', timeout: 30_000 });

    // "✓ Uploaded" is painted by the portal's upload success handler only — the same branch
    // that flips <name>_uplod_<id> to 1 — so it is proof of acceptance, not of a chosen file.
    for (const prefix of ['passport_form_', 'photo_form_']) {
        const section = page.locator(`[id^="${prefix}"]`).first();
        await expect(section, `Upload section ${prefix} is missing on the document page`).toBeVisible({ timeout: 20_000 });
        await section.locator('input[type="file"]').setInputFiles(uploadFile);
        await expect(section.getByText('✓ Uploaded')).toBeVisible({ timeout: 30_000 });
        console.log(`Uploaded: ${prefix.replace(/_/g, ' ').trim()}`);
    }

    // =====================================
    // PAYMENT
    // =====================================

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '06-document-uploaded');

    // ── CHECKPOINT: document upload (verified while still on the page) ──
    await checkStage('document-upload', orderId);

    // Save & Continue runs final_submit(1), which refuses to move while any upload flag is
    // still 0 and otherwise transfers the order to /visa-payment/<b64>/.
    await page.getByRole('button', { name: 'Save & Continue' })
        .click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    await expect(
        page.getByRole('heading', { name: 'Application Fee Payment' })
    ).toBeVisible();

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '09-payment-page');

    // ── CHECKPOINT: payment ─────────────────────────────────────
    await checkStage('payment', orderId);

    await expect(
        page.getByText('dm443790@gmail.com')
    ).toBeVisible();

    console.log(
        `\n================ PAYMENT PAGE URL ================\n${page.url()}\n====================================================\n`
    );
});

// =====================================
// SECTION: Contact Us
// =====================================
test.describe('Evisa Gabon contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'evisa-gabon');
        expect(result.status, result.reason || 'Evisa Gabon Contact Us submission failed').toBe('PASS');
    });
});
