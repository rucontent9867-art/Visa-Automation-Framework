import { test, expect, capturescreenshot, verifyDirectUrls, extractOrderId } from '../../utils/baseTest';
import { getArrivalDate, getDepartureDate, getDateOfBirth, getPassportExpiryDate, getPassportIssueDate } from '../../utils/date';
import { writeFileSync } from 'fs';

// ── Portal facts (verified statically 2026-11-28 from the live pages) ───────
// /track-application/ : #application_id_status + #passport_no_status + #chk + #check_status_btn(name="check_status"); /visa-status/ is a 404
// /complete-partially/: #temporary_application_id + #chk + #complete_btn(name="complete_partially_filled")
// Both check captcha client-side as captcha_text === btoa(btoa(btoa(#chk))); the verifier decodes
// the page global `captcha_text`. Stage redirects: /apply-now/?a=edit&o=<b64> (preview),
// /document-upload/<b64>/ (documents), /visa-payment/<b64> (payment).
// Registration: #name, #email_id, #phn_num, #yr_arrival/#mon_arrival/#day_arrival, #nationality_gen=30,
// #chk, [data-cnt="reg"]. Applicant block: #givenname_0, #surname_0, DOB, #gender_0, #pass_no_0,
// #nationality_0, #visa_type_0 (release), #register_data (Submit & Preview → Confirm & Submit).
const PORTAL = 'https://ivory-coast-evisa.info';
const LOOKUP_URLS = [
  `${PORTAL}/track-application/`,
  `${PORTAL}/complete-partially/`,
];
const PASSPORT = '111';
const NAME = 'Rupesh';
const SURNAME = 'testing';
const EMAIL = 'dm443790@gmail.com';
const PHONE = '9876543210';
const INDIA = '30';

