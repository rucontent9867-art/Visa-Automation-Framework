import { test, expect, capturescreenshot, verifyDirectUrls, extractOrderId } from '../../utils/baseTest';
import { getArrivalDate, getDepartureDate, getDateOfBirth, getPassportExpiryDate, getPassportIssueDate } from '../../utils/date';
import { writeFileSync, readFileSync } from 'fs';
import path from 'path';

// ── Portal facts (verified statically 2026-11-28 from the live pages) ───────
// /visa-status/ : form name="registration" class="status_form" → #application_id_status + #passport_no_status
//                 + #chk (name=captcha_code_status) + button name="check_status" onclick="visastatus()".
//                 (/track-application/ and /application-status/ are 404 here.)
// /complete-partially/: #temporary_application_id + #chk + button name="complete_partially_filled",
//                 redirects to /registration/?a=edit&o=<b64>, /document-upload/<b64>/ or /visa-payment/<b64>/?n=<nationality>.
// Captcha: captcha_text === btoa(btoa(btoa(#chk))); the verifier decodes the page global.
// Registration: #name, #email_id, #phn_num (intl-tel), #yr_arrival/#mon_arrival/#day_arrival, #yr_departure…,
//               #nationality_gen (India = 30), #chk, [data-cnt="reg"].
// Applicant block is a 3-step wizard: input.step_2_show_btn[value=Next] then input.step_3_show_btn[value=Next];
// .show_step_3{display:none} but its fields (accomodation_0, destination_0, accomodation_address_0,
// accommodation_phone_0) are validated, so they are set through the DOM. Submit is #register_data
// (#submit_btn_text switches from "Submit & Preview" to "Confirm & Submit").
const PORTAL = 'https://japan-e-visa.info';
const LOOKUP_URLS = [`${PORTAL}/visa-status/`, `${PORTAL}/complete-partially/`];
const PASSPORT = '111';
const NAME = 'nnnna';
const SURNAME = 'na';
const EMAIL = 'dm443790@gmail.com';
const PHONE = '9876543210';
const INDIA = '30';

