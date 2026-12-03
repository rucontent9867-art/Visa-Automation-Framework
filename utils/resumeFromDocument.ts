import { expect, Page } from '@playwright/test';
import { verifyDirectUrls } from './baseTest';

/**
 * Continue an existing application from its document-upload URL, without creating a new one.
 *
 * Both the Rwanda and Tanzania portals follow the same contract:
 *  - /document-upload/<btoa(order)>/ re-serves the confirm page until the order is confirmed;
 *  - afterwards it renders `input.document_change` slots, one per required document, template
 *    rendered from the order's document list (so they only exist after that AJAX call);
 *  - picking a file posts it and the page flags it in `#<name>_uplod_<id>` = '1';
 *  - `#varified` must be ticked and the Continue control is an id-less `final_submit(1)` button
 *    (`.document_submit` is the hidden per-slot "Click to Upload" input, never Continue);
 *  - Success lands on /visa-payment/<btoa(order)>/.
 */
export interface ResumeOptions {
  tag: string;
  portal: string;
  orderId: string;
  lookups: string[];
  waitForCaptcha: (page: Page) => Promise<string>;
  uploadFile: string;
  passportNumber: string;
}

export async function resumeFromDocumentPage(page: Page, options: ResumeOptions): Promise<void> {
  const { tag, portal, orderId, lookups, waitForCaptcha, uploadFile, passportNumber } = options;
  const b64 = Buffer.from(orderId, 'utf8').toString('base64');

  await page.goto(`${portal}/document-upload/${b64}/`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.waitForTimeout(6_000);
  console.log(`[${tag}] resumed order ${orderId} at ${page.url()}`);

  if (!/visa-payment/.test(page.url())) {
    const slots = page.locator('input.document_change');
    await slots.first().waitFor({ state: 'attached', timeout: 45_000 }).catch(() => {});
    const list = await slots.evaluateAll((els) =>
      els.map((el) => ({ name: el.getAttribute('name') ?? '', src: el.getAttribute('data-src') ?? '', id: el.id }))
    );
    console.log(`[${tag}] document slots: ${list.map((s) => s.name).join(', ') || '(none)'}`);

    // Portals in this family refuse a file while their own ajaxInProgress lock is held and write
    // "Please wait, another request is processing." into #<name>_error_<id> without sending anything.
    const waitForIdle = async () => {
      for (let i = 0; i < 40; i++) {
        const busy = await page
          .evaluate(() => (window as any).ajaxInProgress === true || !!document.querySelector('#top-progress-bar:visible, #save_continue_loader:visible'))
          .catch(() => false);
        if (!busy) {
          await page.waitForTimeout(500);
          return;
        }
        await page.waitForTimeout(1_000);
      }
    };

    let accepted = 0;
    for (const slot of list) {
      const flag = page.locator(`#${slot.name}_uplod_${slot.src}`);
      const errorText = page.locator(`#${slot.name}_error_${slot.src}`);
      let value = await flag.inputValue().catch(() => '');
      for (let attempt = 1; attempt <= 4 && value !== '1'; attempt++) {
        await waitForIdle();
        await page.locator(`#${slot.id}`).setInputFiles(uploadFile).catch(() => {});
        for (let i = 0; i < 15; i++) {
          value = await flag.inputValue().catch(() => '');
          if (value === '1') break;
          await page.waitForTimeout(1_000);
        }
        if (value !== '1') {
          const message = ((await errorText.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
          console.log(`[${tag}] ${slot.name}: attempt ${attempt} rejected — ${message || '(no error text)'}`);
          if (/processing|another request|wait/i.test(message)) {
            await page.waitForTimeout(3_000);
            continue;
          }
          if (message) break;
        }
      }
      if (value === '1') accepted += 1;
      console.log(`[${tag}] ${slot.name}: upload flag ${value || '(empty)'}`);
    }
    expect(accepted, `${tag}: only ${accepted}/${list.length} documents are accepted`).toBe(list.length);

    const declaration = page.locator('#varified');
    if (await declaration.count()) {
      if (!(await declaration.isChecked().catch(() => false))) await declaration.check().catch(() => {});
      await expect(declaration, `${tag}: declaration checkbox is not set`).toBeChecked();
    }

    await page.waitForTimeout(1_000);
    // The control is an <input type="button" value="Save & Continue" onclick="final_submit(1)">
    // on some portals in this family (Laos), and an id-less button on others, so try the typed
    // selectors first and fall back to the page's own click handler if the element is covered.
    const continueBtn = page
      .locator(
        '#save_continue_btn:visible, #final_submit:visible, input[type="button"][value="Save & Continue"]:visible, '
          + 'input[type="submit"][value="Save & Continue"]:visible, input[type="button"][value="Continue"]:visible, '
          + 'button:visible:has-text("Save & Continue"), button:visible:has-text("Continue")'
      )
      .first();
    await continueBtn.click({ timeout: 10_000 }).catch(async () => {
      console.log(`[${tag}] continue click timed out — dispatching the control's own click in-page`);
      await page
        .evaluate(() => {
          const el =
            (document.querySelector('input[value="Save & Continue"]') as HTMLElement | null) ??
            (document.querySelector('#save_continue_btn') as HTMLElement | null) ??
            (Array.from(document.querySelectorAll('button, input[type="button"]')).find((n) =>
              /save & continue|continue/i.test(((n as HTMLInputElement).value ?? n.textContent ?? '').trim())
            ) as HTMLElement | null);
          el?.click();
        })
        .catch(() => {});
    });
    await page.waitForURL(/visa-payment/, { timeout: 90_000 }).catch(() => {});
    if (!/visa-payment/.test(page.url())) {
      const text = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
      throw new Error(`${tag}: document page did not advance to payment. url=${page.url()} text=${text.slice(0, 500)}`);
    }
  }

  console.log(`[${tag}] payment page: ${page.url()}`);

  // Payment-stage checkpoint: both lookups must submit the order and land back on the payment page.
  const { results } = await verifyDirectUrls(page, {
    orderId,
    passportNumber,
    stageName: 'payment',
    urls: lookups.map((path) => `${portal}/${path}/`),
    waitForCaptcha,
    networkIdleTimeoutMs: 5_000,
  });
  for (const r of results) {
    expect(r.success, `payment | ${r.slug}: ${r.error ?? 'lookup failed'} (landed on ${r.resolvedUrl})`).toBe(true);
  }
}
