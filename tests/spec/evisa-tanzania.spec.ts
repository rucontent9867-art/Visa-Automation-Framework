import { test, expect, capturescreenshot, verifyDirectUrls, extractOrderId } from '../../utils/baseTest';
import { getArrivalDate, getDepartureDate, getDateOfBirth, getPassportExpiryDate, getPassportIssueDate } from '../../utils/date';
import { appendFileSync, mkdirSync, writeFileSync, readFileSync } from 'fs';
import path from 'path';

// ── Portal facts (verified statically 2026-11-28 from the live pages) ───────
// /application-status/ : #application_id_status (single-quoted id + name attr) + #passport_no_status + #chk + #check_status_btn(name="check_status")
// /complete-partially/: #temporary_application_id + #chk + #complete_btn(name="complete_partially_filled")
// Both check the captcha as captcha_text === btoa(btoa(btoa(#chk))); the verifier decodes
// the page global `captcha_text`. Stage redirects: /application/?a=edit&o=<b64> (preview),
// /document-upload/<b64>/ (documents), /visa-payment/<b64> (payment).
// Registration: #name, #email_id, #phn_num, #yr_arrival/#mon_arrival/#day_arrival, #nationality_gen=30,
// #chk, [data-cnt="reg"]. Applicant block: #givenname_0, #middlename_0, #surname_0, DOB, #gender_0, #pass_no_0,
// #nationality_0, #visa_type_0 (release), #register_data (Submit & Preview → Confirm & Submit).
const PORTAL = 'https://evisa-tanzania.it.com';
const LOOKUP_URLS = [
  `${PORTAL}/application-status/`,
  `${PORTAL}/complete-partially/`,
];
const PASSPORT = '111';
const NAME = 'Rupesh';
const SURNAME = 'testing';
const EMAIL = 'dm443790@gmail.com';
const PHONE = '9876543210';
const INDIA = '30';

