import { test, expect, capturescreenshot, verifyDirectUrls } from '../../utils/baseTest';
import {
    getArrivalDate,
    getDepartureDate,
    getDateOfBirth,
    getPassportIssueDate,
    getPassportExpiryDate,
} from '../../utils/date';
import {
    clickIfVisible,
    continueToPayment,
    fillIfPresent,
    listUploadSections,
    pickOption,
    readOrderId,
    repairNamedFields,
    sweepEmptyRequiredFields,
    uploadWithProof,
    TEST_EMAIL,
} from '../../utils/portalForm';

// ── Portal facts, in one place ───────────────────────────────────────
// Verified without a browser (curl + the pages' own JS), 2026-11-30:
//   /application/          200  entry; Register -> applicant block -> /document-upload/<b64>/
//   /application-status/   200  #application_id_status + #passport_no_status + #chk,
//                               button[name=check_status] (no id) -> visastatus()
//   /ongoing-application/  200  #temporary_application_id + #chk,
//                               button[name=complete_partially_filled] (no id); this is the
//                               portal's own "Complete Partially Filled" page, linked from
//                               /application/. /complete-partially/ is a 404 here.
//   /visa-status/, /track-application/, /complete-application/,
//   /complete-ongoing-application/, /check-status/  -> 404
// NATIONALITY: the live #nationality_gen ships an eligible-nationality list of 101 entries
// and India is NOT on it. This spec applies as Kenya (133).
const PORTAL = 'https://thai-evisa.info';
const LOOKUP_URLS = [`${PORTAL}/application-status/`, `${PORTAL}/ongoing-application/`];
const NATIONALITY_VALUE = '133';
const NATIONALITY_LABEL = /kenya/i;
const PASSPORT = '111'; // the exact value typed into #pass_no_0 below

test('thai-evisa.info — Thailand Visa Application', async ({ page, waitForCaptcha, getUploadFile }) => {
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

    await page.getByRole('combobox', { name: 'Selected country' }).click();
    await page.getByRole('combobox', { name: 'Search' }).fill('india');
    await page.getByRole('option', { name: 'India +' }).first().click();
    await page.getByRole('textbox', { name: /phone/i }).fill('98765 43214');

    await page.locator('#nationality_gen').selectOption(NATIONALITY_VALUE);

    const arrival = getArrivalDate();
    await page.locator('#yr_arrival').selectOption(arrival.year);
    await page.locator('#mon_arrival').selectOption(arrival.month);
    await page.locator('#day_arrival').selectOption(arrival.day);

    const departure = getDepartureDate();
    await page.locator('#yr_departure').selectOption(departure.year);
    await page.locator('#mon_departure').selectOption(departure.month);
    await page.locator('#day_departure').selectOption(departure.day);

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

    await page.getByRole('textbox', { name: 'Name as per Passport', exact: true }).waitFor();


    // ── Applicant details ──

    await page.getByRole('textbox', { name: 'Name as per Passport', exact: true }).fill('Rupesh');
    const surname = page.getByRole('textbox', { name: 'Surname as per Passport' });
    if (await surname.count().catch(() => 0)) await surname.fill('testing');

    await page.locator('#pass_no_0').fill(PASSPORT);

    const dob = getDateOfBirth();
    await page.locator('#yr_dob_0').selectOption(dob.year);
    await page.locator('#mon_dob_0').selectOption(dob.month);
    await page.locator('#day_dob_0').selectOption(dob.day).catch(() => {});

    const passIssue = getPassportIssueDate();
    await page.locator('#yr_pass_issue_0').selectOption(passIssue.year).catch(() => {});
    await page.locator('#mon_pass_issue_0').selectOption(passIssue.month).catch(() => {});
    await page.locator('#day_pass_issue_0').selectOption(passIssue.day).catch(() => {});

    const passExp = getPassportExpiryDate();
    await page.locator('#yr_pass_exp_0').selectOption(passExp.year);
    await page.locator('#mon_pass_exp_0').selectOption(passExp.month);
    await page.locator('#day_pass_exp_0').selectOption(passExp.day).catch(() => {});

    // Selects are rendered from /api/ after Register: chosen by label, never by a number
    // copied from a sibling portal.
    await pickOption(page, '#gender_0', /^male$/i);
    await pickOption(page, '#nationality_0', NATIONALITY_LABEL);
    await pickOption(page, '#country_of_birth_0', NATIONALITY_LABEL);
    await pickOption(page, '#occupation_0');
    await pickOption(page, '#marital_status_0', /single|unmarried|never/i);
    await pickOption(page, '#edu_qualification_0', /graduate|degree/i);
    await pickOption(page, '#visa_type_0', /tourist|holiday|single|short/i);
    await pickOption(page, '#travel_document_0', /ordinary|passport/i);
    await pickOption(page, '#purpose_of_visit_0', /tourism|holiday|visit/i);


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

    // This portal renders SEVEN document slots (passport, photo, travel_itinerary, hotel_booking,
    // funds, tin_certificate, visit_confirming) and final_submit() refuses to move while any
    // #<name>_uplod_<id> is still 0 — which is why a two-slot upload looked like a dead button.
    const uploadFile = getUploadFile();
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
test.describe('Thailand Evisa contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'thai-evisa');
        expect(result.status, result.reason || 'Thailand Evisa Contact Us submission failed').toBe('PASS');
    });
});
