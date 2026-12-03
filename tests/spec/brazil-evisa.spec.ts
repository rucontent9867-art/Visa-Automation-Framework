/**
 * Brazil Visa Application - E2E Test
 *
 * Refactored to use shared baseTest and captcha helper.
 * Standardized with 3-stage dual URL verification (Preview -> Document Upload -> Payment).
 */

import { test, expect, getUploadFile, capturescreenshot, verifyDirectUrls, extractOrderId } from '../../utils/baseTest';
import {
    getArrivalDate,
    getDepartureDate,
    getDateOfBirth,
    getPassportIssueDate,
    getPassportExpiryDate
} from '../../utils/date';
import { selectDateParts } from '../../utils/portalForm';

// ── Portal facts, in one place ───────────────────────────────────────
const PORTAL = 'https://brazil-evisa.info';
// The old /visa-status/ path is a 404 on this portal. These two are the live pages,
// checked without a browser (HTTP 200, lookup forms present):
//   /track-application/     -> application_id_status + passport_no_status + captcha (Check Status)
//   /complete-partially/    -> temporary_application_id + captcha (Complete Partially Filled)
const LOOKUP_URLS = [
    `${PORTAL}/track-application/`,
    `${PORTAL}/complete-partially/`,
];
const PASSPORT = '111'; // the exact value typed into the application below

