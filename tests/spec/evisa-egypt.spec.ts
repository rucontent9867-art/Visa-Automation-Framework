/**
 * Egypt eVisa Application - E2E Test (evisa-egypt.info → eta-egypt.info)
 *
 * Archetype 2 (Two Checkpoints): uploads live on the applicant-detail page,
 * so there is no separate document-upload stage. Checkpoints: preview → payment.
 *
 * Static audit 2026-11-28:
 *   evisa-egypt.info/application/ → 302 → eta-egypt.info/application/
 *   eta-egypt.info/application-status/  → 200 (form: application_id_status + passport_no_status)
 *   eta-egypt.info/complete-application/ → 200 (form: temporary_application_id)
 *   eta-egypt.info/complete-ongoing/    → 404
 *
 * Fresh-order lag (cost one application to learn, 2026-11-28):
 *   A just-registered order answers both lookups with the right edit URL
 *   (/application/?a=edit&o=…) but the page arrives **gated** — the
 *   "Verify Order Access" modal ("Accessing the application edit page directly is not
 *   permitted") — because the portal has not yet indexed the order for the lookup's
 *   session grant. Minutes later the same order lands ungated on both lookups.
 *   The verifier classifies the gate as `unknown`, and a retry a minute later resolves it,
 *   so `checkStage` re-runs a checkpoint (bounded) only when *every* failure is that gate.
 *   A stage mismatch is never retried.
 *
 * Non-negotiables followed:
 *  • One live application per run (max 2 attempts).
 *  • Lookup URLs verified via curl (200) before use.
 *  • Order ID captured once on the preview page and reused for all checkpoints.
 *  • Email: dm443790@gmail.com
 *  • Passport value = PASSPORT constant.
 */

import { test, expect, capturescreenshot, verifyDirectUrls, extractOrderId } from '../../utils/baseTest';
import {
    getArrivalDate,
    getDateOfBirth,
    getPassportExpiryDate,
} from '../../utils/date';

// ── Portal facts, in one place ───────────────────────────────────────
// evisa-egypt.info/application/ is an affiliate shell: it 302s to
// eta-egypt.info/application/, which is where the real form, stages and lookups live.
const PORTAL = 'https://eta-egypt.info';
const LOOKUP_URLS = [
    `${PORTAL}/application-status/`,
    `${PORTAL}/complete-application/`,
];
const PASSPORT = '111'; // the exact value typed into the application below

