/**
 * Shared applicant-form helpers for the "registration -> applicant block -> document page"
 * portal generation (sa-evisa.com, taiwan-evisa.info, thai-evisa.info, togo-evisa.com …).
 *
 * Every helper here exists because a hard-coded value from a sibling portal cost a live
 * application: the applicant block is rendered from /api/ after Register, so its selects
 * are chosen by their visible label at runtime, and every fill is presence-guarded because
 * a field can be in the static markup yet absent from the rendered block.
 */
import type { Page } from '@playwright/test';

export const TEST_EMAIL = 'dm443790@gmail.com';
export const TEST_PHONE = '9876543214';

/** Fill a text field only if it is actually rendered and visible. */
export async function fillIfPresent(page: Page, selector: string, value: string): Promise<boolean> {
  const el = page.locator(selector).first();
  if (!(await el.count().catch(() => 0))) return false;
  if (!(await el.isVisible().catch(() => false))) return false;
  await el.fill(value).catch(() => {});
  return true;
}

/**
 * Choose an option by label from whatever list the portal rendered.
 * `prefer` picks the first matching label; otherwise the first real (non-placeholder) option.
 */
export async function pickOption(page: Page, selector: string, prefer?: RegExp): Promise<boolean> {
  const el = page.locator(selector).first();
  if (!(await el.count().catch(() => 0))) return false;
  const options = await el
    .locator('option')
    .evaluateAll((opts) =>
      opts.map((o) => ({
        value: (o as HTMLOptionElement).value,
        label: (o as HTMLOptionElement).textContent?.trim() || '',
      }))
    )
    .catch(() => [] as { value: string; label: string }[]);
  const real = options.filter(
    (o) => o.value && !/^-+$/.test(o.label) && !/^select\s/i.test(o.label)
  );
  const chosen = (prefer && real.find((o) => prefer.test(o.label))) || real[0];
  if (!chosen) return false;
  await el.selectOption(chosen.value).catch(() => {});
  return true;
}

/** Click a control only when it exists and is visible (a wizard step may not be rendered). */
export async function clickIfVisible(page: Page, selector: string): Promise<boolean> {
  const el = page.locator(selector).first();
  if (!(await el.count().catch(() => 0))) return false;
  if (!(await el.isVisible().catch(() => false))) return false;
  await el.click().catch(() => {});
  return true;
}

/**
 * The portal answers a rejected applicant block with "Please fill detail" inside
 * #show_<field>_<applicantId>. Read those, fill what they name, and report how many were
 * repaired so the caller can submit again instead of dying with no Order ID.
 */
export async function repairNamedFields(
  page: Page,
  passport: string,
  applicantId = '0'
): Promise<number> {
  const spans = await page
    .locator('[id^="show_"]')
    .evaluateAll((els) =>
      els
        .map((e) => ({
          id: e.id,
          text: (e.textContent || '').trim(),
          visible: !!(e as HTMLElement).offsetParent,
        }))
        .filter((s) => s.visible && s.text)
    )
    .catch(() => [] as { id: string; text: string; visible: boolean }[]);
  if (!spans.length) return 0;

  const fieldIds = Array.from(
    new Set(
      spans
        .map((s) => s.id.replace(/^show_/, ''))
        .map((f) => (f.endsWith(`_${applicantId}`) ? f : `${f}_${applicantId}`))
    )
  );

  let repaired = 0;
  for (const fieldId of fieldIds) {
    const selector = `#${fieldId}`;
    const tagName = await page
      .locator(selector)
      .first()
      .evaluate((e) => e.tagName.toLowerCase())
      .catch(() => '');
    if (!tagName) continue;

    if (tagName === 'select') {
      if (await pickOption(page, selector)) repaired++;
      continue;
    }
    if (tagName !== 'input' && tagName !== 'textarea') continue;

    const type = await page
      .locator(selector)
      .first()
      .evaluate((e) => (e as HTMLInputElement).type)
      .catch(() => 'text');
    if (type === 'file' || type === 'checkbox' || type === 'radio' || type === 'hidden') continue;

    const value = /email/i.test(fieldId)
      ? TEST_EMAIL
      : /phone|tel/i.test(fieldId)
        ? TEST_PHONE
        : /amount|funds/i.test(fieldId)
          ? '5000'
          : /pass_no/i.test(fieldId)
            ? passport
            : /dob|date/i.test(fieldId)
              ? '01-01-2000'
              : 'testing';
    if (await fillIfPresent(page, selector, value)) repaired++;
  }
  console.log(
    `Repair pass filled ${repaired} named field(s): ${spans.map((s) => s.text).join(' | ')}`
  );
  return repaired;
}

