# Status Check block — approach and how to build it

This file is the runbook for the read-only **Status Check** section. It covers what the block
does, where its data lives, how to write it for a portal, and how the dashboard and report must
present it.

The full script-writing method is still in [`SCRIPT_GENERATOR_GUIDE.md`](./SCRIPT_GENERATOR_GUIDE.md).
This file only adds the Status Check rules.

---

## 1. What a Status Check block is

A Status Check block performs **status lookups only**:

- open the portal's status / tracking page,
- enter an Order ID + passport number,
- solve the page captcha,
- submit the lookup,
- read the status the page actually shows,
- compare it with the accepted wording for that row,
- capture one screenshot as evidence.

It must **not** register an application, fill an application form, open Contact Us, open Watch
Page, or create any live record. It is read-only.

---

## 2. One card, never a separate spec file

Add the block to the portal's **existing** spec (`tests/spec/<portal>.spec.ts`) as its own
`test.describe`, tagged `// @section: Status Check`:

```ts
test.describe('Sa Evisa status verification', () => {
  test.describe.configure({ retries: 0 });

  // @section: Status Check
  test('checks each order id + passport number and asserts the status shown on the page', async ({ page }) => {
    // ...
  });
});
```

The dashboard renders one card per `test.describe`. Creating a second spec file
(`<portal>-status.spec.ts`) produces a second card and is wrong. The section detector reads the
`// @section: Status Check` tag, so keep the exact wording.

The block goes **before** the Contact Us describe, after the application flow.

---

## 3. All test data lives in `tests/status-verifications.json`

Nothing about a portal's order ids, passport numbers or expected status text belongs in the spec.
The spec reads only its own portal block:

```json
{
  "portals": {
    "sa-evisa": {
      "baseUrl": "https://sa-evisa.com",
      "lookupUrls": ["/visa-status/"],
      "resultSelector": "#bottom_div:visible, #bottom_div_up:visible, #bottom_div_down_up:visible, #bottom_div_close:visible, #bottom_div_reject:visible",
      "entries": [
        { "orderId": "SA7531567DYC", "passportNumber": "111", "expectedStatus": ["Under Review"] },
        { "orderId": "SA7531567DYC", "passportNumber": "222", "expectedStatus": ["Processing", "Progress"] },
        { "orderId": "SA7531567DYC", "passportNumber": "333", "expectedStatus": ["Successful", "Success", "Approved"] },
        { "orderId": "SA7531567DYC", "passportNumber": "444", "expectedStatus": ["Cancelled", "Cancel", "Closed"] },
        { "orderId": "SA7531567DYC", "passportNumber": "555", "expectedStatus": ["Rejected", "Declined", "Not Approved"] }
      ]
    }
  }
}
```

| Field | Meaning |
| :--- | :--- |
| `baseUrl` | Portal origin, no trailing lookup path. |
| `lookupUrls` | One or more lookup paths, e.g. `["/visa-status/"]`. Each entry runs against each path. |
| `resultSelector` | CSS for the **visible** result container(s). Keep the `:visible` filters. |
| `entries[].orderId` | Order / application id typed into the lookup. |
| `entries[].passportNumber` | Passport number typed into the lookup; also used in the screenshot name. |
| `entries[].expectedStatus` | One string, or an array of accepted variants. Match is case-insensitive. |

Accepted wording varies between runs, so list the variants rather than tightening the assert:
`Processing` / `Progress`, `Successful` / `Success` / `Approved`, `Cancelled` / `Cancel` /
`Closed`, `Rejected` / `Declined` / `Not Approved`, `Under Review`. When a live run shows new
wording, add it to the JSON — do not change the test to match one page.

---

## 4. The block flow (what the code does, in order)

1. **Load the JSON** with `fs.readFileSync(path.resolve(process.cwd(), 'tests', 'status-verifications.json'))`
   and read `portals['<portal-key>']`. Fail with a clear message if the block is missing or has no
   entries.
2. **For each entry, then each lookup path**, open a fresh tab with `page.context().newPage()`.
3. **Navigate** to `${baseUrl}${lookupPath}`, assert the response status is 200, and wait for
   `networkidle` with a short timeout that is allowed to fail (these portals long-poll).
4. **Fill the order field** using the fallback selector list:
   `#application_id_status`, `#temporary_application_id`, `#application_id`, `#order_id`,
   then `input[name=...]` variants. Assert one is visible.
5. **Fill the passport field** if present:
   `#passport_no_status`, `#passport_no`, `input[name*="passport" i]`, `input[id*="passport" i]`.
6. **Solve the captcha**:
   - If the control is a checkbox/radio, check it.
   - Otherwise read the page's own expected code from `window.captcha_text`, which is
     **triple base64** (`captcha_check` compares `btoa(btoa(btoa(input)))`). Decode three times,
     poll up to ~10 s, and fill it.
   - Never use OCR or an extension for this. Never invent the code.
7. **Submit** with the fallback list (`#check_status_btn`, `#check_status`, `#complete_partially_btn`,
   `button:has-text("Check Status")`, …), scoped to the visible control.
8. **Wait for the outcome** — popup, same-tab navigation, or in-page AJAX — then wait for the
   settled page plus a short delay.
9. **Read `resultSelector` on the target page** (`:visible` only). The portal keeps every status
   block in the DOM and reveals the matching one; hidden templates contain the same words, so a
   page-wide text search gives false positives.
10. **Compare** the trimmed result text against every accepted variant with a case-insensitive
    regex. Log `orderId / passport => "<actual>" (expected: …)`.
