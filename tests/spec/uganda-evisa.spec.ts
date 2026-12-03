/**
 * Uganda Visa Application - E2E Test
 */

import { test, expect, capturescreenshot, verifyDirectUrls } from '../../utils/baseTest';
import {
    getArrivalDate,
    getDepartureDate,
    getDateOfBirth,
    getPassportIssueDate,
    getPassportExpiryDate,
} from '../../utils/date';
import fs from 'fs';
import path from 'path';
import { continueToPayment } from '../../utils/portalForm';

// ── Portal facts, one place ───────────────────────────────────────────
const PORTAL = 'https://uganda-evisa.com';
const LOOKUP_URLS = [
    `${PORTAL}/track-application/`,
    `${PORTAL}/complete-partially/`,
];
const PASSPORT = '111';

test('uganda-evisa.com — Uganda Visa Application', async ({ page, waitForCaptcha, getUploadFile }) => {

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
        .fill('78945 61239');

    await page.locator('#nationality_gen')
        .selectOption('45');


    // ── Date fields ──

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


    // ── Fill captcha ──

    const captchaText = await captchaPromise;
    console.log('Decoded CAPTCHA:', captchaText);

    await page.getByRole('textbox', { name: 'Captcha' })
        .fill(captchaText);


    // ── Register ──

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '01-registration-filled');
    await page.getByRole('button', { name: 'Register' })
        .click();

    await page.getByRole('textbox', {
        name: 'Name as per Passport',
        exact: true
    }).waitFor();


    // ── Applicant details ──

    await page.getByRole('textbox', {
        name: 'Name as per Passport',
        exact: true
    }).fill('Rupesh');

    const dob = getDateOfBirth();
    await page.locator('#yr_dob_0')
        .selectOption(dob.year);
    await page.locator('#mon_dob_0')
        .selectOption(dob.month);
    await page.locator('#day_dob_0')
        .selectOption(dob.day);

    await page.getByRole('textbox', { name: 'Surname as per Passport' })
        .fill('testing');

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

    await page.locator('#address_0')
        .fill('testing');

    await page.locator('#accomodation_0')
        .fill('testing');

    await page.getByRole('button', { name: 'Next' })
        .click();


    // ── Travel History ──

    await page.locator('#year_visited_cn_10_0')
        .fill('testing');


    // ── Submit & Preview ──

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '02-application-detail-filled');
    await page.getByRole('button', { name: 'Submit & Preview' })
        .click();

    await expect(page.locator('#order_id_p')).toBeVisible({ timeout: 30000 });

    // ── Order ID captured once ──

    const orderId =
        (await page.locator('#order_id_spn').textContent())?.trim()
        || (await page.locator('#or').inputValue()).trim()
        || '';
    expect(orderId, 'Portal did not show an Order ID — stopping before any lookup').not.toBe('');

    // ── One helper enforces the stage rule ──

    const checkStage = async (stage: 'preview' | 'document-upload' | 'payment') => {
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

    // =======================================================================
    // CHECKPOINT: preview
    // =======================================================================
    await capturescreenshot(page, '03-preview-page');
    await checkStage('preview');


    // ── Confirm & Submit ──

    await page.getByRole('button', { name: 'Confirm & Submit' })
        .click();


    // ── Wait for dynamic upload page to load ──

    await expect(page.locator('[id^="passport_form_"]'))
        .toBeVisible({ timeout: 15000 });


    // ── Resolve upload file path ──

    const uploadFilePath = getUploadFile();

    if (!fs.existsSync(uploadFilePath)) {
        throw new Error(`No upload file found at ${uploadFilePath}`);
    }

    const uploadFileName = path.basename(uploadFilePath);


    // ── Upload files with validation ──

    // Hotel Booking is mandatory on this portal: leaving it empty blocks Save & Continue with
    // "Please upload a file!" even when the verification checkbox is ticked.
    const uploadSections = [
        'passport_form_',
        'photo_form_',
        'round_ticket_form_',
        'hotel_booking_form_'
    ];

    // Authoritative upload proof: the hidden #<name>_uplod_<appId> flag. The portal's own
    // final_submit(1) reads exactly that flag and, on a 0, paints "Please upload a file!" in
    // #<name>_error_ and returns before navigating. Run 15's failure DOM shows that red error
    // under Hotel Booking even though the section had displayed its "Uploaded" glyph, so the
    // glyph alone is not proof.
    const flagFor = (prefix: string) =>
        page.locator(`input[id^="${prefix.replace(/_form_$/, '')}_uplod_"]`).first();
    const isFlagged = async (prefix: string) =>
        (await flagFor(prefix).inputValue().catch(() => '0')).trim() === '1';

    const uploadOneDocument = async (prefix: string) => {
        const sectionLocator = page.locator(`[id^="${prefix}"]`).first();
        const fileInput = sectionLocator.locator('input[type="file"]').first();
        await fileInput.waitFor({ state: 'attached', timeout: 20000 });

        for (let attempt = 1; attempt <= 3; attempt++) {
            if (await isFlagged(prefix)) return;
            // The upload widget only accepts a file after its drop zone is clicked.
            await sectionLocator.getByText('Drag & drop your file').click().catch(() => {});
            await fileInput.setInputFiles(uploadFilePath);
            const deadline = Date.now() + 20000;
            while (Date.now() < deadline) {
                if (await isFlagged(prefix)) {
                    console.log(`Uploaded: ${prefix.replace(/_/g, ' ')} (${uploadFileName})`);
                    return;
                }
                await page.waitForTimeout(1000);
            }
            console.log(`[uganda] ${prefix} flag stayed 0 after attempt ${attempt} - retrying`);
        }

        await expect(
            await isFlagged(prefix),
            `The portal never accepted the ${prefix} upload with ${uploadFileName} (the flag final_submit checks)`
        ).toBe(true);
    };

    // A re-rendered panel can silently drop an upload back to 0, and the document-upload
    // lookups reload the page, so every flag is re-proven immediately before submitting.
    const ensureUploads = async () => {
        for (const section of uploadSections) {
            for (let round = 0; round < 2 && !(await isFlagged(section)); round++) {
                await page.waitForTimeout(1500);
                if (!(await isFlagged(section))) await uploadOneDocument(section);
            }
            await expect(
                await isFlagged(section),
                `#${section.replace(/_form_$/, '')}_uplod_ is still 0 before Save & Continue, so final_submit will refuse to move`
            ).toBe(true);
        }
    };

    // final_submit(1) also returns early while #varified ("I have verified that all the
    // documents are uploaded") is unticked - it only focuses the box and turns the label red,
    // so Save & Continue looks like a dead button.
    const markVerified = async () => {
        const box = page.locator('#varified').first();
        if (!(await box.count().catch(() => 0))) {
            console.log('[uganda] #varified is not rendered on this page - relying on the upload flags');
            return;
        }
        if (await box.isChecked().catch(() => false)) return;
        await box
            .check({ force: true })
            .catch(async () => box.click({ force: true, timeout: 10000 }).catch(() => {}));
        if (!(await box.isChecked().catch(() => false))) {
            console.log('[uganda] #varified is still unticked - final_submit will refuse to navigate');
        }
    };

    for (const section of uploadSections) {
        await uploadOneDocument(section);
    }

    await ensureUploads();
    await markVerified();


    // =======================================================================
    // CHECKPOINT: document-upload
    // =======================================================================
    await capturescreenshot(page, '06-document-uploaded');
    await checkStage('document-upload');


    // ── Save & Continue ──

    // The button only navigates on an AJAX SUCCESS from /api/ (transfer_to_main), otherwise it
    // alerts and stays put, so the stage is proven by URL/heading and the page is reopened and
    // pressed again if the click did not take.
    const documentUrl = `${PORTAL}/document-upload/${Buffer.from(orderId).toString('base64')}/`;
    const reachedPayment = await continueToPayment(page, documentUrl);
    if (!reachedPayment) {
        const portalErrors = (
            await page
                .locator('[id$="_error_"], [id^="show_"]')
                .allTextContents()
                .catch(() => [] as string[])
        )
            .map((t) => t.trim())
            .filter(Boolean);
        console.log(`[uganda] portal errors: ${portalErrors.slice(0, 6).join(' | ') || 'none reported'}`);
    }
    expect(
        reachedPayment,
        `Save & Continue never reached the payment page (url=${page.url()})`
    ).toBe(true);


    // ── Final assertions ──

    await expect(
        page.getByRole('heading', { name: 'Pay Application Processing Fee' })
    ).toBeVisible({ timeout: 30000 });

    await capturescreenshot(page, '09-payment-page');

    // =======================================================================
    // CHECKPOINT: payment
    // =======================================================================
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
test.describe('Uganda Evisa contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'uganda-evisa');
        expect(result.status, result.reason || 'Uganda Evisa Contact Us submission failed').toBe('PASS');
    });
});
