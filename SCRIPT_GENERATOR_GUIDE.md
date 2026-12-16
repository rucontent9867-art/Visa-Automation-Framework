# VisaCent Test Automation - Master Script Generator & Verification Guide

This master knowledge base defines the architectural standards, code patterns, locator strategies, email standards, and direct URL verification mechanisms used by the AI Auto Script Generator.

---

## 1. Critical SDET Context: Live Forms & the One-Application Rule

> ⚠️ **CRITICAL REALITY: FORMS ARE LIVE PRODUCTION SYSTEMS**  
> All visa application portals in this framework (`*.com/application/`, `*.info/apply/`, etc.) are live production services. Submitting invalid data, failing mid-flow, or repeatedly hitting endpoints via trial-and-error tests causes severe problems:
> - Incomplete or orphaned application records in live government/agency databases.
> - IP rate-limiting, Cloudflare blocks, and CAPTCHA difficulty escalation.
> - Unwanted processing charges or consumed one-time registration quotas.

**The Golden SDET Rule: One-Shot Flawless Execution & Minimum Database Records**  
- **Single-Application Principle**: Every generated or updated test script must create only the **minimum required applications (exactly ONE application per test flow)**.
- **Order ID Reuse**: The single Order ID generated during registration must be reused across all subsequent verification checkpoints (`preview`, `document-upload`, `payment`). Never create secondary applications or registrations within a test run.
- **Read-Only Verification Tabs**: Secondary tabs opened for `/visa-status/` and `/complete-partially/` must only query the created application and capture screenshot evidence—they must never submit blank forms or register new application drafts.
- **Zero-Pollution Synthesis**: the Script Generator synthesizes scripts statically through AST and knowledge heuristics without executing live browser runs, preventing unwanted draft applications from accumulating in production databases. Live verification is disabled unless `ALLOW_LIVE_PORTAL_TESTS=true` is explicitly set, and an authorized verification run is never automatically retried.

> **Dashboard note (2026-12):** all application-flow caps have been removed. The runner serializes executions and does not replay interrupted work after a server restart. Starting a new `/api/run` creates a new run; resume the existing Order ID instead of re-running when an application is already in progress.

---

## 2. Capabilities Overview: What the Generator Can Handle

The generator is fully capable of synthesizing and updating **all 4 primary testing archetypes**:

| Test Archetype | Flow Architecture | Golden Reference Standard |
| :--- | :--- | :--- |
| **Archetype 1A: Upload-First Dual Page Verification** | Registration → Passport Form → **Doc Upload** → *(Checkpoint 1)* → **Submit & Preview** → *(Checkpoint 2)* → **Confirm & Submit** → **Payment Screen** → *(Checkpoint 3)* | **`azerbaijan-visa.spec.ts`** *(Egypt, Turkey, Armenia, Georgia standard)* |
| **Archetype 1B: Preview-First Multi-Section Upload** | Registration → Passport Form → **Submit & Preview** → *(Checkpoint 1)* → **Confirm & Submit** → **Multi-Section Uploads** (`passport_form_`, `photo_form_`, etc.) → **Reload/Doc Check** → *(Checkpoint 2)* → **Save & Continue** → **Payment Screen** → *(Checkpoint 3)* | **`bahrain-visa.spec.ts`** *(UK, Ivory Coast, Malawi standard)* |
| **Archetype 2: Up-to-Payment-Page Only** | Validates form fields, dynamic dates, and file uploads directly to payment screen without opening secondary verification tabs. | Navigates through Registration → Personal Details → Upload → Preview → Payment page. Asserts payment fee header and `dm443790@gmail.com` visibility, captures payment screenshot. |
| **Archetype 3: Standalone Verification / Status Resumption** | Tests existing or partially completed applications directly on status or resume pages. | Bypasses registration completely. Navigates directly to `/visa-status/` or `/complete-partially/` (or `/application-status/`) with a specified Order ID, verifies tracking info, and captures verification screenshots. |

---

## 3. Core Senior SDET Anti-Flakiness Rules

1. **Mandatory Test Email Convention**:
   - **`dm443790@gmail.com`** is the ONLY authorized email for all test forms.
   - Assert its presence on the final review/payment screen:
     ```typescript
     await expect(page.getByText('dm443790@gmail.com')).toBeVisible();
     ```

2. **Captcha Hook Pre-Navigation**:
   - Always initialize the captcha listener **before** calling `page.goto()` so background API triggers are never missed:
     ```typescript
     const captchaPromise = waitForCaptcha(page);
     await page.goto('https://portal-example.com/apply/');
     ```