test('evisa-tanzania.it.com — Tanzania Visa Application', async ({ page, waitForCaptcha, getUploadFile }) => {
  test.setTimeout(240_000);
  // Bounded actions: a field hidden behind a rebuild or the AJAX overlay must fail in seconds,
  // not spend the whole 300s budget in 15s action timeouts (the previous run did exactly that).
  page.setDefaultTimeout(10_000);

  const startedAt = Date.now();
  try {
    mkdirSync('.logs', { recursive: true });
    writeFileSync('.logs/tanzania-trace.log', '');
  } catch {
    // trace is evidence only
  }
  // The last two runs died on the test timeout with no timeline to show where the 300s went
  // (the runner keeps no stdout), so every phase is persisted as well as printed: a timeout
  // now leaves the exact phase it stalled in.
  const mark = (label: string) => {
    const line = `[tanzania] ${label} (+${Math.round((Date.now() - startedAt) / 1000)}s)`;
    console.log(line);
    try {
      appendFileSync('.logs/tanzania-trace.log', `${new Date().toISOString()} ${line}
`);
    } catch {
      // trace is evidence only
    }
  };

  // The portal covers the form with #myModalajx while an AJAX rebuild runs. Acting through it
  // only burns action timeouts. The element also exists in normal flow, so treat it as blocking
  // only when it actually spans most of the viewport, and wait a short, bounded time.
  const waitForPortalIdle = async () => {
    const blocks = await page
      .evaluate(() => {
        const el = document.querySelector('#myModalajx') as HTMLElement | null;
        if (!el) return false;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
        const r = el.getBoundingClientRect();
        return r.width >= window.innerWidth * 0.5 && r.height >= window.innerHeight * 0.5;
      })
      .catch(() => false);
    if (!blocks) return;
    mark('portal AJAX overlay is covering the form; waiting for it to clear');
    await page
      .waitForFunction(() => {
        const el = document.querySelector('#myModalajx') as HTMLElement | null;
        if (!el) return true;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return true;
        const r = el.getBoundingClientRect();
        return r.width < window.innerWidth * 0.5 || r.height < window.innerHeight * 0.5;
      }, undefined, { timeout: 10_000 })
      .catch(() => mark('portal AJAX overlay still covering after 10s; continuing'));
  };

  // The portal announces the temporary order id in an alert; Playwright would otherwise dismiss it
  // silently. Log it so a blocked submit and a created order are distinguishable in the log.
  page.on('dialog', async (dialog) => {
    console.log(`[tanzania] dialog (${dialog.type()}): ${dialog.message()}`);
    await dialog.accept().catch(() => {});
  });

  // 1. Captcha listener before navigation
  const captchaPromise = waitForCaptcha(page);

  // 2. Navigate to application form
  const response = await page.goto(`${PORTAL}/application/`);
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
  await page.locator('button[data-cnt="reg"]:visible, [data-cnt="reg"]:visible').first().click();
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  await page.locator('#givenname_0').waitFor({ state: 'visible', timeout: 45_000 });
  mark('registered; applicant block visible');

  // ── Applicant details ────────────────────────────────────────────────────
  // Nationality + visa type rebuild the block over AJAX, so they go first.
  await page.waitForFunction(() => {
    const s = document.querySelector('#nationality_0') as HTMLSelectElement | null;
    return !!s && s.options.length > 1;
  }, undefined, { timeout: 20_000 });
  await page.locator('#nationality_0').selectOption(INDIA, { timeout: 10_000 });

  const visaType = page.locator('#visa_type_0');
  await page.waitForFunction(() => {
    const s = document.querySelector('#visa_type_0') as HTMLSelectElement | null;
    return !!s && s.options.length > 1;
  }, undefined, { timeout: 30_000 });
  const visaOptions = await visaType.evaluate((el) =>
    Array.from((el as HTMLSelectElement).options).map((o) => ({ value: o.value, text: (o.textContent ?? '').trim() }))
  );
  const chosenVisa = visaOptions.find((o) => o.value && /tourist|holiday/i.test(o.text)) ?? visaOptions.find((o) => o.value);
  if (!chosenVisa) throw new Error('Tanzania visa type select had no selectable option');
  await visaType.selectOption(chosenVisa.value, { timeout: 10_000 });
  console.log(`[tanzania] visa type: ${chosenVisa.text} (${chosenVisa.value})`);
  await page.waitForTimeout(3000);
  await waitForPortalIdle();
  mark('nationality and visa type selected');

  // Only touch controls that are actually visible and enabled: the spouse block is rendered
  // with display:none, and acting on those hidden fields is what drained the previous run.
  const fillIfPresent = async (selector: string, value: string) => {
    const locator = page.locator(selector).first();
    if (!(await locator.count().catch(() => 0))) return false;
    if (!(await locator.isVisible().catch(() => false))) return false;
    if (!(await locator.isEnabled().catch(() => false))) return false;
    if (await locator.evaluate((el) => el instanceof HTMLSelectElement).catch(() => false)) {
      // A value the rendered list does not contain would wait out the select action timeout.
      if (!(await locator.locator(`option[value="${value}"]`).count().catch(() => 0))) return false;
      await locator.selectOption(value, { timeout: 5_000 }).catch(() => {});
      return true;
    }
    if (await locator.evaluate((el) => (el as HTMLInputElement).readOnly).catch(() => false)) return false;
    if (!(await locator.inputValue().catch(() => ''))) {
      await locator.fill(value, { timeout: 5_000 }).catch(() => {});
    }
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
  await fillIfPresent('#middlename_0', 'testing');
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

  // Anything the visa-type release added and left empty. Snapshot the ids first: the block can
  // rebuild mid-loop, and re-reading count() each iteration walked detached nodes.
  await waitForPortalIdle();
  const dynamicTextIds = await page
    .locator('#applicant_d_0 input[type="text"], #collapse_0 input[type="text"]')
    .evaluateAll((els) => els.map((e) => (e as HTMLInputElement).id).filter(Boolean))
    .catch(() => [] as string[]);
  for (const id of Array.from(new Set(dynamicTextIds))) {
    if (['givenname_0', 'surname_0', 'middlename_0', 'pass_no_0'].includes(id)) continue;
    const field = page.locator(`#${id}`).first();
    if (!(await field.isVisible().catch(() => false))) continue;
    if (await field.inputValue().catch(() => '')) continue;
    const value = /phone|tel|mobile/i.test(id) ? PHONE : /email/i.test(id) ? EMAIL : 'testing';
    await field.fill(value, { timeout: 5_000 }).catch(() => {});
  }
  const dynamicSelectIds = await page
    .locator('#applicant_d_0 select, #collapse_0 select')
    .evaluateAll((els) => els.map((e) => (e as HTMLSelectElement).id).filter(Boolean))
    .catch(() => [] as string[]);
  for (const id of Array.from(new Set(dynamicSelectIds))) {
    if (/^(day_|mon_|yr_|nationality_0$|visa_type_0$)/.test(id)) continue;
    const select = page.locator(`#${id}`).first();
    if (!(await select.isVisible().catch(() => false))) continue;
    if (await select.inputValue().catch(() => '')) continue;
    const options = select.locator('option:not([value=""]):not([disabled])');
    if (await options.count() > 0) {
      const value = await options.first().getAttribute('value').catch(() => null);
      if (value) {
        await select.selectOption(value, { timeout: 5_000 }).catch(() => {});
      }
    }
  }
  // A select can reveal/hide a block and clear text fields that were already filled, so re-apply
  // the known text values once after the dynamic pass (only visible, still-empty inputs).
  for (const [selector, value] of knownFields) {
    await fillIfPresent(selector, value);
  }
  mark('applicant fields filled');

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

  // Evidence for the next fix if this run is still blocked: every visible, still-empty control.
  const emptyControls = await page
    .locator('#applicant_d_0 input[type="text"], #applicant_d_0 select')
    .evaluateAll((els) =>
      els
        .filter((e) => {
          const el = e as HTMLInputElement | HTMLSelectElement;
          const box = el.getBoundingClientRect();
          return box.width > 0 && box.height > 0 && !(el.value || '').trim();
        })
        .map((e) => e.id)
    )
    .catch(() => [] as string[]);
  mark(`empty visible applicant controls: ${emptyControls.join(', ') || 'none'}`);

  // ── Submit & Preview ─────────────────────────────────────────────────────
  await waitForPortalIdle();
  await page.waitForTimeout(1000);
  await capturescreenshot(page, '02-application-detail-filled');
  mark('applicant block captured; submitting');
  const orderShown = () =>
    page.waitForFunction(() => {
      const el = document.querySelector('#order_id_spn') ?? document.querySelector('.temp_app_id_spn');
      return !!el && (el.textContent ?? '').trim().length > 0;
    }, undefined, { timeout: 25_000 }).then(() => true).catch(() => false);

  await page.locator('#register_data').click();
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  let gotOrder = await orderShown();

  if (!gotOrder) {
    // The portal answered with inline "Please fill ..." messages instead of an order: read them,
    // refill whatever is still empty, and submit once more before giving up.
    const errors = await page
      .locator('[id^="show_"]')
      .evaluateAll((els) => els.map((e) => `${e.id}=${(e.textContent ?? '').trim()}`).filter((t) => !t.endsWith('=')))
      .catch(() => [] as string[]);
    console.log(`[tanzania] submit blocked, inline errors: ${errors.join(' | ') || '(none)'}`);
    try {
      writeFileSync('.logs/tanzania-preview-fail.html', await page.content());
    } catch {
      // evidence only
    }
    const refill = page.locator('#applicant_d_0 input[type="text"], #collapse_0 input[type="text"]');
    for (let i = 0; i < await refill.count(); i++) {
      const field = refill.nth(i);
      const id = await field.getAttribute('id').catch(() => null);
      if (!id || ['givenname_0', 'surname_0', 'middlename_0', 'pass_no_0', 'name', 'email_id', 'phn_num'].includes(id)) continue;
      if (await field.inputValue().catch(() => '')) continue;
      const value = /phone|tel|mobile/i.test(id) ? PHONE : /email/i.test(id) ? EMAIL : 'testing';
      await field.fill(value).catch(() => {});
    }
    const refillSelects = page.locator('#applicant_d_0 select, #collapse_0 select');
    for (let i = 0; i < await refillSelects.count(); i++) {
      const select = refillSelects.nth(i);
      const id = await select.getAttribute('id').catch(() => null);
      if (!id || /^(day_|mon_|yr_|nationality_0$|visa_type_0$)/.test(id)) continue;
      if (await select.inputValue().catch(() => '')) continue;
      const options = select.locator('option:not([value=""]):not([disabled])');
      if (await options.count() > 0) {
        const value = await options.first().getAttribute('value').catch(() => null);
        if (value) await select.selectOption(value).catch(() => {});
      }
    }
    await page.locator('#register_data').click().catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    gotOrder = await orderShown();
  }

  if (!gotOrder) {
    const body = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
    throw new Error(`Portal never showed an Order ID. url=${page.url()} text=${body.slice(0, 700)}`);
  }

  const orderId = (
    (await extractOrderId(page, '#order_id_spn, .temp_app_id_spn, [data-order-id]')) ||
    (await page.locator('#order_id_spn, .temp_app_id_spn').first().innerText().catch(() => ''))
  ).trim();
  expect(orderId, 'Portal did not show an Order ID on the preview page').not.toBe('');
  console.log(`[tanzania] order id: ${orderId}`);
  // Restore the project's normal action budget for the lookup tabs and the payment flow; the
  // short 10s default above exists only to keep the applicant-form fill phase bounded.
  page.setDefaultTimeout(15_000);
  mark('preview order id captured');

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
  console.log(`[tanzania] document page: ${page.url()}`);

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
  console.log(`[tanzania] document page shows ${inputCount} upload slot(s)`);
  let accepted = 0;
  for (let i = 0; i < inputCount; i++) {
    const input = fileInputs.nth(i);
    const name = (await input.getAttribute('name').catch(() => null)) ?? `slot${i}`;
    const src = (await input.getAttribute('data-src').catch(() => null)) ?? '';
    await input.setInputFiles(uploadFile).catch((e) => console.log(`[tanzania] ${name}: attach failed — ${String(e).split('\n')[0]}`));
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
    console.log(`[tanzania] ${name}${src ? `/${src}` : ''}: ${signal || 'no acceptance signal'}`);
  }
  console.log(`[tanzania] ${accepted}/${inputCount} upload slot(s) confirmed by the page`);

  // Keep the real markup for the next fix; the page only exists per order.
  try {
    writeFileSync('.logs/tanzania-doc-page.html', await page.content());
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

  console.log(`[tanzania] payment page: ${page.url()}`);
  const feeText = page.getByText('Pay Application Processing Fee').first();
  console.log(`[tanzania] fee section visible: ${await feeText.isVisible().catch(() => false)}`);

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
// under portals["evisa-tanzania"] — nothing is hard-coded in this block.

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

test.describe('Evisa Tanzania status verification', () => {
    test.describe.configure({ retries: 0 });

    // @section: Status Check
    test('checks each order id + passport number and asserts the status shown on the page', async ({ page }) => {
        test.setTimeout(600_000);

        const dataPath = path.resolve(process.cwd(), 'tests', 'status-verifications.json');
        const raw = JSON.parse(readFileSync(dataPath, 'utf8'));
        const portalBlock: StatusPortalBlock | undefined = raw?.portals?.['evisa-tanzania'];
        expect(portalBlock, 'No "evisa-tanzania" block in tests/status-verifications.json').toBeTruthy();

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
                    const response = await tab.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
                    expect(response?.status(), `${url} did not load`).toBe(200);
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

// ── Contact form ─────────────────────────────────────────────────────────────
test.describe('Evisa Tanzania contact form', () => {
  test.describe.configure({ retries: 0 });

  test('sends one inquiry and displays confirmation', async ({ page }) => {
    const { submitContactUsForm } = await import('../../utils/contactUs');
    const result = await submitContactUsForm(page, 'evisa-tanzania');
    expect(result.status, result.reason || 'Evisa Tanzania Contact Us submission failed').toBe('PASS');
  });
});
