import { test, expect, capturescreenshot, verifyDirectUrls, extractOrderId } from '../../utils/baseTest';
import fs from 'fs';
import path from 'path';
import { getArrivalDate, getDepartureDate, getDateOfBirth, getPassportExpiryDate, getPassportIssueDate } from '../../utils/date';
import { writeFileSync } from 'fs';

// ── Portal facts (verified statically 2026-11-28 from the live pages) ───────
// /check-status/ : #application_id_status + #passport_no_status + #chk + #check_status_btn name="check_status".
//                 (/visa-status/, /track-application/, /application-status/, /apply/, /registration/ and /application/ are 404 here.)
// /complete-partially/: #temporary_application_id + #chk + button name="complete_partially_filled",
//                 redirects to /apply-now/?a=edit&o=<b64>, /document-upload/<b64>/ or /visa-payment/<b64>/?n=<nationality>.
// Captcha: captcha_text === btoa(btoa(btoa(#chk))); the verifier decodes the page global.
// Entry /apply-now/: #name, #email_id, #phn_num (intl-tel), #yr_arrival/#mon_arrival/#day_arrival, #yr_departure…,
//               #nationality_gen (India = 30), #chk, [data-cnt="reg"].
// Applicant block is a 3-step wizard: input.step_2_show_btn[value=Next] then input.step_3_show_btn[value=Next];
// .show_step_3{display:none} but its fields (accomodation_0, destination_0, accomodation_address_0,
// accommodation_phone_0) are validated, so they are set through the DOM. Submit is #register_data
// (#submit_btn_text switches from "Submit & Preview" to "Confirm & Submit").
const PORTAL = 'https://mozambique-evisa.com';
const LOOKUP_URLS = [`${PORTAL}/check-status/`, `${PORTAL}/complete-partially/`];
const PASSPORT = '111';
const NAME = 'nnnna';
const SURNAME = 'na';
const EMAIL = 'dm443790@gmail.com';
const PHONE = '9876543210';
const INDIA = '30';