3. **Dynamic Elements & Async Overlays**:
   - Prefer user-facing semantic locators: `getByRole('textbox', { name: '...' })`, `getByRole('button', { name: '...' })`.
   - Wait for loading overlays and spinners to detach before clicking action buttons:
     ```typescript
     const spinner = page.locator('.loading-overlay, .spinner, .overlay, [aria-busy="true"]');
     if (await spinner.isVisible().catch(() => false)) {
         await spinner.waitFor({ state: 'detached', timeout: 15000 });
     }
     ```

4. **Date Rollover Prevention**:
   - Use dynamic helpers from `../../utils/date`:
     - `getArrivalDate()`: 9 months in future (avoids month-end 31st/30th rollover errors).
     - `getPassportExpiryDate()`: 5 years in future.
     - `getDateOfBirth()`: 25 years in past.

5. **Direct URL Dual Page Verification**:
   - Opens `/visa-status/` and `/complete-partially/` (or `/application-status/` and `/complete-application/`) in separate tabs simultaneously using `verifyDirectUrls`.
   - Never loses page context: tabs are closed in `finally` blocks, returning focus to main application page safely.

6. **Universal Lookup Autofill (no `customSelectors` required)**:
   - `verifyDirectUrls` finds each portal's lookup fields itself. Order field: `#application_id_status`, `#temporary_application_id`, `#application_id`, `#order_id_status`, `#order_id`, `#orderNumber`, `input[name="application_id"]`, … then an attribute heuristic (`order|application|reference|track|token`).
   - Passport field: `#passport_no_status`, `#passport_no`, `input[name*="passport" i]`, … — filled automatically when the spec passes `passportNumber` (the same value typed into the application).
   - Captcha field: `#chk`, `#inp_c`, `#captcha`, `#captcha_2`, `#security_code`, `input[placeholder*="code" i]`.
   - Submit control: the form that holds the order field is searched first (`#check_status_btn`, `#complete_partially_btn`, `#btn-login`, “Check Visa Status”, “Track Application”, “Continue Application”, …). Generic words (“Submit”/“Search”/“Check”) are only trusted **inside that form**, so a header search box or FAQ “status” link is never clicked.
   - After the click the verifier follows a popup, a same-tab navigation, or the in-page AJAX result, waits for the settled page, and only then screenshots it. The landed URL is stored in `resolvedUrl` and printed under the image by both reports.
   - Only add `customSelectors` when a portal genuinely needs them; the current exceptions are `azerbaijan`, `cameroon` and `evisa-madagascar`.

7. **Screenshot Capture Contract (mandatory names)**:
   - Every application-flow spec must capture the same numbered stages so the report can line up runs:
     `01-registration-filled`, `02-application-detail-filled`, `03-preview-page`, `06-document-uploaded`, `09-payment-page`.
   - `verifyDirectUrls` adds the six lookup images automatically, named `<stage>-<lookup-slug>` (e.g. `preview-visa-status`, `document-upload-application-status`, `payment-complete-partially`). Do not hand-name them.
   - A standalone Status Check screenshot records the exact matched `expectedStatus` variant as an `-assertion-<slug>` suffix. The HTML report resolves it against `tests/status-verifications.json` and shows the assertion beside the Order ID; do not display an unmatched alternative as the found status.
   - A run is only “complete evidence” when 01/02/03/06/09 exist and each executed stage has its Status + Complete lookups (where the portal exposes them).

8. **Timeout Budget**:
   - The dashboard default is now **5 minutes (300 s)** per test; a full flow plus six lookups needs it. Do not hard-code a 60 s expectation and do not add `test.setTimeout(60_000)`.
   - `playwright.config.ts`, `executionQueue.js`, `configGenerator.js` and `testRunner.js` all default to `300000`; a spec may raise it (e.g. `test.setTimeout(300_000)`) but never lower it below the flow's needs.

---

## 4. Pattern 1: Complete E2E Flow with Simultaneous Dual Page Verification

*(Pattern used in `azerbaijan-visa.spec.ts` and `bahrain-visa.spec.ts`. Capture names below follow the §8 contract.)*