test('brazil-evisa.info — Brazil Visa Application', async ({ page, waitForCaptcha }) => {

    // =====================================
    // SET UP CAPTCHA LISTENER BEFORE NAV
    // =====================================

    const captchaPromise = waitForCaptcha(page);


    // =====================================
    // NAVIGATE
    // =====================================

    const response = await page.goto(`${PORTAL}/apply-evisa/`);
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

    await page.getByRole('textbox', { name: 'phone' })
        .fill('9876543210');

    await page.locator('#nationality_gen')
        .selectOption('28');

    // Dates: this portal fires validateDate() on month change, which can reset the day
    // select. Set year -> month -> day and never leave a day blank (a blank day is what
    // made the previous run hunt for a datepicker day link and time out on /apply-evisa/).
    const departure = getDepartureDate();
    const arrival = getArrivalDate();
    for (const [prefix, parts] of [['departure', departure], ['arrival', arrival]] as const) {
        expect(
            await selectDateParts(page, prefix, parts),
            `Registration date "${prefix}" could not be set on the portal`
        ).toBe(true);
        await expect(page.locator(`#day_${prefix}`), `day_${prefix} was left blank`).not.toHaveValue('');
    }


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

    await page.locator('#pass_no_0')
        .fill(PASSPORT);

    // Same rule on the applicant block: year -> month -> day, and the day must survive the
    // portal's validateDate() onchange hook. Setting the month last (the old order) let that
    // hook reset the day, and a blank day blocks "Submit & Preview".
    const expiry = getPassportExpiryDate();
    const dob = getDateOfBirth();
    const issue = getPassportIssueDate();
    for (const [prefix, parts] of [['pass_exp_0', expiry], ['dob_0', dob], ['pass_issue_0', issue]] as const) {
        expect(
            await selectDateParts(page, prefix, parts),
            `Applicant date "${prefix}" could not be set on the portal`
        ).toBe(true);
        await expect(page.locator(`#day_${prefix}`), `day_${prefix} was left blank`).not.toHaveValue('');
    }

    // "place of birth (Place, State, City)" is required: left empty, "Submit & Preview" is
    // rejected with "Please fill correct Detail" and the form never reaches the preview page
    // (so no Order ID is ever issued).
    await page.locator('#city_of_birth_0')
        .fill('testing');

    await page.locator('#occupation_0')
        .selectOption('LAWYER');

    await page.locator('#city_0')
        .fill('testing');
    await page.locator('#not_above_house_no_0')
        .fill('testing');
    await page.locator('#address_0')
        .fill('testing');
    await page.locator('#postal_code_0')
        .fill('testing');
    await page.locator('#not_above_city_0')
        .fill('testing');
    await page.locator('#not_above_state_0')
        .fill('testing');

    await page.getByRole('textbox', { name: 'Air/Land/Sea' })
        .fill('testing');

    await page.locator('#father_name_0')
        .fill('testing');

    await page.locator('div')
        .filter({ hasText: /^Mother Name \* Edit$/ })
        .locator('div')
        .first()
        .click();
    await page.locator('#mother_name_0')
        .fill('testing');

    await page.locator('#accomodation_0')
        .click();
    await page.locator('#accomodation_0')
        .fill('testing');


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
    // PREVIEW STAGE & CHECKPOINT
    // =====================================

    await page.getByRole('button', { name: 'Next' })
        .click();

    await page.locator('#accomodation_address_0')
        .fill('testing');

    await page.getByRole('textbox', { name: 'DD-MM-YYYY' })
        .first()
        .click();
    // Some date fields cap the picker at today, so later days in the month are rendered as
    // disabled <span> elements, not links. Pick the today cell (always selectable here) from the
    // open picker instead of a hard-coded day number.
    const openPicker = page.locator('.ui-datepicker:visible').first();
    const todayCell = openPicker.locator('.ui-datepicker-today a');
    const dayCell = (await todayCell.count()) > 0
        ? todayCell.first()
        : openPicker.locator('a.ui-state-default:not(.ui-state-disabled)').first();
    await dayCell.click();

    await page.locator('#accomodation_0')
        .click();
    await page.locator('#accomodation_0')
        .fill('testing');

    await page.locator('#accommodation_nationality_0')
        .selectOption('44');

    await page.locator('#ref_name_in_0')
        .fill('testing');
    await page.locator('#ref_add_in_0')
        .fill('testing');
    await page.locator('#ref_name_cn_0')
        .fill('testing');
    await page.locator('#ref_relationsip_in_0')
        .fill('testing');
    await page.locator('#your_contry_address_0')
        .fill('testing');
    await page.locator('#ref_phone_in_0')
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
    await page.waitForTimeout(1000);
    await capturescreenshot(page, '03-preview-page');

    // Captured once, on the preview page, and reused for every later checkpoint.
    orderId = (await extractOrderId(page, '#order_id_spn, #order_id, [data-order-id]')) || '';
    expect(orderId, 'Portal did not show an Order ID on the preview page — stopping before any lookup').not.toBe('');

    // =========================================================================
    // DIRECT URL VERIFICATION - STAGE 1: PREVIEW STAGE
    // =========================================================================
    await checkStage('preview');

    await page.getByRole('button', { name: 'Submit & Preview' })
        .click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    await expect(page.locator('[id^="passport_form_"]'))
        .toBeVisible({ timeout: 15000 });


    // =====================================
    // UPLOAD FILE & CHECKPOINT
    // =====================================

    const uploadFile = getUploadFile();

    await page.locator('[id^="passport_form_"] input[type="file"]')
        .setInputFiles(uploadFile);
    await expect(page.getByText('Document has been uploaded!'))
        .toBeVisible();
    console.log('Passport document uploaded');

    await page.locator('[id^="photo_form_"] input[type="file"]')
        .setInputFiles(uploadFile);
    await expect(page.getByText('Document has been uploaded!'))
        .toBeVisible();
    console.log('Photo uploaded');

    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    // =========================================================================
    // DIRECT URL VERIFICATION - STAGE 2: DOCUMENT UPLOAD STAGE
    // =========================================================================
    await checkStage('document-upload');


    // =====================================
    // PAYMENT STAGE & CHECKPOINT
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
        page.getByRole('heading', {
            name: 'Pay Application Processing Fee'
        })
    ).toBeVisible({ timeout: 30000 });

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
        `\n================ PAYMENT PAGE URL ================\n` +
        `${page.url()}\n` +
        `====================================================\n`
    );

});

// =====================================
// SECTION: Contact Us
// =====================================
test.describe('Brazil Evisa contact form', () => {
    test.describe.configure({ retries: 0 });

    test('sends one inquiry and displays confirmation', async ({ page }) => {
        const { submitContactUsForm } = await import('../../utils/contactUs');
        const result = await submitContactUsForm(page, 'brazil-evisa');
        expect(result.status, result.reason || 'Brazil Evisa Contact Us submission failed').toBe('PASS');
    });
});