test('mozambique-evisa.com — Mozambique Visa Application', async ({ page, waitForCaptcha, getUploadFile }) => {
  test.setTimeout(360_000);

  const captchaPromise = waitForCaptcha(page);

  const response = await page.goto(`${PORTAL}/apply-now/`);
  expect(response?.status()).toBe(200);
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});

  // ── General details ──────────────────────────────────────────────────────
  const fillEither = async (selector: string, role: string, value: string) => {
    const byId = page.locator(selector).first();
    if (await byId.count()) {
      await byId.fill(value);
      return;
    }
    await page.getByRole('textbox', { name: role }).first().fill(value);
  };
  await fillEither('#name', 'Name *', NAME);
  await fillEither('#email_id', 'Email ID *', EMAIL);
  await page.evaluate(() => {
    const iti = (window as any).iti;
    if (iti && typeof iti.setCountry === 'function') iti.setCountry('in');
  }).catch(() => {});
  await fillEither('#phn_num', 'Phone *', PHONE);

  const arrival = getArrivalDate();
  for (const [id, part] of [['#yr_arrival', arrival.year], ['#mon_arrival', arrival.month], ['#day_arrival', arrival.day]]) {
    await page.locator(id).selectOption(part).catch(() => {});
  }
  const departure = getDepartureDate();
  for (const [id, part] of [['#yr_departure', departure.year], ['#mon_departure', departure.month], ['#day_departure', departure.day]]) {
    await page.locator(id).selectOption(part).catch(() => {});
  }

  const nationality = page.locator('#nationality_gen');
  if (await nationality.count()) {
    const india = await nationality
      .evaluate((el) => Array.from((el as HTMLSelectElement).options).find((o) => /^india$/i.test((o.textContent ?? '').trim()))?.value ?? '')
      .catch(() => '');
    await nationality.selectOption(india || INDIA).catch(() => {});
  }

  // ── Captcha ──────────────────────────────────────────────────────────────
  const captcha = await captchaPromise;
  await page.locator('#chk').first().fill(captcha);

  // ── Register (creates the application) ───────────────────────────────────
  await page.waitForTimeout(1000);
  await capturescreenshot(page, '01-registration-filled');
  await page.locator('[data-cnt="reg"]:visible').first().click();
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  await page.locator('#givenname_0').waitFor({ state: 'attached', timeout: 90_000 });

  // Set any field through the DOM: works for the step-3 inputs the portal keeps display:none
  // but still validates, and for selects whose options are rendered by AJAX.
  const setField = async (selector: string, value: string, textMatch?: RegExp): Promise<boolean> => {
    const el = page.locator(selector).first();
    if (!(await el.count())) return false;
    return el
      .evaluate((node, args) => {
        const inp = node as HTMLInputElement | HTMLSelectElement;
        if (inp instanceof HTMLSelectElement) {
          const options = Array.from(inp.options).filter((o) => o.value);
          const pick =
            (args.text ? options.find((o) => new RegExp(args.text!, 'i').test((o.textContent ?? '').trim())) : undefined) ??
            options.find((o) => o.value === args.value) ??
            options[0];
          if (!pick) return false;
          inp.value = pick.value;
        } else {
          inp.value = args.value;
        }
        for (const type of ['input', 'change', 'keyup', 'blur']) {
          inp.dispatchEvent(new Event(type, { bubbles: true }));
        }
        return true;
      }, { value, text: textMatch?.source })
      .catch(() => false);
  };
  const isEmpty = async (selector: string) => {
    const el = page.locator(selector).first();
    if (!(await el.count())) return false;
    return !(await el.inputValue().catch(() => 'x'));
  };

  // ── Step 1: identity / passport ──────────────────────────────────────────
  const dob = getDateOfBirth();
  const issue = getPassportIssueDate();
  const expiry = getPassportExpiryDate();
  const step1: Array<[string, string, RegExp?]> = [
    ['#givenname_0', NAME],
    ['#surname_0', SURNAME],
    ['#middlename_0', SURNAME],
    ['#day_dob_0', dob.day],
    ['#mon_dob_0', dob.month],
    ['#yr_dob_0', dob.year],
    ['#gender_0', '', /male/i],
    ['#day_pass_issue_0', issue.day],
    ['#mon_pass_issue_0', issue.month],
    ['#yr_pass_issue_0', issue.year],
    ['#day_pass_exp_0', expiry.day],
    ['#mon_pass_exp_0', expiry.month],
    ['#yr_pass_exp_0', expiry.year],
    ['#pass_no_0', PASSPORT],
    ['#previous_givenname_0', SURNAME],
    ['#previous_surname_0', SURNAME],
    ['#city_of_birth_0', 'testing'],
    ['#acquire_nationality_0', INDIA, /india/i],
    ['#passport_issue_authority_0', 'testing'],
    ['#passport_issue_place_0', 'testing'],
  ];
  for (const [selector, value, textMatch] of step1) await setField(selector, value, textMatch);

  const visaType = page.locator('#visa_type_0');
  if (await visaType.count()) {
    const chosen = await visaType
      .evaluate((el) =>
        Array.from((el as HTMLSelectElement).options)
          .filter((o) => o.value)
          .map((o) => ({ value: o.value, text: (o.textContent ?? '').trim() }))
      )
      .catch(() => [] as Array<{ value: string; text: string }>);
    const pick = chosen.find((o) => /holiday|tourist|short/i.test(o.text)) ?? chosen[0];
    if (pick) console.log(`[mozambique] visa type: ${pick.text} (${pick.value})`);
  }

  const nextStep = async (selector: string, label: string) => {
    const btn = page.locator(`${selector}:visible`).first();
    const target = (await btn.count()) ? btn : page.locator(`input[value="${label}"]:visible`).first();
    if (await target.count()) {
      await target.click({ timeout: 15_000 }).catch((e) => console.log(`[mozambique] ${label} click: ${String(e).split('\n')[0]}`));
      await page.waitForTimeout(1500);
    } else {
      console.log(`[mozambique] no ${label} control found`);
    }
  };
  await page.waitForTimeout(1000);
  await nextStep('.step_2_show_btn', 'Next');

  // ── Step 2: work / travel ────────────────────────────────────────────────
  const step2: Array<[string, string, RegExp?]> = [
    ['#occupation_0', '', /lawyer|media|business|private/i],
    ['#employer_name_0', 'testing'],
    ['#emp_address_0', 'testing'],
    ['#address_0', 'testing'],
    ['#emp_phone_0', PHONE],
    ['#address_stay_year_0', '', /taiwan|india/i],
    ['#flight_no_0', 'AI101'],
  ];
  for (const [selector, value, textMatch] of step2) await setField(selector, value, textMatch);
  await page.waitForTimeout(800);
  await nextStep('.step_3_show_btn', 'Next');

  // ── Step 3: stay in Japan (hidden, still validated) ──────────────────────
  const step3: Array<[string, string]> = [
    ['#accomodation_0', 'testing'],
    ['#destination_0', 'Tokyo'],
    ['#accomodation_address_0', 'testing'],
    ['#accommodation_phone_0', PHONE],
  ];
  for (const [selector, value] of step3) await setField(selector, value);

  // Sweep: anything the release added and left empty. The portal validates by field type, so an
  // email field fed "testing" fails with the same generic "Please fill correct Detail" as an empty one.
  const valueFor = (id: string): string => {
    if (/email/i.test(id)) return EMAIL;
    if (/phone|mobile|tel/i.test(id)) return PHONE;
    if (/amount|funds|fee|cost/i.test(id)) return '5000';
    if (/pincode|zip|postal/i.test(id)) return '110001';
    if (/pass_no|passport_no/i.test(id)) return PASSPORT;
    if (/website|url/i.test(id)) return 'https://example.com';
    return 'testing';
  };
  const fillIfEmpty = async (id: string) => {
    const field = page.locator(`#${id}`).first();
    if (!(await field.count())) return;
    const isSelect = await field.evaluate((el) => el instanceof HTMLSelectElement).catch(() => false);
    const value = await field.evaluate((el) => (el as HTMLInputElement).value).catch(() => 'x');
    if (value) return;
    await setField(`#${id}`, isSelect ? '' : valueFor(id));
  };
  const sweepApplicant = async () => {
    const fields = page.locator('input[id$="_0"], select[id$="_0"], textarea[id$="_0"]');
    const ids: string[] = [];
    for (let i = 0; i < await fields.count(); i++) {
      const id = await fields.nth(i).getAttribute('id').catch(() => null);
      if (!id || /^(day_|mon_|yr_|nationality_gen|visa_type_0|applicant_d_0|collapse_0)/.test(id)) continue;
      ids.push(id);
    }
    for (const id of ids) await fillIfEmpty(id);
  };
  await sweepApplicant();
  await page.waitForTimeout(500);
  await sweepApplicant();

  try {
    writeFileSync('.logs/mozambique-applicant.html', await page.content());
  } catch {
    // evidence only
  }

  // ── Submit & Preview ─────────────────────────────────────────────────────
  await page.waitForTimeout(1000);
  await capturescreenshot(page, '02-application-detail-filled');
  const submitBtn = page.locator('#register_data').first();
  await submitBtn.click({ timeout: 30_000 });
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(2000);

  // Inline validation leaves the form in place; surface its messages instead of guessing.
  const orderVisible = async () => {
    const el = page.locator('#order_id_spn, .temp_app_id_spn').first();
    if (!(await el.count())) return false;
    const text = (await el.innerText().catch(() => '')).trim();
    return text.length > 0;
  };
  // The validator names the offending field in #show_<field>_<id> (e.g. show_accommodation_email_0),
  // so repair from its own messages and submit again instead of guessing.
  for (let attempt = 1; attempt <= 3 && !(await orderVisible()); attempt++) {
    const named = await page
      .locator('[id^="show_"]')
      .evaluateAll((els) =>
        els
          .filter((el) => (el.textContent ?? '').trim().length > 0)
          .map((el) => (el.id ?? '').replace(/^show_/, ''))
      )
      .catch(() => [] as string[]);
    if (!named.length) break;
    console.log(`[mozambique] validator (attempt ${attempt}) named: ${named.join(', ')}`);
    for (const id of named) {
      const isSelect = await page.locator(`#${id}`).first().evaluate((el) => el instanceof HTMLSelectElement).catch(() => false);
      await setField(`#${id}`, isSelect ? '' : valueFor(id));
    }
    await sweepApplicant();
    await page.waitForTimeout(500);
    await submitBtn.click({ timeout: 30_000 }).catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(2000);
  }

  if (!(await orderVisible())) {
    const errors = await page
      .locator('.err_spn, .invalid-input, .error, .text-danger')
      .allInnerTexts()
      .catch(() => [] as string[]);
    const shown = errors.map((t) => t.trim()).filter(Boolean).slice(0, 12);
    const body = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
    try {
      writeFileSync('.logs/mozambique-preview-stage.html', await page.content());
    } catch {
      // evidence only
    }
    console.log(`[mozambique] preview blocked. visible errors: ${shown.join(' | ') || '(none)'}`);
    if (!/submit & preview/i.test(body)) {
      console.log('[mozambique] the page already left the applicant form (button text changed)');
    }
    throw new Error(`Submit & Preview did not produce an order id. url=${page.url()} errors=${shown.join(' | ')}`);
  }

  const orderId = (
    (await extractOrderId(page, '#order_id_spn, .temp_app_id_spn, [data-order-id]')) ||
    (await page.locator('#order_id_spn, .temp_app_id_spn').first().innerText().catch(() => ''))
  ).trim();
  expect(orderId, 'Portal did not show an Order ID on the preview page').not.toBe('');
  console.log(`[mozambique] order id: ${orderId}`);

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
  await submitBtn.click({ timeout: 30_000 });
  await page.waitForURL(/document-upload/, { timeout: 90_000 }).catch(() => {});
  if (!/document-upload/.test(page.url())) {
    const body = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
    throw new Error(`Confirm & Submit did not open the document page. url=${page.url()} text=${body.slice(0, 400)}`);
  }
  console.log(`[mozambique] document page: ${page.url()}`);

  // ── Upload documents ─────────────────────────────────────────────────────
  const uploadFile = getUploadFile();
  const fileInputs = page.locator('input.document_change, input[type="file"]');
  await fileInputs.first().waitFor({ state: 'attached', timeout: 45_000 }).catch(() => {});


  const waitForIdle = async (): Promise<boolean> => {
    for (let i = 0; i < 40; i++) {
      const busy = await page
        .evaluate(() => (window as any).ajaxInProgress === true || !!document.querySelector('#top-progress-bar:visible, #save_continue_loader:visible'))
        .catch(() => false);
      if (!busy) {
        await page.waitForTimeout(500);
        return true;
      }
      await page.waitForTimeout(1000);
    }
    return false;
  };

  const inputCount = await fileInputs.count();
  console.log(`[mozambique] document page shows ${inputCount} upload slot(s)`);
  let accepted = 0;
  for (let i = 0; i < inputCount; i++) {
    const input = fileInputs.nth(i);
    const name = (await input.getAttribute('name').catch(() => null)) ?? `slot${i}`;
    const src = (await input.getAttribute('data-src').catch(() => null)) ?? '';
    const flag = page.locator(src ? `#${name}_uplod_${src}` : `[id^="${name}_uplod_"]`).first();
    const errorText = page.locator(src ? `#${name}_error_${src}` : `[id^="${name}_error_"]`).first();
    let signal = '';
    // The portal refuses a file while its own lock is held: showTopLoader() returns false when
    // ajaxInProgress is set and uploadSelectedDocument() then writes "Please wait, another request
    // is processing." into #<name>_error_<id> and sends nothing. So gate each attempt on that flag.
    for (let attempt = 1; attempt <= 4 && !signal; attempt++) {
      await waitForIdle();
      await input.setInputFiles(uploadFile).catch((e) => console.log(`[mozambique] ${name}: attach failed — ${String(e).slice(0, 120)}`));
      for (let poll = 0; poll < 15 && !signal; poll++) {
        if (await flag.count()) {
          const value = await flag.inputValue().catch(() => '');
          if (value === '1' || value === 'true') signal = 'flag';
        }
        if (!signal) await page.waitForTimeout(1000);
      }
      if (!signal) {
        const message = ((await errorText.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
        console.log(`[mozambique] ${name}: attempt ${attempt} rejected — ${message || '(no error text)'}`);
        if (/processing|another request|wait/i.test(message)) {
          await page.waitForTimeout(3000);
          continue;
        }
        if (message) break;
      }
    }
    if (signal) accepted += 1;
    console.log(`[mozambique] ${name}${src ? `/${src}` : ''}: ${signal || 'no acceptance signal'}`);
  }
  console.log(`[mozambique] ${accepted}/${inputCount} upload slot(s) confirmed by the page`);

  try {
    writeFileSync('.logs/mozambique-doc-page.html', await page.content());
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

  // Laos renders this control as <input type="button" value="Save & Continue" onclick="final_submit(1)">
  // with no id, so a :has-text() button selector can never match it.
  const continueBtn = page
    .locator('#save_continue_btn:visible, #final_submit:visible, input[type="button"][value="Save & Continue"]:visible, '
      + 'input[type="submit"][value="Save & Continue"]:visible, input[type="button"][value="Continue"]:visible, '
      + 'button:visible:has-text("Save & Continue"), button:visible:has-text("Continue")')
    .first();
  await continueBtn.click({ timeout: 10_000 }).catch(async () => {
    console.log("[mozambique] continue click timed out — dispatching the control own click in-page");
    await page
      .evaluate(() => {
        const el = document.querySelector('input[value="Save & Continue"]') as HTMLElement | null;
        el?.click();
      })
      .catch(() => {});
  });
  await page.waitForURL(/visa-payment/, { timeout: 90_000 }).catch(() => {});
  if (!/visa-payment/.test(page.url())) {
    const pageText = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
    throw new Error(`Document page did not advance to payment. url=${page.url()} text=${pageText.slice(0, 600)}`);
  }
  console.log(`[mozambique] payment page: ${page.url()}`);

  const feeHeading = page.getByRole('heading', { name: /pay|processing fee|visa fee/i }).first();
  console.log(`[mozambique] fee heading visible: ${await feeHeading.isVisible().catch(() => false)}`);
  await expect(feeHeading, 'Payment page has no fee heading').toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(EMAIL).first(), 'Payment page does not show the applicant email').toBeVisible({ timeout: 15_000 });

  // ── Checkpoint: payment ──────────────────────────────────────────────────
  await page.waitForTimeout(1000);
  await capturescreenshot(page, '09-payment-page');
  await checkStage('payment');
});
// =====================================
// SECTION: Status Check
// =====================================
// Read-only application status verification (lookup only). Order ids, passport
// numbers and expected page text come from tests/status-verifications.json
// under portals["ethiopia-e-visa"] — nothing is hard-coded in this block.