/**
 * Fill every visible, empty, required-looking input/select in the rendered applicant block.
 * The block is rebuilt from /api/ after Register and its live ids do not always match the
 * static markup, so this sweeps the DOM instead of trusting a hand-written field list.
 * Values are chosen by the field's own label/type; selects take their first real option.
 */
/**
 * Set a datepicker TEXT input (dd-mm-yyyy) through the DOM and fire the events its widget
 * listens for. Playwright's fill() leaves these widgets half-typed with their calendar open,
 * and the portal then refuses the submit with a generic "Please fill Detail".
 */
export async function setTextDate(page: Page, selector: string, value: string): Promise<boolean> {
  const el = page.locator(selector).first();
  if (!(await el.count().catch(() => 0))) return false;
  await el
    .evaluate((node, v) => {
      const input = node as HTMLInputElement;
      input.value = v;
      for (const type of ['input', 'change', 'keyup', 'blur']) {
        input.dispatchEvent(new Event(type, { bubbles: true }));
      }
    }, value)
    .catch(() => {});
  return true;
}

/** Close any datepicker that a date field opened. */
export async function dismissDatePicker(page: Page): Promise<void> {
  await page.keyboard.press('Escape').catch(() => {});
  await page.locator('body').click({ position: { x: 5, y: 5 }, force: true }).catch(() => {});
}

export async function sweepEmptyRequiredFields(page: Page, passport: string): Promise<number> {
  const targets = await page
    .evaluate(() => {
      const out: { id: string; name: string; tag: string; type: string; label: string }[] = [];
      document.querySelectorAll('input, select, textarea').forEach((node) => {
        const el = node as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
        if (el.disabled) return;
        const type = (el as HTMLInputElement).type || '';
        if (['file', 'hidden', 'checkbox', 'radio', 'submit', 'button'].includes(type)) return;
        const box = el.getBoundingClientRect();
        if (!box.width || !box.height) return;
        if ((el.value || '').trim()) return;
        const wrapper = el.closest('div');
        const label = wrapper?.querySelector('label')?.textContent?.trim() || '';
        out.push({
          id: el.id,
          name: el.getAttribute('name') || '',
          tag: el.tagName.toLowerCase(),
          type,
          label: label.slice(0, 60),
        });
      });
      return out;
    })
    .catch(() => [] as { id: string; name: string; tag: string; type: string; label: string }[]);

  let filled = 0;
  for (const t of targets.slice(0, 30)) {
    const selector = t.id
      ? `[id="${t.id.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`
      : t.name
        ? `[name="${t.name.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`
        : '';
    if (!selector) continue;
    if (t.tag === 'select') {
      if (await pickOption(page, selector)) filled++;
      continue;
    }
    const clue = `${t.label} ${t.id} ${t.name}`;
    // Datepicker text fields need DOM value + events, and a sensible future expiry.
    if (/date|expiry|exp\b|issue/i.test(clue)) {
      const when = /exp|expiry/i.test(clue) ? '01-01-2030' : '01-01-2020';
      if (await setTextDate(page, selector, when)) filled++;
      continue;
    }
    const value = /email/i.test(clue)
      ? TEST_EMAIL
      : /phone|tel|mobile/i.test(clue)
        ? TEST_PHONE
        : /amount|funds/i.test(clue)
          ? '5000'
          : /pass_no|passport\s*no/i.test(clue)
            ? passport
            : 'testing';
    if (await fillIfPresent(page, selector, value)) filled++;
  }
  if (filled) console.log(`Swept ${filled} empty required field(s) in the applicant block`);
  return filled;
}

/**
 * Wait for the preview page's own Order ID label (#order_id_p), then read the ID once from
 * #order_id_spn, falling back to the #or input. Returns '' when the portal never issued one.
 */
export async function readOrderId(page: Page): Promise<string> {
  const shown = await page
    .locator('#order_id_p')
    .first()
    .waitFor({ state: 'visible', timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  if (!shown) return '';

  const fromSpan = (await page.locator('#order_id_spn').first().textContent().catch(() => ''))?.trim() || '';
  if (/[A-Z0-9]{6,}/i.test(fromSpan) && !/^(your|application|order)/i.test(fromSpan)) return fromSpan;

  const fromInput = await page.locator('#or, #nor, #por').first().inputValue().catch(() => '');
  return (fromInput || '').trim();
}

/**
 * Set a #yr_/#mon_/#day_ triple, tolerating a portal whose year list starts later than
 * the requested date: the closest available year is used instead of failing on a missing option.
 */
export async function selectDateParts(
  page: Page,
  prefix: string,
  date: { year: string; month: string; day: string }
): Promise<boolean> {
  const set = async (unit: 'yr' | 'mon' | 'day', want: string) => {
    const sel = page.locator(`#${unit}_${prefix}`).first();
    if (!(await sel.count().catch(() => 0))) return false;
    const values = await sel
      .locator('option')
      .evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean))
      .catch(() => [] as string[]);
    if (!values.length) return false;
    let pick = values.includes(want) ? want : values[0];
    if (!values.includes(want) && /^\d+$/.test(want)) {
      const target = Number(want);
      pick = values.reduce((best, v) =>
        Math.abs(Number(v) - target) < Math.abs(Number(best) - target) ? v : best
      , values[0]);
    }
    await sel.selectOption(pick).catch(() => {});
    return true;
  };
  const a = await set('yr', date.year);
  const b = await set('mon', date.month);
  const c = await set('day', date.day);
  return a && b && c;
}

