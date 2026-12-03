import { test, expect, capturescreenshot, verifyDirectUrls, extractOrderId } from '../../utils/baseTest';
import {
    getArrivalDate,
    getDepartureDate,
    getDateOfBirth,
    getPassportIssueDate,
    getPassportExpiryDate,
} from '../../utils/date';
import { waitForUploadApi } from '../../utils/apiUpload';
import fs from 'fs';
import path from 'path';

// ── Portal facts, in one place ───────────────────────────────────────
const PORTAL = 'https://esta-online.it.com';
// /visa-status/ is a 404 on this portal. The two live lookup pages, both linked from
// /apply-now/ and checked without a browser (HTTP 200, forms present):
//   /track-application/   -> application_id_status + passport_no_status + #chk (check_status)
//   /complete-partially/  -> temporary_application_id + #chk (complete_partially_filled)
// Both redirect to /apply-now/?a=edit&o=…, /document-upload/<b64>/ and /visa-payment/<b64>.
const LOOKUP_URLS = [
    `${PORTAL}/track-application/`,
    `${PORTAL}/complete-partially/`,
];
const PASSPORT = '111'; // the exact value typed into the application below

test('esta-online.it.com — ESTA Online Application', async ({ page, waitForCaptcha, getUploadFile }) => {
    // Three lookups plus a Save & Continue retry loop do not fit the 120s global budget.
    test.setTimeout(300_000);

    // =====================================
    // SET UP CAPTCHA LISTENER BEFORE NAV
    // =====================================

    const captchaPromise = waitForCaptcha(page);


    // =====================================
    // NAVIGATE
    // =====================================

    const response = await page.goto(`${PORTAL}/apply-now/`);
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
        .fill('india');
    await page.getByRole('option', { name: 'India +' })
        .click();

    await page.getByRole('textbox', { name: 'phone' })
        .fill('87945 61239');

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

    await page.locator('#nationality_gen')
        .selectOption('126');


    // =====================================
    // CAPTCHA
    // =====================================

    const captcha = await captchaPromise;
    console.log('Decoded CAPTCHA:', captcha);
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
    // APPLICANT DETAILS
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
    await page.locator('#day_dob_0')
        .selectOption(dob.day);

    const passIssue = getPassportIssueDate();
    await page.locator('#yr_pass_issue_0')
        .selectOption(passIssue.year);
    await page.locator('#mon_pass_issue_0')
        .selectOption(passIssue.month);
    await page.locator('#day_pass_issue_0')
        .selectOption(passIssue.day);

    const passExp = getPassportExpiryDate();
    await page.locator('#yr_pass_exp_0')
        .selectOption(passExp.year);
    await page.locator('#mon_pass_exp_0')
        .selectOption(passExp.month);
    await page.locator('#day_pass_exp_0')
        .selectOption(passExp.day);

    await page.locator('#pass_no_0')
        .fill(PASSPORT);
    await page.locator('#city_of_birth_0')
        .fill('testing');
    await page.locator('#address_0')
        .fill('testing');
    await page.locator('#city_0')
        .fill('testing');
    await page.locator('#state_0')
        .fill('testing');
    await page.locator('#occupation_0')
        .selectOption('MEDIA');

    await page.locator('#employer_name_0')
        .fill('testing');
    await page.locator('#emp_address_0')
        .fill('testing');
    await page.locator('#emp_phone_0')
        .fill('testing');
    await page.locator('#father_name_0')
        .fill('testing');
    await page.locator('#mother_name_0')
        .fill('testing');
    await page.locator('#accomodation_address_0')
        .fill('testing');
    await page.locator('#accommodation_city_0')
        .fill('testing');
    await page.locator('#accommodation_state_0')
        .fill('testing');
    await page.locator('#emergency_givenname_0')
        .fill('testing');
    await page.locator('#emergency_phone_0')
        .fill('testing');
    await page.locator('#emergency_email_0')
        .fill('dm443790@gmail.com');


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

    // =====================================
    // PREVIEW
    // =====================================

    await page.getByRole('button', { name: 'Next' })
        .click();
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

    await page.getByRole('button', { name: 'Submit & Preview' })
        .click();


    // =====================================
    // UPLOAD FILES (API VERIFICATION)
    // =====================================

    // Wait for document form state to attach
    await expect(page.locator('[id^="passport_form_"]'))
        .toBeVisible({ timeout: 15000 });

    // Order matters on this portal family: the 1.8 KB placeholder PNG is refused by the
    // upload endpoint, so the real JPEG is tried first.
    const uploadCandidates = [
        path.resolve(process.cwd(), 'tests', 'assets', '10kb.jpg'),
        path.resolve(__dirname, '..', '..', 'tests', 'assets', '10kb.jpg'),
        getUploadFile(),
    ];
    const uploadFile = uploadCandidates.find(candidate => candidate && fs.existsSync(candidate));
    if (!uploadFile) {
        throw new Error(`No upload file found. Checked: ${uploadCandidates.join(', ')}`);
    }

    // The portal renders bare document inputs (id="passport_<applicationId>" / "photo_<id>")
    // instead of the old passport_form_* containers - match either shape.
    const passportContainer = page
        .locator('[id^="passport_form_"], input[name="passport"][type="file"]')
        .first();
    const photoContainer = page
        .locator('[id^="photo_form_"], input[name="photo"][type="file"]')
        .first();

    // Helper function to upload ONE slot and prove it was accepted.
    // The API event alone is not proof: this portal answers the upload request even when it
    // refuses the image, leaving the slot empty and failing Save & Continue with "Please
    // upload a file!". So the slot's own filled state (`.file-info`, shown only on success)
    // is what is awaited, with one re-upload.
    async function uploadWithApiVerification(containerLocator: any, uploadFilePath: string, apiAction: string) {
        // The locator may be the container OR the file input itself
        const nestedInput = containerLocator.locator('input[type="file"]');
        const fileInput =
            (await nestedInput.count().catch(() => 0)) > 0 ? nestedInput.first() : containerLocator;

        // Wait for file input to be attached
        await fileInput.waitFor({ state: 'attached', timeout: 10000 });

        const name = await fileInput.getAttribute('name');
        const src = await fileInput.getAttribute('data-src');
        const slotInfo = page.locator(`#${name}_form_${src} .file-info`);

        for (let attempt = 1; attempt <= 2; attempt++) {
            const apiPromise = waitForUploadApi(page, [apiAction], 15000).catch(() => null);
            await fileInput.setInputFiles(uploadFilePath);
            await apiPromise;

            const filled = await slotInfo
                .first()
                .waitFor({ state: 'visible', timeout: 20000 })
                .then(() => true)
                .catch(() => false);

            if (filled) {
                // The page's own submit-time validation reads the hidden #{name}_uplod_<id>
                // flag, so that — not the thumbnail — is the proof the document was stored.
                const flagged = await page
                    .locator(`#${name}_uplod_${src}`)
                    .first()
                    .evaluate((el: any) => (el as HTMLInputElement).value)
                    .catch(() => '');
                if (flagged === '1') {
                    console.log(`[VERIFIED] Uploaded ${name} (slot filled, ${name}_uplod = 1)`);
                    return;
                }
                console.log(`[retry] ${name} thumbnail shown but ${name}_uplod = "${flagged}"`);
                continue;
            }
            console.log(`[retry] ${name} slot still empty after upload attempt ${attempt}`);
        }

        throw new Error(`Document slot "${name}" never accepted ${uploadFilePath}`);
    }

    // Upload Passport Bio Page
    if (await passportContainer.count() > 0) {
        await uploadWithApiVerification(passportContainer, uploadFile, 'upload_temp');
        await page.waitForTimeout(1000);
    }

    // Upload Applicant Photo
    if (await photoContainer.count() > 0) {
        await uploadWithApiVerification(photoContainer, uploadFile, 'upload_temp');
        await page.waitForTimeout(1000);
    }

    try {
        await page.waitForLoadState('networkidle', { timeout: 15000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }
    
    // =====================================
    // SAVE & CONTINUE
    // =====================================

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '06-document-uploaded');

    // =========================================================================
    // DIRECT URL VERIFICATION: DOCUMENT UPLOAD STAGE (while still on this page)
    // =========================================================================
    await checkStage('document-upload');

    // Save & Continue is answered in one of two ways here: a straight redirect through a
    // "Please note down your Temporary Order ID" interstitial, or a modal whose OK
    // (input[name="temporary_save"]) is what actually commits the documents. Neither is
    // assumed — the payment heading decides, with the doc page reopened on a retry.
    const saveContinue = page.getByRole('button', { name: 'Save & Continue' });
    const paymentHeading = page.getByRole('heading', { name: /Pay Application Processing/ });
    const modalOk = page.locator('#temporary_popup input[name="temporary_save"], input[name="temporary_save"]');
    const docPageUrl = `${PORTAL}/document-upload/${Buffer.from(orderId).toString('base64')}/`;

    let onPaymentPage = false;
    for (let attempt = 1; attempt <= 3 && !onPaymentPage; attempt++) {
        if (attempt > 1) {
            console.log(`[retry] Save & Continue attempt ${attempt}: reopening ${docPageUrl}`);
            const reopenResponse = await page.goto(docPageUrl, { waitUntil: 'domcontentloaded' }).catch(() => null);
            if (reopenResponse) expect(reopenResponse.status()).toBe(200);
            await page.waitForTimeout(2500);
        }
        await saveContinue.first().click({ timeout: 15000 }).catch(err => console.log(`[retry] click failed: ${err.message}`));
        await page.waitForTimeout(2500);
        if (await modalOk.first().isVisible().catch(() => false)) {
            await modalOk.first().click({ force: true }).catch(() => {});
        }
        onPaymentPage = await paymentHeading
            .waitFor({ state: 'visible', timeout: 30000 })
            .then(() => true)
            .catch(() => false);
    }

    if (!onPaymentPage) {
        await capturescreenshot(page, 'doc-continue-failed');
        const msgs = await page
            .locator('[role="alert"], .alert, .invalid-feedback, .text-danger')
            .allTextContents()
            .catch(() => [] as string[]);
        throw new Error(
            `Save & Continue never reached the payment page (url: ${page.url()}). Page said: ${msgs.map(m => m.trim()).filter(Boolean).join(' | ') || '(nothing)'}`
        );
    }


    // =====================================
    // PAYMENT
    // =====================================

    await expect(
        page.getByRole('heading', { name: /Pay Application Processing/ })
    ).toBeVisible({ timeout: 30000 });

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '09-payment-page');

    // =========================================================================
    // DIRECT URL VERIFICATION - PAYMENT STAGE
    // =========================================================================
    await checkStage('payment');

    await expect(
        page.getByText('dm443790@gmail.com')
    ).toBeVisible();

    console.log(
        `\n================ PAYMENT PAGE URL ================\n` +
        `${page.url()}\n` +
        `====================================================\n`
    );

});

// =====================================
// SECTION: Contact Us
// =====================================
test.describe('Esta Online contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'esta-online');
        expect(result.status, result.reason || 'Esta Online Contact Us submission failed').toBe('PASS');
    });
});