type StatusEntry = {
    orderId: string;
    passportNumber: string;
    expectedStatus: string | string[];
};

type StatusPortalBlock = {
    baseUrl: string;
    lookupUrls: string[];
    resultSelector?: string;
    entries: StatusEntry[];
};

const STATUS_ORDER_SELECTORS = [
    '#application_id_status',
    '#temporary_application_id',
    '#application_id',
    '#order_id',
    'input[name="application_id_status"]',
    'input[name="temporary_application_id"]',
    'input[name="application_id"]',
    'input[name="order_id"]',
];

const STATUS_PASSPORT_SELECTORS = [
    '#passport_no_status',
    '#passport_no',
    'input[name*="passport" i]',
    'input[id*="passport" i]',
];

const STATUS_CAPTCHA_SELECTORS = [
    '#chk',
    '#captcha',
    '#captcha_2',
    'input[name*="captcha" i]',
    'input[id*="captcha" i]',
];

const STATUS_SUBMIT_SELECTORS = [
    '#check_status_btn',
    '#check_status',
    '[name="check_status"]',
    'button:has-text("Check Status")',
    'button:has-text("Check Visa Status")',
    'button:has-text("Track Application")',
    'input[type="submit"]',
];

async function firstStatusVisible(root: any, selectors: string[]) {
    for (const selector of selectors) {
        const loc = root.locator(selector).first();
        if (await loc.isVisible({ timeout: 1500 }).catch(() => false)) return loc;
    }
    return null;
}