```typescript
import { test, expect, getUploadFile, capturescreenshot, verifyDirectUrls, extractOrderId } from '../../utils/baseTest';
import { getArrivalDate, getPassportExpiryDate } from '../../utils/date';
import path from 'path';

test('Country Visa Application with Simultaneous Verification', async ({ page, waitForCaptcha, getUploadFile }) => {

    // 1. Set up Captcha listener before navigation
    const captchaPromise = waitForCaptcha(page);

    // 2. Navigate to portal
    await page.goto('https://country-visa.example.com/apply/');
    try {
        await page.waitForLoadState('networkidle', { timeout: 5000 });
    } catch {
        console.log('Network did not go idle, continuing');
    }

    // 3. General Information
    await page.getByRole('textbox', { name: 'name' }).fill('testing');
    await page.getByRole('textbox', { name: 'email' }).fill('dm443790@gmail.com');
    await page.getByRole('textbox', { name: 'phone' }).fill('9876543210');

    const arrival = getArrivalDate();
    await page.getByLabel('Year').selectOption(arrival.year);
    await page.getByLabel('Mon').selectOption(arrival.month);

    // 4. Solve Captcha & Register
    const captcha = await captchaPromise;
    await page.getByRole('textbox', { name: 'Captcha' }).fill(captcha);

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '01-registration-filled');
    await page.getByRole('button', { name: 'Register' }).click();
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});

    // 5. Passport & Applicant Form
    await page.getByRole('textbox', { name: 'Name as per Passport', exact: true }).waitFor();
    await page.getByRole('textbox', { name: 'Name as per Passport', exact: true }).fill('testing');

    const expiry = getPassportExpiryDate();
    await page.locator('#yr_pass_exp_0').selectOption(expiry.year);
    await page.locator('#mon_pass_exp_0').selectOption(expiry.month);
    await page.locator('#pass_no_0').fill('A12345678');

    // 6. File Upload
    const uploadFile = getUploadFile();
    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles(uploadFile);
    await page.waitForTimeout(1000);
    await capturescreenshot(page, '06-document-uploaded');

    // ══════════════════════════════════════════════════════════════════════════
    // VERIFICATION CHECKPOINT 1: DOCUMENT UPLOAD STAGE
    // ══════════════════════════════════════════════════════════════════════════
    // extractOrderId reads text inputs and text nodes; textContent() on an <input> returns ''.
    let orderId = await extractOrderId(page, '#order_id_spn, #order_id');
    await verifyDirectUrls(page, {
        orderId,
        stageName: 'document-upload',
        urls: [
            '/visa-status/',
            '/complete-partially/'
        ],
        waitForCaptcha
    });

    // 7. Preview Stage
    await page.waitForTimeout(1000);
    await capturescreenshot(page, '02-application-detail-filled');
    await page.getByRole('button', { name: 'Submit & Preview' }).click();
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});

    orderId = (await extractOrderId(page, '#order_id_spn')) || orderId;

    // ══════════════════════════════════════════════════════════════════════════
    // VERIFICATION CHECKPOINT 2: PREVIEW STAGE
    // ══════════════════════════════════════════════════════════════════════════
    await verifyDirectUrls(page, {
        orderId,
        stageName: 'preview',
        urls: [
            '/visa-status/',
            '/complete-partially/'
        ],
        waitForCaptcha
    });

    // 8. Payment Stage
    await page.waitForTimeout(1000);
    await capturescreenshot(page, '03-preview-page');
    await page.getByRole('button', { name: 'Confirm & Submit' }).click();
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});

    await expect(page.getByRole('heading', { name: /Pay|Payment/i })).toBeVisible();
    await expect(page.getByText('dm443790@gmail.com')).toBeVisible();

    await page.waitForTimeout(1000);
    await capturescreenshot(page, '09-payment-page');

    // ══════════════════════════════════════════════════════════════════════════
    // VERIFICATION CHECKPOINT 3: PAYMENT STAGE
    // ══════════════════════════════════════════════════════════════════════════
    await verifyDirectUrls(page, {
        orderId,
        stageName: 'payment',
        urls: [
            '/visa-status/',
            '/complete-partially/'
        ],
        waitForCaptcha
    });
});
```

---

## 5. Pattern 2: Flow Up-To-Payment-Page Only

For portals or scenarios where only the checkout landing page is tested without secondary tab verification:

```typescript
import { test, expect, getUploadFile, capturescreenshot } from '../../utils/baseTest';
import { getArrivalDate, getPassportExpiryDate } from '../../utils/date';

test('Country Visa Application (Up to Payment Page)', async ({ page, waitForCaptcha, getUploadFile }) => {
    const captchaPromise = waitForCaptcha(page);
    await page.goto('https://country-visa.example.com/apply/');
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});

    // Fill form
    await page.getByRole('textbox', { name: 'name' }).fill('testing');
    await page.getByRole('textbox', { name: 'email' }).fill('dm443790@gmail.com');

    const arrival = getArrivalDate();
    await page.getByLabel('Year').selectOption(arrival.year);
    await page.getByLabel('Mon').selectOption(arrival.month);

    const captcha = await captchaPromise;
    await page.getByRole('textbox', { name: 'Captcha' }).fill(captcha);
    await page.waitForTimeout(1000);
    await capturescreenshot(page, '01-registration-filled');
    await page.getByRole('button', { name: 'Register' }).click();

    // Documents & Preview
    const uploadFile = getUploadFile();
    await page.locator('input[type="file"]').first().setInputFiles(uploadFile);
    await page.waitForTimeout(1000);
    await capturescreenshot(page, '06-document-uploaded');
    await page.getByRole('button', { name: 'Submit & Preview' }).click();

    // Preview page, then confirm & navigate to payment
    await page.waitForTimeout(1000);
    await capturescreenshot(page, '03-preview-page');
    await page.getByRole('button', { name: 'Confirm & Submit' }).click();

    // Assert payment screen and email presence
    await expect(page.getByRole('heading', { name: /Payment|Pay Visa Processing Fee/i })).toBeVisible();
    await expect(page.getByText('dm443790@gmail.com')).toBeVisible();
    await capturescreenshot(page, '09-payment-page');
});
```

---

## 6. Pattern 3: Standalone Verification-Only Test Case

For standalone testing of `/visa-status/` and `/complete-partially/`:

```typescript
import { test, expect, capturescreenshot, verifyDirectUrls } from '../../utils/baseTest';

test('Standalone Status and Resume Page Verification', async ({ page, waitForCaptcha }) => {
    const testOrderId = 'TEST-ORDER-12345';

    await verifyDirectUrls(page, {
        orderId: testOrderId,
        stageName: 'standalone-check',
        urls: [
            'https://country-visa.example.com/visa-status/',
            'https://country-visa.example.com/complete-partially/'
        ],
        waitForCaptcha
    });
});
```

---

## 7. Best Approach to Update All 62 Scripts

To update all remaining test scripts to verify both pages simultaneously as done in Azerbaijan and Bahrain:

### Approach A: One-Click Generator in Dashboard UI (Interactive & Selective)
1. Open the **Script Generator** modal in the web dashboard.
2. Select **"Update Existing Script"**.
3. Choose the target script from the dropdown (e.g. `egypt-eta.spec.ts`).
4. Click **"Synthesize & Apply Script"**.
5. The engine automatically inspects the code, inserts `verifyDirectUrls` with `/visa-status/` and `/complete-partially/` before Preview, Upload, and Payment submissions, and writes the updated spec to `tests/spec/`.

### Approach B: Automated Batch Migration Script (Fast & Safe for All Scripts)
Run the automated migration tool:
```bash
node server/scripts/batchUpdateDirectUrls.js
```
- Creates a timestamped backup of all spec files in `.backups/`.
- Scans all 62 `.spec.ts` files.
- Automatically inserts `verifyDirectUrls` imports and stage verifications.
- Produces a summary report of modified scripts.

---

## 8. Screenshot & Report Contract (HTML and Excel)

The run writes images under `screenshots/<sessionTimestamp>/<spec-key>/` and mirrors them to `reports/screenshots/<sessionTimestamp>/<spec-key>/`. `captures.json` records the URL each image was taken on, and `dom/<name>-png.html` keeps the page source for selector debugging. Both reports read the same evidence; nothing is listed only in the run folder.

### 8.1 HTML session report (`reportViewerService.js`)
One numbered step per capture, in the fixed 1–13 report order (not the click order, which differs on upload-first portals):

| # | Step | Accepted file names |
| :- | :--- | :--- |
| 1 | Application form | `01-registration-filled` (legacy: `registration-page`, `registration`) |
| 2 | Application details | `02-application-detail-filled` (legacy: `applicant-detail`) |
| 3 | Preview page | `03-preview-page`, `preview` |
| 4 | Application Status (preview) | `preview-<anything containing status/track>` |
| 5 | Complete partially (preview) | `preview-<anything containing complete/partial>` |
| 6 | Main application | `04-main-application`, `05-main-application`, `main-application` |
| 7 | Document upload | `06-document-uploaded`, `07-document-upload(ed)`, `doc-page`, `documents` |
| 8 | Application Status (document upload) | `document-upload-<status/track>` |
| 9 | Complete partially (document upload) | `document-upload-<complete/partial>` |
| 10 | Payment page | `09-payment-page`, `01-payment-page`, `payment-page` |
| 11 | Application Status (payment) | `payment-<status/track>` |
| 12 | Complete partially (payment) | `payment-<complete/partial>` |
| 13 | Contact Us | `contact-us*` |

When a historical run captured both a lookup form and its landed page (`-form.png` / `-result.png`), the report shows the **`-result`** image. Each step prints the exact page URL from `captures.json` (or `resolvedUrl` for lookup evidence), never the form URL.