/**
 * The document page renders one <name>_form_<applicantId> section per required document.
 * The list is per-portal and per-visa-type (Thailand asks for seven), so it is discovered
 * from the page instead of hard-coded — final_submit() refuses to move while ANY slot's
 * #<name>_uplod_<id> is still 0, which is why a two-slot upload looked like a dead button.
 */
export async function listUploadSections(page: Page): Promise<string[]> {
  return page
    .evaluate(() =>
      Array.from(
        new Set(
          [...document.querySelectorAll('[id*="_form_"]')].map((e) => e.id.replace(/_form_.*$/, ''))
        )
      )
    )
    .catch(() => [] as string[]);
}

/**
 * Upload into <name>_form_… and prove it with the portal's own signal: the hidden
 * #<name>_uplod_<id> flag where the release ships one, otherwise the section's own
 * "✓ Uploaded" confirmation. A thumbnail painted before /api/ answers is not proof.
 */
export async function uploadWithProof(page: Page, name: string, file: string): Promise<boolean> {
  const form = page.locator(`[id^="${name}_form_"]`).first();
  if (!(await form.count().catch(() => 0))) {
    console.log(`${name}: not rendered on this page — skipped`);
    return false;
  }

  const flag = page.locator(`input[id^="${name}_uplod_"]`).first();
  const hasFlag = (await flag.count().catch(() => 0)) > 0;
  const flagged = async () =>
    hasFlag && (await flag.inputValue().catch(() => '0')).trim() === '1';

  for (let attempt = 1; attempt <= 2; attempt++) {
    if (await flagged()) return true;
    await form.locator('input[type="file"]').first().setInputFiles(file).catch(() => {});
    try {
      await page.waitForLoadState('networkidle', { timeout: 20_000 });
    } catch {
      /* the page keeps long-polling */
    }
    await page.waitForTimeout(2500);
    if (hasFlag) continue;
    const confirmed = await form
      .getByText(/Uploaded/i)
      .first()
      .isVisible()
      .catch(() => false);
    if (confirmed) return true;
  }

  if (hasFlag) console.log(`${name}: uplod flag never flipped to 1 after two attempts`);
  return flagged();
}

/**
 * Press the document page's continue control and wait for the payment page.
 * Preference order per guide §11.13: visible button -> input[value=...] -> reopen the stage URL.
 */
export async function continueToPayment(page: Page, documentUrl?: string): Promise<boolean> {
  const press = async () => {
    const button = page.locator('#save_continue_btn, button:has-text("Save & Continue")').first();
    if (await button.count().catch(() => 0)) {
      await button
        .click({ timeout: 20_000 })
        .catch(async () => button.click({ force: true, timeout: 10_000 }).catch(() => {}));
      return;
    }
    const inputCtl = page.locator('input[value="Save & Continue"], input[name="temporary_save"]').first();
    await inputCtl.click({ force: true, timeout: 20_000 }).catch(() => {});
  };
  // Stage identity comes from the URL, not the wording: taiwan-evisa.info's payment page
  // carries no /Pay|Payment/ heading, only the payment form.
  const onPayment = async () => {
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      if (/\/visa-payment\//.test(page.url())) return true;
      const heading = await page
        .getByRole('heading', { name: /Pay|Payment/i })
        .first()
        .isVisible()
        .catch(() => false);
      if (heading) return true;
      await page.waitForTimeout(1000);
    }
    return false;
  };

  await press();
  if (await onPayment()) return true;

  if (!documentUrl) return false;
  for (let attempt = 1; attempt <= 2; attempt++) {
    console.log(`Continue did not reach payment — reopening ${documentUrl} (attempt ${attempt}/2)`);
    await page.goto(documentUrl);
    try {
      await page.waitForLoadState('networkidle', { timeout: 10_000 });
    } catch {
      /* noop */
    }
    const modalOk = page.locator('#temporary_popup .btn-primary, .modal.show .btn-primary').first();
    if (await modalOk.isVisible().catch(() => false)) await modalOk.click().catch(() => {});
    await press();
    if (await onPayment()) return true;
  }
  return false;
}