test.describe('Mozambique Visa status verification', () => {
    test.describe.configure({ retries: 0 });

    // @section: Status Check
    test('checks each order id + passport number and asserts the status shown on the page', async ({ page }) => {
        test.setTimeout(600_000);

        const dataPath = path.resolve(process.cwd(), 'tests', 'status-verifications.json');
        const raw = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
        const portalBlock: StatusPortalBlock | undefined = raw?.portals?.['mozambique-evisa'];
        expect(portalBlock, 'No "bahrain-visas" block in tests/status-verifications.json').toBeTruthy();

        const block = portalBlock as StatusPortalBlock;
        const baseUrl = block.baseUrl;
        const lookupUrls = Array.isArray(block.lookupUrls) && block.lookupUrls.length > 0
            ? block.lookupUrls
            : ['/application-status/'];
        const entries = Array.isArray(block.entries) ? block.entries : [];
        expect(entries.length, 'No status verification entries configured').toBeGreaterThan(0);

        const resultSelector =
            block.resultSelector ||
            '#bottom_div_process:visible, #bottom_div_success:visible, #bottom_div_cancel:visible, #bottom_div_reject:visible, #bottom_div_close:visible';
        const failures: string[] = [];

        for (const entry of entries) {
            for (const lookupPath of lookupUrls) {
                const url = `${baseUrl}${lookupPath}`;
                const tab = await page.context().newPage();
                try {
                    // The portal sits behind a redirect + rate limiter: a burst of lookups can come
                    // back as a non-2xx instead of the form. Retry a couple of times before failing.
                    let response: any = null;
                    let lastError = '';
                    for (let attempt = 1; attempt <= 3; attempt++) {
                        try {
                            response = await tab.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
                            const status = response?.status() ?? 0;
                            if (status > 0 && status < 400) break;
                            lastError = `HTTP ${status}`;
                        } catch (error) {
                            lastError = String(error).split('\n')[0];
                        }
                        if (attempt < 3) {
                            console.warn(`[status] ${url}: ${lastError} — retrying in 5s`);
                            await tab.waitForTimeout(5_000);
                        }
                    }
                    const finalStatus = response?.status() ?? 0;
                    expect(finalStatus > 0 && finalStatus < 400, `${url} did not load (${lastError})`).toBe(true);
                    try {
                        await tab.waitForLoadState('networkidle', { timeout: 5_000 });
                    } catch {
                        /* the page keeps long-polling */
                    }

                    const orderInput = await firstStatusVisible(tab, STATUS_ORDER_SELECTORS);
                    expect(orderInput, `No order id input on ${url}`).not.toBeNull();
                    await orderInput!.fill(entry.orderId);

                    const passportInput = await firstStatusVisible(tab, STATUS_PASSPORT_SELECTORS);
                    if (passportInput) {
                        await passportInput.fill(entry.passportNumber);
                    }

                    const captchaInput = await firstStatusVisible(tab, STATUS_CAPTCHA_SELECTORS);
                    if (captchaInput) {
                        const tagName = await captchaInput.evaluate((el: HTMLElement) => el.tagName.toLowerCase()).catch(() => '');
                        const inputType = await captchaInput.evaluate((el: HTMLInputElement) => (el.type || '').toLowerCase()).catch(() => '');
                        if (tagName === 'input' && (inputType === 'checkbox' || inputType === 'radio')) {
                            await captchaInput.check().catch(() => {});
                        } else {
                            // window.captcha_text is the expected code, triple base64-encoded.
                            let code = '';
                            for (let attempt = 0; attempt < 20 && !code; attempt++) {
                                code = await tab
                                    .evaluate(() => {
                                        const raw = (window as any).captcha_text;
                                        if (!raw) return '';
                                        let v = String(raw);
                                        for (let i = 0; i < 3; i++) {
                                            try {
                                                v = atob(v);
                                            } catch {
                                                return '';
                                            }
                                        }
                                        return v.trim();
                                    })
                                    .catch(() => '');
                                if (!code) await tab.waitForTimeout(500);
                            }
                            if (code) {
                                await captchaInput.fill(code).catch(() => {});
                            } else {
                                console.warn(`[status] captcha_text not available on ${url}`);
                            }
                        }
                    }

                    const submitBtn = await firstStatusVisible(tab, STATUS_SUBMIT_SELECTORS);
                    expect(submitBtn, `No status submit control on ${url}`).not.toBeNull();

                    const urlBefore = tab.url();
                    const popupPromise = tab.waitForEvent('popup', { timeout: 10_000 }).catch(() => null);
                    const navPromise = tab
                        .waitForURL((u) => u.toString() !== urlBefore, { timeout: 10_000 })
                        .then(() => 'navigated' as const)
                        .catch(() => 'none' as const);
                    await submitBtn!.click();

                    const outcome = await Promise.race([
                        popupPromise.then((p) => ({ popup: p, navigated: false })),
                        navPromise.then((state) => ({ popup: null as any, navigated: state === 'navigated' })),
                    ]);

                    let captureTarget: any = tab;
                    if (outcome.popup) {
                        captureTarget = outcome.popup;
                        try {
                            await captureTarget.waitForLoadState('domcontentloaded', { timeout: 30_000 });
                        } catch {
                            /* continue */
                        }
                    }
                    try {
                        await captureTarget.waitForLoadState('networkidle', { timeout: 5_000 });
                    } catch {
                        /* continue */
                    }
                    await captureTarget.waitForTimeout(1_500);

                    const visibleResults = captureTarget.locator(resultSelector);
                    await visibleResults.first().waitFor({ state: 'visible', timeout: 20_000 }).catch(() => {});
                    const resultText = (((await visibleResults.allInnerTexts().catch(() => [])) || []).join(' '))
                        .replace(/\s+/g, ' ')
                        .trim();
                    const expectedVariants = Array.isArray(entry.expectedStatus)
                        ? entry.expectedStatus
                        : [entry.expectedStatus];
                    const matchedVariant = expectedVariants.find((variant) =>
                        new RegExp(variant.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(resultText)
                    );
                    const matched = matchedVariant !== undefined;
                    console.log(
                        `[status] ${entry.orderId} / ${entry.passportNumber} on ${lookupPath} => "${resultText}" (expected: ${expectedVariants.join(' | ')})`
                    );

                    const assertionSlug = matchedVariant
                        ? matchedVariant.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
                        : '';
                    const captureName =
                        `status-${entry.orderId}-${entry.passportNumber}-${lookupPath.replace(/[^a-z0-9]+/gi, '')}` +
                        (assertionSlug ? `-assertion-${assertionSlug}` : '');
                    await capturescreenshot(
                        captureTarget,
                        captureName,
                        test.info().file ? String(test.info().file!).split('/').pop()!.split('\\').pop()!.replace(/\.(spec|test)\.(ts|js)$/i, '') : undefined
                    );

                    if (!matched) {
                        failures.push(
                            `Order ${entry.orderId} / passport ${entry.passportNumber} on ${lookupPath}: expected ${expectedVariants.join(' | ')}, page showed "${resultText || '(no visible result)'}"`
                        );
                    }

                    if (outcome.popup && !outcome.popup.isClosed()) {
                        await outcome.popup.close().catch(() => {});
                    }
                } finally {
                    if (!tab.isClosed()) await tab.close().catch(() => {});
                }
            }
        }

        expect(failures, failures.join('\n')).toEqual([]);
    });
});

// =====================================
// SECTION: Contact Us
// =====================================
test.describe('Mozambique E-Visa contact form', () => {
  test.describe.configure({ retries: 0 });

  test('sends one inquiry and displays confirmation', async ({ page }) => {
    const { submitContactUsForm } = await import('../../utils/contactUs');
    const result = await submitContactUsForm(page, 'mozambique-evisa');
    expect(result.status, result.reason || 'Mozambique E-Visa Contact Us submission failed').toBe('PASS');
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
// // Run alone with: npx playwright test mozambique-evisa --grep "Watch Page"
// test.describe('Watch Page', () => {
//   test.describe.configure({ retries: 0 });
// 
//   test('posts one comment on the video watch page', async ({ page }) => {
//     const { submitWatchPageComment } = await import('../../utils/watchPage');
//     const result = await submitWatchPageComment(page, 'mozambique-evisa');
//     expect(result.status, result.reason || 'Mozambique E-Visa watch page comment failed').toBe('PASS');
//   });
// });