test('japan-e-visa.info — Japan Visa Application', async ({ page, waitForCaptcha, getUploadFile }) => {
  test.setTimeout(360_000);

  const captchaPromise = waitForCaptcha(page);

  const response = await page.goto(`${PORTAL}/registration/`);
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
    if (pick) console.log(`[japan] visa type: ${pick.text} (${pick.value})`);
  }

  const nextStep = async (selector: string, label: string) => {
    const btn = page.locator(`${selector}:visible`).first();
    const target = (await btn.count()) ? btn : page.locator(`input[value="${label}"]:visible`).first();
    if (await target.count()) {
      await target.click({ timeout: 15_000 }).catch((e) => console.log(`[japan] ${label} click: ${String(e).split('\n')[0]}`));
      await page.waitForTimeout(1500);
    } else {
      console.log(`[japan] no ${label} control found`);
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

  // Sweep: anything the release added and left empty.
  const applicantFields = page.locator('[id$="_0"]');
  for (let i = 0; i < await applicantFields.count(); i++) {
    const field = applicantFields.nth(i);
    const id = await field.getAttribute('id').catch(() => null);
    if (!id || /^(day_|mon_|yr_|nationality_gen|visa_type_0)/.test(id)) continue;
    if (await field.evaluate((el) => (el as HTMLInputElement).value).catch(() => 'x')) continue;
    const isSelect = await field.evaluate((el) => el instanceof HTMLSelectElement).catch(() => false);
    await setField(`#${id}`, isSelect ? '' : 'testing');
  }

  try {
    writeFileSync('.logs/japan-applicant.html', await page.content());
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
  if (!(await orderVisible())) {
    const errors = await page
      .locator('.err_spn, .invalid-input, .error, .text-danger')
      .allInnerTexts()
      .catch(() => [] as string[]);
    const shown = errors.map((t) => t.trim()).filter(Boolean).slice(0, 12);
    const body = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
    try {
      writeFileSync('.logs/japan-preview-stage.html', await page.content());
    } catch {
      // evidence only
    }
    console.log(`[japan] preview blocked. visible errors: ${shown.join(' | ') || '(none)'}`);
    if (!/submit & preview/i.test(body)) {
      console.log('[japan] the page already left the applicant form (button text changed)');
    }
    throw new Error(`Submit & Preview did not produce an order id. url=${page.url()} errors=${shown.join(' | ')}`);
  }

  const orderId = (
    (await extractOrderId(page, '#order_id_spn, .temp_app_id_spn, [data-order-id]')) ||
    (await page.locator('#order_id_spn, .temp_app_id_spn').first().innerText().catch(() => ''))
  ).trim();
  expect(orderId, 'Portal did not show an Order ID on the preview page').not.toBe('');
  console.log(`[japan] order id: ${orderId}`);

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
  console.log(`[japan] document page: ${page.url()}`);

  // ── Upload documents ─────────────────────────────────────────────────────
  const uploadFile = getUploadFile();
  const fileInputs = page.locator('input.document_change, input[type="file"]');
  await fileInputs.first().waitFor({ state: 'attached', timeout: 45_000 }).catch(() => {});

  const panels = page.locator('.panel-heading, .accordion-toggle');
  for (let i = 0; i < await panels.count(); i++) {
    await panels.nth(i).click().catch(() => {});
    await page.waitForTimeout(300);
  }

  const inputCount = await fileInputs.count();
  console.log(`[japan] document page shows ${inputCount} upload slot(s)`);
  let accepted = 0;
  for (let i = 0; i < inputCount; i++) {
    const input = fileInputs.nth(i);
    const name = (await input.getAttribute('name').catch(() => null)) ?? `slot${i}`;
    const src = (await input.getAttribute('data-src').catch(() => null)) ?? '';
    await input.setInputFiles(uploadFile).catch((e) => console.log(`[japan] ${name}: attach failed — ${String(e).split('\n')[0]}`));
    let signal = '';
    for (let attempt = 0; attempt < 20 && !signal; attempt++) {
      const flag = page.locator(src ? `#${name}_uplod_${src}` : `[id^="${name}_uplod_"]`).first();
      if (await flag.count()) {
        const value = await flag.inputValue().catch(() => '');
        if (value === '1' || value === 'true') signal = 'flag';
      }
      if (!signal) {
        const sectionText = await input
          .evaluate((el) => {
            const box = el.closest('.upload-container, .file-upload, .form-group, .row, .panel') as HTMLElement | null;
            return (box?.innerText ?? '').slice(0, 400);
          })
          .catch(() => '');
        if (/✓\s*uploaded|uploaded successfully/i.test(sectionText)) signal = 'marker';
      }
      if (!signal) await page.waitForTimeout(1000);
    }
    if (signal) accepted += 1;
    console.log(`[japan] ${name}${src ? `/${src}` : ''}: ${signal || 'no acceptance signal'}`);
  }
  console.log(`[japan] ${accepted}/${inputCount} upload slot(s) confirmed by the page`);

  try {
    writeFileSync('.logs/japan-doc-page.html', await page.content());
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

  const continueBtn = page
    .locator('#save_continue_btn:visible, #final_submit:visible, button:visible:has-text("Save & Continue"), button:visible:has-text("Continue")')
    .first();
  await continueBtn.click({ timeout: 30_000 });
  await page.waitForURL(/visa-payment/, { timeout: 90_000 }).catch(() => {});
  if (!/visa-payment/.test(page.url())) {
    const pageText = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
    throw new Error(`Document page did not advance to payment. url=${page.url()} text=${pageText.slice(0, 600)}`);
  }
  console.log(`[japan] payment page: ${page.url()}`);

  const feeHeading = page.getByRole('heading', { name: /pay visa processing fee/i }).first();
  await expect(feeHeading, 'Payment page heading is missing').toBeVisible({ timeout: 30_000 });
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
// under portals["japan-e-visa"] — nothing is hard-coded in this block.

type StatusEntry = {
    orderId: string;
    passportNumber: string;
    // One text, or several acceptable variants (e.g. Progress / Processing).
    expectedStatus: string | string[];
};

type PortalBlock = {
    baseUrl: string;
    lookupUrls: string[];
    resultSelector?: string;
    entries: StatusEntry[];
};

const ORDER_INPUT_SELECTORS = [
    '#application_id_status',
    '#temporary_application_id',
    '#application_id',
    '#order_id',
    'input[name="application_id_status"]',
    'input[name="temporary_application_id"]',
    'input[name="application_id"]',
    'input[name="order_id"]',
];

const PASSPORT_INPUT_SELECTORS = [
    '#passport_no_status',
    '#passport_no',
    'input[name*="passport" i]',
    'input[id*="passport" i]',
];

const CAPTCHA_INPUT_SELECTORS = [
    '#chk',
    '#captcha',
    '#captcha_2',
    'input[name*="captcha" i]',
    'input[id*="captcha" i]',
];

const SUBMIT_SELECTORS = [
    '#check_status_btn',
    '#check_status',
    '[name="check_status"]',
    '#complete_partially_btn',
    '#complete_partial_btn',
    '[name="complete_partially_filled"]',
    '#complete_btn',
    'button:has-text("Check Status")',
    'button:has-text("Check Visa Status")',
    'button:has-text("Check Application Status")',
    'button:has-text("Track Application")',
    'button:has-text("Complete Partially")',
    'input[type="submit"]',
];

async function firstVisible(root: any, selectors: string[]) {
    for (const selector of selectors) {
        const loc = root.locator(selector).first();
        if (await loc.isVisible({ timeout: 1500 }).catch(() => false)) return loc;
    }
    return null;
}

test.describe('Japan E Visa status verification', () => {
    test.describe.configure({ retries: 0 });

    // @section: Status Check
    test('checks each order id + passport number and asserts the status shown on the page', async ({ page }) => {
        test.setTimeout(600_000);

        const dataPath = path.resolve(process.cwd(), 'tests', 'status-verifications.json');
        const raw = JSON.parse(readFileSync(dataPath, 'utf8'));
        const portalBlock: PortalBlock | undefined = raw?.portals?.['japan-e-visa'];
        expect(portalBlock, 'No "japan-e-visa" block in tests/status-verifications.json').toBeTruthy();

        const block = portalBlock as PortalBlock;
        const baseUrl = block.baseUrl;
        const lookupUrls = Array.isArray(block.lookupUrls) && block.lookupUrls.length > 0
            ? block.lookupUrls
            : ['/visa-status/'];
        const entries = Array.isArray(block.entries) ? block.entries : [];
        expect(entries.length, 'No status verification entries configured').toBeGreaterThan(0);

        // The portal keeps every status block in the DOM and only reveals the one matching
        // the lookup, so the assert must read the *visible* result container (hidden
        // templates also contain the words "under review", "Cancelled", …).
        const resultSelector =
            block.resultSelector ||
            '#bottom_div:visible, #bottom_div_up:visible, #bottom_div_down_up:visible, #bottom_div_close:visible, #bottom_div_reject:visible';
        const failures: string[] = [];

        // One row at a time: open the lookup page, fill, verify, capture, then the next row.
        for (const entry of entries) {
            for (const lookupPath of lookupUrls) {
                const url = `${baseUrl}${lookupPath}`;
                const tab = await page.context().newPage();
                try {
                    const response = await tab.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
                    expect(response?.status(), `${url} did not load`).toBe(200);
                    try {
                        await tab.waitForLoadState('networkidle', { timeout: 5_000 });
                    } catch {
                        /* the page keeps long-polling */
                    }

                    const orderInput = await firstVisible(tab, ORDER_INPUT_SELECTORS);
                    expect(orderInput, `No order id input on ${url}`).not.toBeNull();
                    await orderInput!.fill(entry.orderId);

                    const passportInput = await firstVisible(tab, PASSPORT_INPUT_SELECTORS);
                    if (passportInput) {
                        await passportInput.fill(entry.passportNumber);
                    }

                    const captchaInput = await firstVisible(tab, CAPTCHA_INPUT_SELECTORS);
                    if (captchaInput) {
                        const tagName = await captchaInput.evaluate((el: HTMLElement) => el.tagName.toLowerCase()).catch(() => '');
                        const inputType = await captchaInput.evaluate((el: HTMLInputElement) => (el.type || '').toLowerCase()).catch(() => '');
                        if (tagName === 'input' && (inputType === 'checkbox' || inputType === 'radio')) {
                            await captchaInput.check().catch(() => {});
                        } else {
                            // The portal exposes the expected code as window.captcha_text, triple
                            // base64-encoded (captcha_check compares btoa(btoa(btoa(input)))).
                            // Read and decode the page's own value — no OCR/extension needed.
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

                    const submitBtn = await firstVisible(tab, SUBMIT_SELECTORS);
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

                    // Read the status the lookup actually revealed, then compare it against
                    // the expected text or any accepted variant (Progress / Processing, …).
                    // Some statuses show two panels at once ("is in Processing" headline plus
                    // the order table with "Visa Satus SUCCESS"), so read every visible panel.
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

        // Every row ran; report all mismatches together instead of stopping at the first.
        expect(failures, failures.join('\n')).toEqual([]);
    });
});

// =====================================
// SECTION: Contact Us
// =====================================
test.describe('Japan E Visa contact form', () => {
  test.describe.configure({ retries: 0 });

  test('sends one inquiry and displays confirmation', async ({ page }) => {
    const { submitContactUsForm } = await import('../../utils/contactUs');
    const result = await submitContactUsForm(page, 'japan-e-visa');
    expect(result.status, result.reason || 'Japan E Visa Contact Us submission failed').toBe('PASS');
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
// // Run alone with: npx playwright test japan-e-visa --grep "Watch Page"
// test.describe('Watch Page', () => {
//   test.describe.configure({ retries: 0 });
// 
//   test('posts one comment on the video watch page', async ({ page }) => {
//     const { submitWatchPageComment } = await import('../../utils/watchPage');
//     const result = await submitWatchPageComment(page, 'japan-e-visa');
//     expect(result.status, result.reason || 'Japan E-Visa watch page comment failed').toBe('PASS');
//   });
// });
