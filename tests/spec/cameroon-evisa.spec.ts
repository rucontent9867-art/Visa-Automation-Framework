import { test, expect, getUploadFile, capturescreenshot, verifyDirectUrls, extractOrderId } from '../../utils/baseTest';
import {
    getArrivalDate,
    getDateOfBirth,
    getPassportExpiryDate
} from '../../utils/date';

// ── Portal facts, in one place ───────────────────────────────────────
const PORTAL = 'https://visit-cameroon.info';
// /visa-status/ and /complete-partially/ are 404s on this portal. The two live lookup
// pages, both linked from the portal itself and checked without a browser (HTTP 200):
//   /application-status/  -> application_id_status + passport_no_status + #chk (check_status)
//   /complete-ongoing/    -> temporary_application_id + #chk (complete_partially_filled)
const LOOKUP_URLS = [
    `${PORTAL}/application-status/`,
    `${PORTAL}/complete-ongoing/`,
];
const PASSPORT = '111'; // the exact value typed into the application below

// The lookups submit through the portal's own buttons. The shared verifier's text-based
// selectors (`button:has-text("Status")`) match the status page's FAQ accordion button, which
// sits earlier in the DOM and opens a question instead of running the lookup — so the form
// was never submitted. These ids are the real controls, one per page.
const SUBMIT_BUTTONS = '#check_status_btn, #complete_btn';

test('visit-cameroon.info — Cameroon Visa Application', async ({ page, waitForCaptcha }) => {
    // The flow plus two lookup pages per checkpoint runs past the config's 120 s default: on
    // the 2026-11-30 re-run the payment-stage lookup was still on the form when the global
    // timeout fired, which closed the page mid-submit ("Target page, context or browser has
    // been closed") and reported the lookup as failed even though the flow itself was fine.
    test.setTimeout(300_000);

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

    await page.locator('#name')
        .fill('Rupesh');

    await page.locator('#email_id')
        .fill('dm443790@gmail.com');

    await page.getByRole('textbox', { name: 'Your Working Contact/WhatsApp' })
        .click();
    await page.getByRole('combobox', { name: 'Selected country' })
        .click();
    await page.getByRole('combobox', { name: 'Search' })
        .fill('india');
    await page.getByRole('option', { name: 'India +' })
        .click();
    await page.getByRole('textbox', { name: 'Your Working Contact/WhatsApp' })
        .click();
    await page.getByRole('textbox', { name: 'Your Working Contact/WhatsApp' })
        .fill('9876543210');

    const arrival = getArrivalDate();
    await page.locator('#yr_arrival')
        .selectOption(arrival.year);
    await page.locator('#mon_arrival')
        .selectOption(arrival.month);
    await page.locator('#day_arrival')
        .selectOption(arrival.day);

    await page.locator('#nationality_gen')
        .selectOption('42');

    await page.locator('#chk')
        .click();


    // =====================================
    // CAPTCHA
    // =====================================

    const captcha = await captchaPromise;
    await page.locator('#chk')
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

    const expiry = getPassportExpiryDate();
    await page.locator('#yr_pass_exp_0')
        .selectOption(expiry.year);
    await page.locator('#mon_pass_exp_0')
        .selectOption(expiry.month);

    await page.locator('#pass_no_0')
        .fill(PASSPORT);

    await page.locator('#occupation_0')
        .selectOption('CHARITY-SOCIAL WORKER');

    await page.locator('#not_above_house_no_0')
        .fill('testing');

    await page.locator('#purpose_of_visit_0')
        .selectOption('Mission');


    // =========================================================================
    // STAGE-AWARE LOOKUP HELPER
    // =========================================================================
    let orderId = '';

    // Two checkpoints only. `/document-upload/<b64>/` is guarded by "Verify Order Access" for
    // any visit that does not come from the flow (the page hides its uploads behind that gate),
    // so a lookup landing there cannot be told apart from the gate. The documents are walked in
    // the flow below and proven by the page's own `<name>_uplod_<applicantId>` flags instead
    // (the "✓ Uploaded" badge this generation ships is dead code: its container never renders).
    const checkStage = async (stage: 'preview' | 'payment') => {
        expect(orderId, `Order ID missing before the ${stage} checkpoint`).not.toBe('');
        const { results } = await verifyDirectUrls(page, {
            orderId,
            passportNumber: PASSPORT,
            stageName: stage,
            urls: LOOKUP_URLS,
            customSelectors: { submitBtn: SUBMIT_BUTTONS },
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

    // The document page (reached only from the flow) renders one slot per document, id
    // `<name>_<applicantId>`, and keeps the page's own accepted-upload flag in
    // `<name>_uplod_<applicantId>`: '1' only after the server answered SUCCESS (§11.12).
    await page.locator('input[type="file"][id^="passport_"]').first()
        .waitFor({ state: 'attached', timeout: 30000 });
    const uploadSections = [
        'passport',
        'round_ticket',
        'vaccine_certificate',
        'hotel_booking',
        'funds',
        'business_invitation'
    ];

    for (const section of uploadSections) {
        await page.locator(`input[type="file"][id^="${section}_"]`)
            .first()
            .setInputFiles(uploadFile);
        await expect
            .poll(
                async () => {
                    const flag = page.locator(`input[type="hidden"][id^="${section}_uplod_"]`).first();
                    return (await flag.count()) ? await flag.inputValue() : '';
                },
                { timeout: 60000, message: `${section} upload was not accepted by the portal` }
            )
            .toBe('1');
    }


    // =====================================
    // PAYMENT
    // =====================================

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '06-document-uploaded');

    await page.getByRole('button', { name: 'Save & Continue' })
        .click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    await expect(
        page.getByRole('heading', { name: 'Pay Application Processing Fee' })
    ).toBeVisible();

    // =========================================================================
    // DIRECT URL VERIFICATION - STAGE 3: PAYMENT STAGE
    // =========================================================================
    await checkStage('payment');

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '09-payment-page');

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
test.describe('Cameroon Visa contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'cameroon-visa');
        expect(result.status, result.reason || 'Cameroon Visa Contact Us submission failed').toBe('PASS');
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
// // Run alone with: npx playwright test cameroon-evisa --grep "Watch Page"
// test.describe('Watch Page', () => {
//   test.describe.configure({ retries: 0 });
// 
//   test('posts one comment on the video watch page', async ({ page }) => {
//     const { submitWatchPageComment } = await import('../../utils/watchPage');
//     const result = await submitWatchPageComment(page, 'cameroon-evisa');
//     expect(result.status, result.reason || 'Cameroon E-Visa watch page comment failed').toBe('PASS');
//   });
// });