### 8.2 Excel report (`excelReportGenerator.js`)
One row per `test()` block, one sheet per run date (newest left). In addition to the original 16 agreed columns (run, date, script, environment, duration, attempts, error, Application Flow status, Payment URL/screenshot, Preview/Document order IDs, Contact Us status/screenshot, Watch Page status/screenshot) the sheet now carries the six lookup captures:
`Preview Status Screenshot`, `Preview Complete Screenshot`, `Document Status Screenshot`, `Document Complete Screenshot`, `Payment Status Screenshot`, `Payment Complete Screenshot` — each a `View` hyperlink to the image. The title/KPI/footer merges, auto-filter and page setup span the full 22-column width.

### 8.3 What “complete evidence” means
- 01/02/03/06/09 page images exist for every application-flow run.
- Each executed stage has its Status + Complete lookup images, where the portal exposes those pages.
- The HTML report shows the same steps as the Excel screenshot columns; a missing step is a capture gap, not a report bug.
- Contact Us and Watch Page each have their own capture and status.

---

## 9. Per-Portal Caveats Learned From Runs

- **Saudi Arabia / Seychelles**: this upload family rejects the 1.8 KB placeholder PNG via `/api/`; prefer `tests/assets/10kb.jpg` first, then the placeholder. The upload is proven by `✓ Uploaded` inside `[id^="<name>_form_"]`.
- **United Kingdom / Qatar**: assert the document page by `[id^="passport_form_"]` only after Confirm & Submit actually navigates; these portals do not render the upload form on the application URL. Use `tests/assets/10kb.jpg`.
- **India eVisa**: no Order ID exists before the payment page, so the only honest lookup checkpoint is `payment`; still capture 01/02/03/06/09.
- **Brazil**: the date picker's day cell is not stable across months; prefer filling the date input directly over clicking a day link.
- **Ivory Coast**: after uploads, confirm the page actually navigated to `/visa-payment/` before asserting; a silent `Save & Continue` leaves the document page in place.
- **Myanmar / portals with `#btn-login`**: the lookup submit is not a “Submit” button; the universal verifier handles it. A saved `captures.json` that still shows the lookup URL means the form was never submitted.
- **Madagascar**: the lookup page has an FAQ item containing “status”; never reintroduce a page-wide `button:has-text("Status")` — use the form-scoped submit or an explicit `customSelectors.submitBtn`.

---

## 10. Static Audit Checklist (no live run required)

Use this before every code review or generator update:

1. **Spec inventory** — every runnable `.spec.ts` imports `capturescreenshot` and calls it for 01/02/03/06/09; the three watch-page-only stubs (Albania, Botswana, Philippines) legitimately have none.
2. **Lookup checkpoints** — each spec that can read an Order ID calls `verifyDirectUrls` at preview and every later stage; `stageName` is one of `preview` / `document-upload` / `payment`.
3. **Report mapping** — grep the rendered HTML for `Application Status` and `Complete partially`; each executed stage must appear. Check the Excel sheet has the six lookup columns filled for the same run.
4. **Timeout** — only 300 s+ budgets, never a 60 s default.
5. **No selector guessing** — no new page-wide `button:has-text("Status")`, no `#order_id`-only assumptions outside `customSelectors`.
6. **Typecheck** — `./node_modules/.bin/tsc.exe --noEmit` must exit 0; `node -c` every edited server file.

---

## 11. Opt-In Logged-In Mode (`Test on Login`)

Not every portal supports user accounts yet. Specs opt in individually by calling `registerPortalLogin({ loginUrl, verifyUrl, ... })` from `../../utils/baseTest`:

- **Dashboard detection**: `server/services/sectionDetector.js` scans specs for active (uncommented) `registerPortalLogin(` calls and marks those websites as **`Login Ready`** in the UI.
- **Safe skip**: When **Test on Login** is enabled, specs without `registerPortalLogin(...)` are skipped cleanly (`Login is not set up for this website yet.`).
- **Shared worker session**: For opt-in specs, `utils/baseTest.ts` authenticates **once per worker** (using the active mode from **Login Settings**: Email & Password, Saved Session `storageState`, or Cookies) and shares the same `BrowserContext` across Application Flow, Status Check, and Contact Us.
- **Baseline isolation**: Logged-in runs store visual baselines under `<specKey>--logged-in` so they never collide with guest baselines.
- **Starter template**: Copy from [`tests/PORTAL_LOGIN_TEMPLATE.md`](./tests/PORTAL_LOGIN_TEMPLATE.md). Never hardcode credentials, cookies, or storageState JSON in `.spec.ts` files.