test('ivory-coast-evisa.info — Ivory Coast Visa Application', async ({ page, waitForCaptcha, getUploadFile }) => {
  test.setTimeout(300_000);

  // 1. Captcha listener before navigation
  const captchaPromise = waitForCaptcha(page);

  // 2. Navigate to application form
  const response = await page.goto(`${PORTAL}/registration/`);
  expect(response?.status()).toBe(200);
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});

  // ── General details ──────────────────────────────────────────────────────
  await page.locator('#name').fill(NAME);
  await page.locator('#email_id').fill(EMAIL);
  // intl-tel submits iti.getNumber(); pin the country so the number stays valid.
  await page.evaluate(() => {
    const iti = (window as any).iti;
    if (iti && typeof iti.setCountry === 'function') iti.setCountry('in');
  }).catch(() => {});
  await page.locator('#phn_num').fill(PHONE);

  const arrival = getArrivalDate();
  await page.locator('#yr_arrival').selectOption(arrival.year);
  await page.locator('#mon_arrival').selectOption(arrival.month);
  await page.locator('#day_arrival').selectOption(arrival.day);

  const departure = getDepartureDate();
  await page.locator('#yr_departure').selectOption(departure.year).catch(() => {});
  await page.locator('#mon_departure').selectOption(departure.month).catch(() => {});
  await page.locator('#day_departure').selectOption(departure.day).catch(() => {});

  await page.locator('#nationality_gen').selectOption(INDIA);

  // ── Captcha ──────────────────────────────────────────────────────────────
  const captcha = await captchaPromise;
  await page.locator('#chk').fill(captcha);

  // ── Register (creates the application) ───────────────────────────────────
  await page.waitForTimeout(1000);
  await capturescreenshot(page, '01-registration-filled');
  await page.locator('[data-cnt="reg"]:visible').first().click();
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  await page.locator('#givenname_0').waitFor({ state: 'visible', timeout: 90_000 });

  // ── Applicant details ────────────────────────────────────────────────────
  // Nationality + visa type rebuild the block over AJAX, so they go first.
  await page.waitForFunction(() => {
    const s = document.querySelector('#nationality_0') as HTMLSelectElement | null;
    return !!s && s.options.length > 1;
  }, undefined, { timeout: 30_000 });
  await page.locator('#nationality_0').selectOption(INDIA);

  const visaType = page.locator('#visa_type_0');
  await page.waitForFunction(() => {
    const s = document.querySelector('#visa_type_0') as HTMLSelectElement | null;
    return !!s && s.options.length > 1;
  }, undefined, { timeout: 60_000 });
  const visaOptions = await visaType.evaluate((el) =>
    Array.from((el as HTMLSelectElement).options).map((o) => ({ value: o.value, text: (o.textContent ?? '').trim() }))
  );
  const chosenVisa = visaOptions.find((o) => o.value && /tourist|holiday/i.test(o.text)) ?? visaOptions.find((o) => o.value);
  if (!chosenVisa) throw new Error('Rwanda visa type select had no selectable option');
  await visaType.selectOption(chosenVisa.value);
  console.log(`[ivory-coast] visa type: ${chosenVisa.text} (${chosenVisa.value})`);
  await page.waitForTimeout(3000);

  const fillIfPresent = async (selector: string, value: string) => {
    const locator = page.locator(selector).first();
    if (!(await locator.count())) return false;
    if (await locator.evaluate((el) => el instanceof HTMLSelectElement).catch(() => false)) {
      await locator.selectOption(value).catch(() => {});
      return true;
    }
    if (!(await locator.inputValue().catch(() => ''))) await locator.fill(value).catch(() => {});
    return true;
  };

  const dob = getDateOfBirth();
  await fillIfPresent('#day_dob_0', dob.day);
  await fillIfPresent('#mon_dob_0', dob.month);
  await fillIfPresent('#yr_dob_0', dob.year);
  await fillIfPresent('#gender_0', 'Male');

  const issue = getPassportIssueDate();
  await fillIfPresent('#day_pass_issue_0', issue.day);
  await fillIfPresent('#mon_pass_issue_0', issue.month);
  await fillIfPresent('#yr_pass_issue_0', issue.year);

  const expiry = getPassportExpiryDate();
  await fillIfPresent('#day_pass_exp_0', expiry.day);
  await fillIfPresent('#mon_pass_exp_0', expiry.month);
  await fillIfPresent('#yr_pass_exp_0', expiry.year);

  await fillIfPresent('#givenname_0', NAME);
  await fillIfPresent('#surname_0', SURNAME);
  await fillIfPresent('#pass_no_0', PASSPORT);

  const knownFields: Array<[string, string]> = [
    ['#address_0', 'testing'],
    ['#sp_name_0', 'testing'],
    ['#sp_nationality_0', '45'],
    ['#father_name_0', 'testing'],
    ['#mother_name_0', 'testing'],
    ['#accomodation_0', 'testing'],
    ['#accomodation_address_0', 'testing'],
    ['#accommodation_state_0', 'testing'],
    ['#accommodation_city_0', 'testing'],
    ['#destination_0', 'testing'],
    ['#host_fullname_0', 'testing'],
    ['#host_phone_0', PHONE],
    ['#host_email_0', EMAIL],
    ['#host_address_0', 'testing'],
    ['#host_relation_0', 'testing'],
  ];
  for (const [selector, value] of knownFields) {
    await fillIfPresent(selector, value);
  }

  // Anything the visa-type release added and left empty.
  const dynamicTextFields = page.locator('#applicant_d_0 input[type="text"]:visible, #collapse_0 input[type="text"]:visible');
  for (let i = 0; i < await dynamicTextFields.count(); i++) {
    const field = dynamicTextFields.nth(i);
    const id = await field.getAttribute('id').catch(() => null);
    if (!id || ['givenname_0', 'surname_0', 'pass_no_0'].includes(id)) continue;
    if (await field.inputValue()) continue;
    const value = /phone|tel|mobile/i.test(id) ? PHONE : /email/i.test(id) ? EMAIL : 'testing';
    await field.fill(value).catch(() => {});
  }
  const dynamicSelects = page.locator('#applicant_d_0 select:visible, #collapse_0 select:visible');
  for (let i = 0; i < await dynamicSelects.count(); i++) {
    const select = dynamicSelects.nth(i);
    const id = await select.getAttribute('id').catch(() => null);
    if (!id || /^(day_|mon_|yr_|nationality_0$|visa_type_0$)/.test(id)) continue;
    if (await select.inputValue().catch(() => '')) continue;
    const options = select.locator('option:not([value=""]):not([disabled])');
    if (await options.count() > 0) {
      const value = await options.first().getAttribute('value').catch(() => null);
      if (value) await select.selectOption(value).catch(() => {});
    }
  }

  // A late release can still wipe the identity block; refill until it holds.
  const requiredFields: Array<[string, string]> = [
    ['#givenname_0', NAME],
    ['#surname_0', SURNAME],
    ['#pass_no_0', PASSPORT],
  ];
  for (let pass = 1; pass <= 3; pass++) {
    for (const [selector, value] of requiredFields) {
      const field = page.locator(selector).first();
      if (!(await field.count())) continue;
      if (!(await field.inputValue().catch(() => ''))) await field.fill(value).catch(() => {});
    }
    await page.waitForTimeout(500);
  }
  for (const [selector] of requiredFields) {
    expect(await page.locator(selector).first().inputValue().catch(() => ''), `${selector} is empty before Submit & Preview`).not.toBe('');
  }
  expect(await page.locator('#nationality_0').inputValue().catch(() => ''), 'Nationality was reset before Submit & Preview').not.toBe('');
  expect(await page.locator('#visa_type_0').inputValue().catch(() => ''), 'Visa type was reset before Submit & Preview').not.toBe('');

  // ── Submit & Preview ─────────────────────────────────────────────────────
  await page.waitForTimeout(1000);
  await capturescreenshot(page, '02-application-detail-filled');
  await page.locator('#register_data').click();
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});

  // .temp_app_id_spn is filled but stays hidden on this portal, so wait for its text, not visibility.
  await page.waitForFunction(() => {
    const el = document.querySelector('#order_id_spn') ?? document.querySelector('.temp_app_id_spn');
    return !!el && (el.textContent ?? '').trim().length > 0;
  }, undefined, { timeout: 60_000 });

  const orderId = (
    (await extractOrderId(page, '#order_id_spn, .temp_app_id_spn, [data-order-id]')) ||
    (await page.locator('#order_id_spn, .temp_app_id_spn').first().innerText().catch(() => ''))
  ).trim();
  expect(orderId, 'Portal did not show an Order ID on the preview page').not.toBe('');
  console.log(`[ivory-coast] order id: ${orderId}`);

  const checkStage = async (stage: 'preview' | 'document-upload' | 'payment') => {
    const { results } = await verifyDirectUrls(page, {
      orderId,
      passportNumber: PASSPORT,
      stageName: stage,
      urls: LOOKUP_URLS,
      waitForCaptcha,
      networkIdleTimeoutMs: 5_000,
    });
    for (const r of results) {
      expect(r.success, `${stage} | ${r.slug}: ${r.error ?? 'lookup failed'} (landed on ${r.resolvedUrl})`).toBe(true);
    }
  };

  // ── Checkpoint: preview ──────────────────────────────────────────────────
  await capturescreenshot(page, '03-preview-page');
  await checkStage('preview');

  // ── Confirm & Submit → document-upload page ──────────────────────────────
  const confirmBtn = page.locator('#register_data');
  await expect(confirmBtn, 'Preview did not switch the submit button into payment mode').toHaveAttribute('data-act', 'payment');
  await confirmBtn.click();
  await page.waitForURL(/document-upload/, { timeout: 90_000 }).catch(() => {});
  expect(page.url(), 'Confirm & Submit did not open the document upload page').toMatch(/document-upload/);
  console.log(`[ivory-coast] document page: ${page.url()}`);

  // ── Upload documents ─────────────────────────────────────────────────────
  const uploadFile = getUploadFile();
  // Slots are template-rendered per order; on Rwanda the confirmed order shows them directly.
  const fileInputs = page.locator('input.document_change, input[type="file"]');
  await fileInputs.first().waitFor({ state: 'attached', timeout: 45_000 }).catch(() => {});
  let probeCount = await fileInputs.count();
  if (probeCount === 0) {
    // Without a confirmed order this URL re-serves the confirm page, so advance it once.
    const confirmAgain = page.locator('#register_data');
    if (await confirmAgain.count() && await confirmAgain.isVisible().catch(() => false)) {
      await confirmAgain.click().catch(() => {});
      await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
      await fileInputs.first().waitFor({ state: 'attached', timeout: 45_000 }).catch(() => {});
      probeCount = await fileInputs.count();
    }
  }

  // Slots can sit in collapsed accordions.
  const panelHeadings = page.locator('.panel-heading');
  const headingCount = await panelHeadings.count();
  for (let i = 0; i < headingCount; i++) {
    const heading = panelHeadings.nth(i);
    await heading.click().catch(() => {});
    await page.waitForTimeout(400);
  }

  const inputCount = await fileInputs.count();
  console.log(`[ivory-coast] document page shows ${inputCount} upload slot(s)`);
  let accepted = 0;
  for (let i = 0; i < inputCount; i++) {
    const input = fileInputs.nth(i);
    const name = (await input.getAttribute('name').catch(() => null)) ?? `slot${i}`;
    const src = (await input.getAttribute('data-src').catch(() => null)) ?? '';
    await input.setInputFiles(uploadFile).catch((e) => console.log(`[ivory-coast] ${name}: attach failed — ${String(e).split('\n')[0]}`));
    const flag = page.locator(src ? `#${name}_uplod_${src}` : `[id^="${name}_uplod_"]`).first();
    let signal = '';
    for (let attempt = 0; attempt < 20 && !signal; attempt++) {
      if (await flag.count()) {
        const value = await flag.inputValue().catch(() => '');
        if (value === '1' || value === 'true') signal = 'flag';
      }
      if (!signal) {
        const sectionText = await input
          .evaluate((el) => {
            const box = el.closest('.upload-container, .file-upload, .form-group, .row, .panel') as HTMLElement | null;
            return (box?.innerText ?? '').slice(0, 500);
          })
          .catch(() => '');
        if (/uploaded|success|completed|✓/i.test(sectionText)) signal = 'marker';
      }
      if (!signal) await page.waitForTimeout(1000);
    }
    if (signal) accepted += 1;
    console.log(`[ivory-coast] ${name}${src ? `/${src}` : ''}: ${signal || 'no acceptance signal'}`);
  }
  console.log(`[ivory-coast] ${accepted}/${inputCount} upload slot(s) confirmed by the page`);

  // Keep the real markup for the next fix; the page only exists per order.
  try {
    writeFileSync('.logs/rwanda-doc-page.html', await page.content());
  } catch {
    // evidence only
  }

  await capturescreenshot(page, '06-document-uploaded');
  await checkStage('document-upload');

  // ── Save & Continue → payment page ───────────────────────────────────────
  const declaration = page.locator('#varified');
  if (await declaration.count()) {
    if (!(await declaration.isChecked().catch(() => false))) await declaration.check().catch(() => {});
  }

  // .document_submit is the hidden per-slot "Click to Upload" input, never the continue control;
  // on Rwanda the real one is a nameless button that calls final_submit(1).
  const slotUploads = page.locator('input.document_submit:visible');
  for (let i = 0; i < await slotUploads.count(); i++) {
    await slotUploads.nth(i).click({ timeout: 10_000 }).catch(() => {});
    await page.waitForTimeout(1000);
  }

  const continueBtn = page
    .locator('#save_continue_btn:visible, button:visible:has-text("Save & Continue"), button:visible:has-text("Continue")')
    .first();
  await continueBtn.click({ timeout: 30_000 });
  await page.waitForURL(/visa-payment/, { timeout: 90_000 }).catch(() => {});
  if (!/visa-payment/.test(page.url())) {
    const pageText = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
    throw new Error(`Document page did not advance to payment. url=${page.url()} text=${pageText.slice(0, 600)}`);
  }

  console.log(`[ivory-coast] payment page: ${page.url()}`);
  const feeText = page.getByText('Pay Application Processing Fee').first();
  console.log(`[ivory-coast] fee section visible: ${await feeText.isVisible().catch(() => false)}`);

  // ── Checkpoint: payment ──────────────────────────────────────────────────
  await page.waitForTimeout(1000);
  await capturescreenshot(page, '09-payment-page');
  await checkStage('payment');
});
// ── Contact form ─────────────────────────────────────────────────────────────
test.describe('Ivory Coast contact form', () => {
  test.describe.configure({ retries: 0 });

  test('sends one inquiry and displays confirmation', async ({ page }) => {
    const { submitContactUsForm } = await import('../../utils/contactUs');
    const result = await submitContactUsForm(page, 'ivory-coast');
    expect(result.status, result.reason || 'Ivory Coast Contact Us submission failed').toBe('PASS');
  });
});
