import { test, expect, capturescreenshot, verifyDirectUrls } from '../../utils/baseTest';
import {
    getArrivalDate,
    getDateOfBirth,
    getPassportExpiryDate,
} from '../../utils/date';
import fs from 'fs';
import path from 'path';
import {
    clickIfVisible,
    continueToPayment,
    dismissDatePicker,
    fillIfPresent,
    listUploadSections,
    pickOption,
    readOrderId,
    repairNamedFields,
    selectDateParts,
    sweepEmptyRequiredFields,
    uploadWithProof,
    TEST_EMAIL,
    TEST_PHONE,
} from '../../utils/portalForm';

// ── Portal facts, in one place ───────────────────────────────────────
// Verified without a browser (curl + the pages' own JS), 2026-11-30:
//   /application/         200  entry; #name + #email_id + #phn_num + #nationality_gen + #chk
//   /application-status/  200  #application_id_status + #passport_no_status + #chk,
//                              button#check_status_btn[name=check_status]
//   /complete-partially/  200  #temporary_application_id + #chk,
//                              button#complete_partially_btn[name=complete_partially_filled]
//   /visa-status/, /track-application/, /check-application-status/, /status/  -> 404
// Stages: /application/?a=edit&o=<b64>, /document-upload/<b64>/, /visa-payment/<b64>
// NATIONALITY: India = 30 in this page's list (the old spec sent 78 = Costa Rica).
const PORTAL = 'https://visa-armenia.info';
const LOOKUP_URLS = [`${PORTAL}/application-status/`, `${PORTAL}/complete-partially/`];
const NATIONALITY_VALUE = '30';
const NATIONALITY_LABEL = /^india$/i;
const PASSPORT = '111'; // the exact value typed into #pass_no_0 below