11. **Capture** `status-<passport>-<lookupSlug>` (lookup path stripped to `[a-z0-9]`), e.g.
    `status-111-visastatus.png`.
12. **Collect mismatches** instead of failing on the first one; after every row has run, assert
    `failures` is empty so the message lists all bad rows.
13. **Close** the popup and the tab in `finally`; never leave a tab open.

---

## 5. Add a new portal — checklist

1. Open the portal's status page manually and confirm:
   - the lookup path(s),
   - the order and passport input ids,
   - the captcha input and whether it is a checkbox,
   - the submit control,
   - the **visible** result container id(s),
   - the exact status wording the page shows for each row.
2. Add a `portals['<portal-key>']` block to `tests/status-verifications.json` with `baseUrl`,
   `lookupUrls`, `resultSelector`, and one entry per order/passport/status variant.
3. Add the describe block to that portal's existing spec, changed only where the portal genuinely
   differs. Keep the selector fallback arrays; extend them only when the portal needs it.
4. Do not create `<portal>-status.spec.ts`, and do not touch the application flow, Contact Us or
   Watch Page blocks.
5. Run it headed, one script at a time:

   ```bash
   PLAYWRIGHT_HEADLESS=false \
   SESSION_TIMESTAMP=$(date +%Y-%m-%d_%H-%M-%S) \
   ENABLE_SCREENSHOT_CAPTURE=true \
   npx playwright test tests/spec/<portal>.spec.ts \
     --project=Desktop-Chromium --headed --grep "status verification"
   ```

6. Copy the actual status text from the run log into `expectedStatus` (as an additional variant)
   if the page uses different wording.
7. Confirm the dashboard shows **one** card with the `Status Check` pill enabled, and that the
   execution report lists the `status-*` captures.

---

## 6. Dashboard and report behaviour

### Dashboard run row

For a run that is **Status Check only**:

- **Screenshot** column shows `—` — no screenshot button/link, because the only extra capture is a
  blank final landing page.
- **Captured URL(s)** column shows `—` — no URL button, because the only capture is the lookup page
  or `about:blank`.

Why: those columns describe the application journey. A read-only lookup has no journey page to
show. The evidence is not lost — it is in the execution report.

This suppression is status-only. A mixed run (Application Flow + Status Check) and every normal
application run keep their URL and screenshot links unchanged.

Implementation points:

- `web/app.js` — `statusOnly` / `statusOnlyUrls` checks in `appendOrUpdateExecRow`.
- `server/services/reportViewerService.js` — `previewShotFor` returns `statusOnly: true` and no
  shot so the session history card also shows `—`.

### Execution report

- The status test is its own section, **Status Check**, not folded into Application Flow
  (`sectionStatusResolver.js` has a `STATUS` bucket).
- The session report shows a `Status Check: PASS (n/n)` chip and lists every lookup capture in
  order (`reportViewerService.js`, capture point 14, multi-image).
- Report screenshots are evidence and must stay visible even though the dashboard row hides the
  screenshot column.

### Restart

The dashboard has no watch mode. After editing anything under `server/`, restart
`node server/index.js` and reload the page. Editing only `web/app.js` / `web/index.html` needs a
browser reload, not a restart.

---

## 8. Link Credential Popup Check (Phase 2)

### When the popup appears
- The popup appears only when the **original private preview or document link** is opened in a **brand-new private window**.
- It appears right after that link is captured during the application flow.
- It does **not** appear if you wait until the payment page, because the URL has changed.
- It does **not** appear on the unlocked page that was already opened in a logged-in session.

### Flow to follow
1. Run the application flow normally.
2. When the preview page appears, capture the preview URL.
3. Immediately open that saved preview URL in a brand-new private window.
4. The portal shows a credential popup asking for Order ID and Passport Number.
5. Fill the popup, solve its captcha if present, and submit.
6. Take a screenshot before clicking the popup button and after the full page loads.
7. Check that the full preview page opens.
8. When the document page appears, capture the document URL.
9. Immediately open that saved document URL in a brand-new private window.
10. Repeat steps 4 to 7 for the document page.
11. Continue the application flow to payment.

### How to use provided demo URLs
- The user may provide demo preview and document URLs to help build the popup fill logic.
- Use them only to learn the field selectors, captcha type, and submit button.
- Do not use them as the real test URLs.
- The real URLs come from the live application flow.

### Implementation rules
- Save the original private link, not the page it unlocked.
- Run the popup check immediately after the URL is captured.
- Do not run it at the end of the flow.
- Use a fresh browser context with no cookies and no session.
- Fill Order ID, Passport Number, and captcha if present.
- Take before and after screenshots.
- Check that the popup disappears and the full page is visible.

## 7. Do / don't

**Do**

- Keep all order ids, passport numbers and expected wording in `tests/status-verifications.json`.
- Assert against the visible result container only.
- Keep accepted wording variants in the JSON and match case-insensitively.
- Read the captcha from `window.captcha_text` (triple base64).
- Run every row and report all mismatches together.
- Capture one `status-<passport>-<lookup>` screenshot per lookup.
- Keep one card per portal spec.

**Don't**

- Don't create a separate `*-status.spec.ts` file.
- Don't hard-code order ids, passport numbers or status words in the spec.
- Don't assert page-wide text — hidden templates contain every status word.
- Don't register, submit an application, or open Contact Us / Watch Page from this block.
- Don't show a screenshot or captured URL for a status-only run in the dashboard row.
- Don't remove the status captures from the execution report.
