import { test, expect, capturescreenshot } from '../../utils/baseTest';
import fs from 'fs';
import path from 'path';

// ── Portal facts, in one place ───────────────────────────────────────
const PORTAL = 'https://india-s-travel.com';
const PASSPORT = '111'; // the exact value typed into the application below

test('india-s-travel.com — India Visa Assistance', async ({ page }) => {
    test.setTimeout(300_000);

    // Dismiss any alert dialogs the portal raises (e.g. upload confirmations).
    page.on('dialog', async (dialog) => {
        console.log(`Dialog: ${dialog.message()}`);
        await dialog.dismiss().catch(() => {});
    });

    // =====================================
    // NAVIGATION
    // =====================================
    const response = await page.goto(`${PORTAL}/visa-assistance/`);
    expect(response?.status()).toBe(200);
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }

    // =====================================
    // REGISTRATION
    // =====================================
    await page.locator('#user_email').click();
    await page.locator('#user_email').fill('dm443790@gmail.com');

    await page.getByRole('combobox', { name: 'Selected country' }).click();
    await page.getByRole('combobox', { name: 'Search' }).fill('ind');
    await page.getByRole('option', { name: 'India +' }).click();

    await page.locator('#user_phone').click();
    await page.locator('#user_phone').fill('98765 43214');

    await page.locator('#nationality').selectOption('28');

    await page.getByText('Meeting Friends/Relatives').click();

    await page.locator('#arrival_date').click();
    await page.locator('#ui-datepicker-div .ui-datepicker-year').selectOption('2030');
    await page.locator('#ui-datepicker-div .ui-datepicker-month').selectOption('0');
    await page.locator('#ui-datepicker-div').getByRole('link', { name: '11', exact: true }).click();

    await page.waitForFunction(() => !!(window as any).captcha_text, { timeout: 10000 });
    const captchaText = await page.evaluate(() => {
        let value = (window as any).captcha_text;
        for (let i = 0; i < 3; i++) value = atob(value);
        return String(value).trim();
    });
    console.log('Decoded CAPTCHA:', captchaText);
    await page.getByRole('textbox', { name: 'Enter the captcha text' }).fill(captchaText);

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '01-registration-filled');
    await page.getByRole('button', { name: 'Continue' }).click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }
    await page.waitForURL(/registration_step3\.php/, { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(2000);

    await expect(page.getByRole('heading', { name: 'Tips for Filling Out the Form:' }).first()).toBeVisible();

    // =====================================
    // PERSONAL DETAILS
    // =====================================
    await page.locator('input[name="surname"]').click();
    await page.locator('input[name="surname"]').fill('testing');

    await page.locator('input[name="givernname"]').click();
    await page.locator('input[name="givernname"]').fill('testing');

    await page.locator('select[name="country_of_birth"]').selectOption('4');

    await page.locator('input[name="city_of_birth"]').click();
    await page.locator('input[name="city_of_birth"]').fill('testing');

    await page.locator('select[name="religion"]').selectOption('BUDDHISM');

    await page.locator('select[name="edu_qualification"]').selectOption('GRADUATE');

    await page.locator('#nationality_by').selectOption('NATURALIZATION');

    await page.locator('select[name="prev_nationality"]').selectOption('3');

    await page.locator('input[name="passport_no"]').click();
    await page.locator('input[name="passport_no"]').fill('111');

    await page.locator('input[name="passport_issue_place"]').click();
    await page.locator('input[name="passport_issue_place"]').fill('testing');

    // Passport issue date (dynamic datepicker id)
    const issueInput = page.locator('input[name="passport_issue_date"]').first();
    // fallback: any date-like input after passport_issue_place
    await issueInput.click().catch(async () => {
        await page.locator('input[id^="dp"]').first().click();
    });
    await page.locator('#ui-datepicker-div .ui-datepicker-year').selectOption('2025');
    await page.locator('#ui-datepicker-div .ui-datepicker-month').selectOption('9');
    await page.locator('#ui-datepicker-div').getByRole('link', { name: '5', exact: true }).click();

    // Passport expiry date
    const expiryInput = page.locator('input[name="passport_expiry_date"]').first();
    await expiryInput.click().catch(async () => {
        await page.locator('input[id^="dp"]').nth(1).click();
    });
    await page.locator('#ui-datepicker-div .ui-datepicker-year').selectOption('2043');
    await page.locator('#ui-datepicker-div .ui-datepicker-month').selectOption('0');
    await page.locator('#ui-datepicker-div').getByRole('link', { name: '3', exact: true }).click();

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '02-personal-filled');
    await page.getByRole('button', { name: 'Save and Continue' }).click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }
    await page.waitForTimeout(1500);

    // =====================================
    // ADDRESS DETAILS
    // =====================================
    await page.locator('input[name="house_no"]').click();
    await page.locator('input[name="house_no"]').fill('testing');

    await page.locator('input[name="postal_code"]').click();
    await page.locator('input[name="postal_code"]').fill('testing');

    await page.locator('#marital_status').selectOption('1');
    await page.locator('#marital_status').selectOption('0');

    await page.locator('#occupation').selectOption('FILM PRODUCER');

    await page.locator('input[name="employer_name"]').click();
    await page.locator('input[name="employer_name"]').fill('testing');

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '03-address-filled');
    await page.getByRole('button', { name: 'Save and Continue' }).click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }
    await page.waitForTimeout(1500);

    // =====================================
    // FAMILY DETAILS
    // =====================================
    await page.locator('input[name="father_name"]').click();
    await page.locator('input[name="father_name"]').fill('testing');

    await page.locator('input[name="father_birth_place"]').click();
    await page.locator('input[name="father_birth_place"]').fill('testing');

    await page.locator('input[name="mother_name"]').click();
    await page.locator('input[name="mother_name"]').fill('testing');

    await page.locator('input[name="mother_birth_place"]').click();
    await page.locator('input[name="mother_birth_place"]').fill('testing');

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '04-family-filled');
    await page.getByRole('button', { name: 'Save and Continue' }).click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }
    await page.waitForTimeout(1500);

    // =====================================
    // REFERENCE DETAILS
    // =====================================
    await page.locator('input[name="ref_name_in"]').click();
    await page.locator('input[name="ref_name_in"]').fill('testing');

    await page.locator('input[name="ref_add_in"]').click();
    await page.locator('input[name="ref_add_in"]').fill('testing');

    await page.locator('#ref_state_in').selectOption('12');

    await page.locator('input[name="ref_name_cn"]').first().click();
    await page.locator('input[name="ref_name_cn"]').first().fill('testing');

    await page.locator('input[name="ref_phone_in"]').click();
    await page.locator('input[name="ref_phone_in"]').fill('testing');

    await page.locator('input[name="ref_phone_cn"]').click();
    await page.locator('input[name="ref_phone_cn"]').fill('testing');

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '05-reference-filled');
    await page.getByRole('button', { name: 'Save and Continue' }).click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }
    await page.waitForTimeout(1500);

    // =====================================
    // SUBMIT APPLICATION
    // =====================================
    await page.getByRole('button', { name: 'Submit Application' }).click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }
    await page.waitForTimeout(1500);

    await expect(page.locator('#appli_frm_photo')).toContainText('Please note down your Temporary Application ID:');

    // =====================================
    // DOCUMENT UPLOAD
    // =====================================
    const uploadFile = path.resolve(process.cwd(), 'tests', 'assets', 'india-s-travel-photo.jpg');
    await page.locator('#photo').setInputFiles(uploadFile);
    await page.locator('#passport').setInputFiles(uploadFile);
    await page.locator('#photo').setInputFiles(uploadFile);
    await page.locator('#photo').setInputFiles(uploadFile);
    await page.locator('#photo').setInputFiles(uploadFile);
    await page.locator('#photo').setInputFiles(uploadFile);

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '06-documents-uploaded');
    await capturescreenshot(page, 'doc-page');
    await page.getByRole('button', { name: 'upload' }).click();
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network never went idle, continuing anyway');
    }
    await page.waitForTimeout(1500);

    // =====================================
    // PAYMENT PAGE
    // =====================================
    await expect(page.getByRole('heading', { name: 'Pay Visa Processing Fee' })).toBeVisible();
    await expect(page.getByText('dm443790@gmail.com')).toBeVisible();

    await page.waitForTimeout(1000);
    await capturescreenshot(page, 'payment-page');
    await capturescreenshot(page, '07-payment-page');
});