test('visa-armenia.info — Armenia Visa Application', async ({ page, waitForCaptcha, getUploadFile }) => {
    test.setTimeout(300_000);

    // ── Captcha listener before nav ──
    const captchaPromise = waitForCaptcha(page);

    const response = await page.goto(`${PORTAL}/application/`);
    expect(response?.status()).toBe(200);
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }


    // ── General details ──

    await page.locator('#name').fill('Rupesh');
    await page.locator('#email_id').fill(TEST_EMAIL);

    const countryBox = page.getByRole('combobox', { name: 'Selected country' });
    await countryBox.click().catch(() => {});
    if (!(await page.getByRole('combobox', { name: 'Search' }).isVisible().catch(() => false))) {
        await countryBox.locator('div').nth(1).click().catch(() => {});
    }
    await page.getByRole('combobox', { name: 'Search' }).fill('india');
    await page.getByRole('option', { name: 'India +' }).first().click();
    await page.getByRole('textbox', { name: /phone/i }).fill(TEST_PHONE);

    await page.locator('#nationality_gen').selectOption(NATIONALITY_VALUE);

    await selectDateParts(page, 'arrival', getArrivalDate());

    const captcha = await captchaPromise;
    console.log('Decoded CAPTCHA:', captcha);
    await page.locator('#chk').fill(captcha);

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '01-registration-filled');
    await page.getByRole('button', { name: 'Register' }).click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    // The applicant block is rendered from /api/ after Register; wait for the field itself.
    await page.locator('#givenname_0, #pass_no_0').first().waitFor({ state: 'visible', timeout: 30_000 });


    // ── Applicant details ──

    if (!(await fillIfPresent(page, '#givenname_0', 'testing'))) {
        await page.getByRole('textbox', { name: /given\/first name|name as per passport/i }).first().fill('Rupesh').catch(() => {});
    }
    if (!(await fillIfPresent(page, '#surname_0', 'testing'))) {
        await page.getByRole('textbox', { name: /surname|last name/i }).first().fill('testing').catch(() => {});
    }

    await page.locator('#pass_no_0').fill(PASSPORT);

    await selectDateParts(page, 'dob_0', getDateOfBirth());
    await selectDateParts(page, 'pass_exp_0', getPassportExpiryDate());

    // Address / reference fields are rendered from /api/; filled only when present.
    await fillIfPresent(page, '#address_0', 'testing');
    await fillIfPresent(page, '#ref_add_in_0', 'testing');
    await fillIfPresent(page, '#ref_phone_in_0', 'testing');

    await pickOption(page, '#gender_0', /^male$/i);
    await pickOption(page, '#nationality_0', NATIONALITY_LABEL);
    await pickOption(page, '#country_of_birth_0', NATIONALITY_LABEL);
    await pickOption(page, '#occupation_0');
    await pickOption(page, '#marital_status_0', /single|unmarried|never/i);
    await pickOption(page, '#visa_type_0', /tourist|holiday|single|short/i);


    // ── Lookup helper ──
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

    const verifyWithRetry = async (stage: 'preview' | 'document-upload' | 'payment') => {
        let lastError = '';
        for (let attempt = 1; attempt <= 3; attempt++) {
            try {
                await checkStage(stage);
                return;
            } catch (err) {
                lastError = (err as Error).message || String(err);
                if (!/landed on unknown|did not resolve/i.test(lastError)) throw err;
                console.log(`Lookup retry ${attempt}/3 for ${stage}: ${lastError}`);
                await page.waitForTimeout(20_000);
            }
        }
        throw new Error(lastError);
    };


    // ── Submit & Preview ──

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '02-application-detail-filled');
    await sweepEmptyRequiredFields(page, PASSPORT);
    await dismissDatePicker(page);

    const submitPreview = async () => {
        if (await clickIfVisible(page, '#register_data')) return;
        await page.getByRole('button', { name: /Submit & Preview|Confirm & Submit/ }).click();
    };

    let previewReached = false;
    for (let attempt = 1; attempt <= 3 && !previewReached; attempt++) {
        await submitPreview();
        try {
            await page.waitForLoadState('networkidle', { timeout: 5000 });
        } catch {
            console.log('Network never went idle, continuing anyway');
        }
        orderId = await readOrderId(page);
        previewReached = orderId !== '';
        if (previewReached) break;
        const named = await repairNamedFields(page, PASSPORT, '0');
        if (!named) await sweepEmptyRequiredFields(page, PASSPORT);
        await dismissDatePicker(page);
    }

    await capturescreenshot(page, '03-preview-page');
    expect(
        previewReached,
        'Submit & Preview was rejected: the portal never showed #order_id_p (no Order ID, so no lookup may run)'
    ).toBe(true);

    await page.waitForTimeout(3000);
    await verifyWithRetry('preview');


    // ── Confirm & Submit -> document page ──

    await page.getByRole('button', { name: /Confirm & Submit|Submit & Preview/ }).click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }
    await expect(page.locator('[id^="passport_form_"]').first()).toBeVisible({ timeout: 30_000 });

    // The portal refuses to move while any #<name>_uplod_<id> is still 0, so every rendered
    // slot is discovered and proven rather than assumed.
    const preferred = path.resolve(process.cwd(), 'tests', 'assets', '10kb.jpg');
    const uploadFile = fs.existsSync(preferred) ? preferred : getUploadFile();
    const sections = await listUploadSections(page);
    expect(sections.length, 'The document page rendered no upload sections').toBeGreaterThan(0);

    let proven = 0;
    for (const section of sections) {
        if (await uploadWithProof(page, section, uploadFile)) proven++;
    }
    console.log(`Uploads proven: ${proven}/${sections.length} (${sections.join(', ')})`);
    expect(proven, `${sections.length - proven} document slot(s) were not accepted by the portal`).toBe(
        sections.length
    );

    await capturescreenshot(page, '06-document-uploaded');
    await verifyWithRetry('document-upload');


    // ── Save & Continue -> payment ──

    const documentUrl = `${PORTAL}/document-upload/${Buffer.from(orderId).toString('base64')}/`;
    const onPayment = await continueToPayment(page, documentUrl);
    expect(onPayment, 'Save & Continue never reached the payment page').toBe(true);

    await capturescreenshot(page, '09-payment-page');
    await verifyWithRetry('payment');

    await expect(page.getByText(TEST_EMAIL)).toBeVisible();

    console.log(
        `\n================ PAYMENT PAGE URL ================\n` +
        `${page.url()}\n` +
        `====================================================\n`
    );
});

// =====================================
// SECTION: Contact Us
// =====================================
test.describe('Visa Armenia contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'visa-armenia');
        expect(result.status, result.reason || 'Visa Armenia Contact Us submission failed').toBe('PASS');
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
// // Run alone with: npx playwright test visa-armenia --grep "Watch Page"
// test.describe('Watch Page', () => {
//   test.describe.configure({ retries: 0 });
// 
//   test('posts one comment on the video watch page', async ({ page }) => {
//     const { submitWatchPageComment } = await import('../../utils/watchPage');
//     const result = await submitWatchPageComment(page, 'visa-armenia');
//     expect(result.status, result.reason || 'Armenia E-Visa watch page comment failed').toBe('PASS');
//   });
// });
