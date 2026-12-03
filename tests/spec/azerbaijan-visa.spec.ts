/**
 * Azerbaijan Visa Application - E2E Test
 *
 * Uploads live on the applicant-detail page, so this script has two checkpoints
 * (preview, payment), not three. Read statically from the live /apply/ page: the portal
 * itself skips the family's document stage - its JavaScript sends Confirm & Submit straight
 * to /visa-payment/<b64> and the `/document-upload/<b64>/` redirect is commented out.
 * Refactored to use shared baseTest and captcha helper.
 */

import { test, expect, capturescreenshot, verifyDirectUrls, extractOrderId } from '../../utils/baseTest';
import { getArrivalDate, getPassportExpiryDate } from '../../utils/date';
import path from 'path';

// ── Portal facts, in one place ───────────────────────────────────────
const PORTAL = 'https://azerbaijan-visa.info';
const LOOKUP_URLS = [
    `${PORTAL}/visa-status/`,
    `${PORTAL}/complete-partially/`,
];
const PASSPORT = '111'; // the exact value typed into the application below

test('azerbaijan-visa.info — Azerbaijan Visa Application', async ({ page, waitForCaptcha, getUploadFile }) => {

    // =====================================
    // SET UP CAPTCHA LISTENER BEFORE NAV
    // =====================================

    const captchaPromise = waitForCaptcha(page);


    // =====================================
    // NAVIGATE (triggers captcha API call)
    // =====================================

    const response = await page.goto(`${PORTAL}/apply/`);
    expect(response?.status()).toBe(200);
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }


    // =====================================
    // GENERAL DETAILS
    // (Fill while captcha loads in background)
    // =====================================

    await page.getByRole('textbox', { name: 'name' })
        .fill('Rupesh');

    await page.getByRole('textbox', { name: 'email' })
        .fill('dm443790@gmail.com');

    await page.getByRole('combobox', { name: 'Selected country' })
        .locator('div')
        .nth(1)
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

    await page.locator('#nationality_gen')
        .selectOption('61');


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

    // Wait for passport form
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

    await page.getByRole('textbox', {
        name: 'Surname as per Passport'
    }).fill('testing');

    const expiry = getPassportExpiryDate();

    await page.locator('#yr_pass_exp_0')
        .selectOption(expiry.year);

    await page.locator('#mon_pass_exp_0')
        .selectOption(expiry.month);

    await page.locator('#pass_no_0')
        .fill(PASSPORT);

    await page.locator('#travel_document_0')
        .selectOption('Diplomatic passport');

    await page.locator('#occupation_0')
        .selectOption('MILITARY');

    await page.locator('#not_above_house_no_0')
        .fill('testing');


    // =====================================
    // UPLOAD FILE
    // The upload happens on this same detail page, so it is not a separate stage.
    // =====================================

    const uploadFile = getUploadFile();

    const fileInput = page.locator('input[type="file"]');
    if (await fileInput.count() > 0) {
        await fileInput.first().setInputFiles(uploadFile);
    } else {
        await page.getByRole('button', {
            name: 'Choose File'
        }).setInputFiles(uploadFile);
    }

    // Wait for upload success
    const fileName = path.basename(uploadFile);
    await expect(fileInput.first()).toHaveValue(new RegExp(fileName.replace('.', '\\.')));


    // =========================================================================
    // STAGE-AWARE LOOKUP HELPER
    // =========================================================================
    let orderId = '';

    // Both lookup pages are the shared .info family forms (read statically from the live HTML):
    //   /visa-status/         -> #application_id_status + #passport_no_status + #chk, button[name="check_status"]
    //   /complete-partially/  -> #temporary_application_id + #chk (no passport field)
    const checkStage = async (stage: 'preview' | 'payment') => {
        expect(orderId, `Order ID missing before the ${stage} checkpoint`).not.toBe('');
        const { results } = await verifyDirectUrls(page, {
            orderId,
            passportNumber: PASSPORT,
            stageName: stage,
            urls: LOOKUP_URLS,
            waitForCaptcha,
            networkIdleTimeoutMs: 5000,
            customSelectors: {
                orderInput: '#application_id_status, #temporary_application_id',
                passportInput: '#passport_no_status',
                captchaInput: '#chk',
                submitBtn: 'button[name="check_status"], button[name="complete_partially_filled"]',
            },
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
    await page.getByRole('button', {
        name: 'Submit & Preview'
    }).click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    await expect(
        page.locator('#order_id_spn')
    ).toBeVisible();

    // Copy the Order ID once, from the preview page, and reuse it everywhere.
    orderId = (await extractOrderId(page, '#order_id_spn')) || '';
    expect(orderId, 'Portal did not show an Order ID on the preview page — stopping before any lookup').not.toBe('');

    // =========================================================================
    // DIRECT URL VERIFICATION - STAGE: PREVIEW
    // =========================================================================
        await checkStage('preview');

    // =====================================
    // PAYMENT
    // =====================================

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '03-preview-page');
    await page.getByRole('button', {
        name: 'Confirm & Submit'
    }).click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    await expect(
        page.getByRole('heading', {
            name: 'Pay Visa Processing Fee'
        })
    ).toBeVisible();

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '09-payment-page');

    await expect(
        page.getByText('dm443790@gmail.com')
    ).toBeVisible();

    await expect(
        page.getByRole('heading', {
            name: 'Application Detail'
        })
    ).toBeVisible();

    // =========================================================================
    // DIRECT URL VERIFICATION - STAGE: PAYMENT
    // =========================================================================
    await checkStage('payment');


    // =====================================
    // PAYMENT URL IS AUTO-CAPTURED
    // by baseTest.ts afterEach hook
    // (page.url() at this point = payment URL)
    // =====================================

    console.log(
        `\n================ PAYMENT PAGE URL ================\n${page.url()}\n====================================================\n`
    );

});

// =====================================
// SECTION: Contact Us
// =====================================
test.describe('Azerbaijan visa contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        // Solving a live reCAPTCHA grid with the local vision model can take well over the
        // suite's default 120s budget, so give this submission its own allowance.
        test.setTimeout(240_000);
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'azerbaijan-visa');
        expect(result.status, result.reason || 'Azerbaijan Contact Us submission failed').toBe('PASS');
    });
});
// 
// // =====================================
// // SECTION: Watch Page
// // =====================================
// // Opens the portal's video "watch page" and posts one comment through the page's
// // own widget (name + email + the shared common message), then asserts the portal
// // accepted it. Same shape as the Contact Us block above; email is always
// // dm443790@gmail.com and the message is the shared WATCH_PAGE_MESSAGE.
// // Run alone with: npx playwright test azerbaijan-visa --grep "Watch Page"
// test.describe('Watch Page', () => {
//   test.describe.configure({ retries: 0 });
// 
//   test('posts one comment on the video watch page', async ({ page }) => {
//     const { submitWatchPageComment } = await import('../../utils/watchPage');
//     const result = await submitWatchPageComment(page, 'azerbaijan-visa');
//     expect(result.status, result.reason || 'Azerbaijan E-Visa watch page comment failed').toBe('PASS');
//   });
// });