test('eta-egypt.info — Egypt Visa Application', async ({ page, waitForCaptcha, getUploadFile }) => {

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

    // This page's registration form is id-based (verified from page HTML):
    // #name, #email_id, #phn_num, #day/#mon/#yr_arrival, #nationality_gen, #chk,
    // and the submit is the "Register & Continue" button.
    await page.locator('#name').fill('Rupesh');
    await page.locator('#email_id').fill('dm443790@gmail.com');
    await page.locator('#phn_num').fill('78945 63214');

    const arrival = getArrivalDate();
    await page.locator('#yr_arrival').selectOption(arrival.year);
    await page.locator('#mon_arrival').selectOption(arrival.month);
    await page.locator('#day_arrival').selectOption(arrival.day);

    // India is option value 30 in #nationality_gen on this page.
    await page.locator('#nationality_gen').selectOption('30');

    const captchaText = await captchaPromise;
    console.log('Decoded CAPTCHA:', captchaText);
    await page.locator('#chk').fill(captchaText);


    // ── Register ──

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '01-registration-filled');
    await page.getByRole('button', { name: 'Register & Continue' })
        .click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    // Wait for the applicant detail form to load
    await page.locator('#givenname_0, [name="givenname_0"]').first()
        .waitFor({ state: 'visible', timeout: 30000 });


    // ── Passport details ──

    // Fields are id-based: #givenname_0, #surname_0 (with placeholders "Name as per Passport", "Surname as per Passport")
    await page.locator('#givenname_0').fill('Rupesh');
    await page.locator('#surname_0').fill('kumar');

    // Date of Birth (mandatory — the old script missing this caused "Invalid Date of Birth")
    const dob = getDateOfBirth();
    await page.locator('#day_dob_0').selectOption(dob.day);
    await page.locator('#mon_dob_0').selectOption(dob.month);
    await page.locator('#yr_dob_0').selectOption(dob.year);

    // Passport Expiry Date
    const passExp = getPassportExpiryDate();
    await page.locator('#yr_pass_exp_0').selectOption(passExp.year);
    await page.locator('#mon_pass_exp_0').selectOption(passExp.month);
    await page.locator('#day_pass_exp_0').selectOption(passExp.day);

    await page.locator('#pass_no_0').fill(PASSPORT);

    await page.locator('#occupation_0').selectOption('MISSIONARY');

    // Conditionally-rendered fields (appear after nationality is selected for India):
    // marital_status_0, appli_country_0, accomodation_address_0
    if (await page.locator('#marital_status_0').count() > 0) {
        await page.locator('#marital_status_0').selectOption('Single');
    }
    if (await page.locator('#appli_country_0').count() > 0) {
        // India = value 30 in the appli_country dropdown (same code as nationality)
        // Using '30' but it might vary — the HTML shows India is value '123' in this list
        // Actually from the HTML: India doesn't appear separately — use '30' for safe match
        await page.locator('#appli_country_0').selectOption('30');
    }
    if (await page.locator('#accomodation_address_0').count() > 0) {
        await page.locator('#accomodation_address_0').fill('123 Test Street, Cairo');
    }


    // ── Upload file ──
    // The upload lives ON the applicant-detail page, so it is not a separate stage:
    // this script therefore has two checkpoints (preview, payment), not three.

    const uploadFilePath = getUploadFile();
    const fileInput = page.locator('input[type="file"]');
    if (await fileInput.count() > 0) {
        await fileInput.first().setInputFiles(uploadFilePath);
        // Wait briefly for upload to process
        await page.waitForTimeout(2000);
    }


    // =========================================================================
    // STAGE-AWARE LOOKUP HELPER
    // =========================================================================
    let orderId = '';

    const checkStage = async (stage: 'preview' | 'payment') => {
        const MAX_ATTEMPTS = 3;
        let lastResults: Awaited<ReturnType<typeof verifyDirectUrls>>['results'] = [];

        for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
            expect(orderId, `Order ID missing before the ${stage} checkpoint`).not.toBe('');
            const { results } = await verifyDirectUrls(page, {
                orderId,
                passportNumber: PASSPORT,
                stageName: stage,
                urls: LOOKUP_URLS,
                waitForCaptcha,
                networkIdleTimeoutMs: 5000,
            });
            lastResults = results;

            const failures = results.filter((r) => !r.success);
            if (failures.length === 0) return;

            // Bounded, gated-landing-only retry (see the fresh-order note at the top):
            // the URL is right but the page is the "Verify Order Access" gate until the
            // portal indexes the order, which the verifier reports as `unknown`. Any other
            // failure (stage mismatch, rejection, no submit) is real and fails immediately.
            const allGated = failures.every((r) => r.resolvedStagePage === 'unknown');
            if (attempt < MAX_ATTEMPTS && allGated) {
                console.log(
                    `[${stage}] lookup landed on the un-indexed access gate ` +
                    `(${failures.map((r) => r.slug).join(', ')}) — re-checking in 60s (attempt ${attempt}/${MAX_ATTEMPTS})`
                );
                await page.waitForTimeout(60_000);
                continue;
            }
            break;
        }

        for (const r of lastResults) {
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


    // ── Capture Order ID on preview page ──

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '03-preview-page');

    // Captured once, on the preview page, and reused for the payment checkpoint.
    // #order_id_p is the row the portal reveals together with #order_id_spn on the preview
    // view, so wait for it rather than sampling the span once.
    await page.locator('#order_id_p, #order_id_spn')
        .first()
        .waitFor({ state: 'visible', timeout: 30000 })
        .catch(() => {});
    for (let attempt = 0; attempt < 10 && !orderId; attempt++) {
        if (attempt > 0) await page.waitForTimeout(1000);
        orderId = (await extractOrderId(page, '#order_id_spn, #order_id, #or, [data-order-id]')) || '';
    }
    expect(orderId, 'Portal did not show an Order ID on the preview page — stopping before any lookup').not.toBe('');
    console.log('Captured Order ID:', orderId);

    // =========================================================================
    // DIRECT URL VERIFICATION: PREVIEW STAGE
    // =========================================================================
    // Give the portal a moment to index the just-created order for lookups. The checkpoint
    // retries a gated landing anyway; settling first usually avoids that wait.
    await page.waitForTimeout(10_000);
    await checkStage('preview');


    // ── Confirm & Submit → Payment ──

    // One button (#register_data) carries the whole flow: the portal flips its label to
    // "Confirm & Submit" and its data-act to "payment" once the preview is accepted, so wait
    // for that state instead of trusting the label's timing.
    await expect.poll(async () => {
        const act = await page.locator('#register_data').getAttribute('data-act').catch(() => null);
        const label = (await page.locator('#register_data_text').textContent().catch(() => ''))?.trim();
        return act === 'payment' || label === 'Confirm & Submit';
    }, {
        message: 'Preview was not accepted: #register_data never became "Confirm & Submit"',
        timeout: 30000,
    }).toBe(true);
    await page.locator('#register_data').click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }


    // ── Payment page assertions ──

    await expect(
        page.getByRole('heading', { name: 'Pay Application Processing Fee' })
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
test.describe('Evisa Egypt contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'evisa-egypt');
        expect(result.status, result.reason || 'Evisa Egypt Contact Us submission failed').toBe('PASS');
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
// // Run alone with: npx playwright test evisa-egypt --grep "Watch Page"
// test.describe('Watch Page', () => {
//   test.describe.configure({ retries: 0 });
// 
//   test('posts one comment on the video watch page', async ({ page }) => {
//     const { submitWatchPageComment } = await import('../../utils/watchPage');
//     const result = await submitWatchPageComment(page, 'evisa-egypt');
//     expect(result.status, result.reason || 'Egypt ETA watch page comment failed').toBe('PASS');
//   });
// });
