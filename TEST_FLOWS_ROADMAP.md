# Visa Portal Testing Flows — Phase 1 & Phase 2 Reference

This document captures the plain-English workflow and design reference for **Phase 1 (Test on Login)** and **Phase 2 (Private Link Credential Popup Check)** so you can refer back to both anytime.

| Phase | Feature | Status |
| :--- | :--- | :--- |
| **Phase 1** | **Test on Login** (shared logged-in session per website) | **Implemented & Ready** |
| **Phase 2** | **Private Link Credential Popup Check** (fresh-window verification for Preview & Document URLs) | **Implemented & Ready** |

---

## Phase 1: Test on Login (Implemented)

### Goal
Allow running the existing **Application Flow**, **Status Check**, and **Contact Us** tests as a **signed-in user** on websites that support accounts—while keeping regular **Guest Mode** completely unchanged and safely skipping websites that do not have a login feature yet.

### How it works (step by step)
1. **Per-website opt-in**
   - Not all 62 websites have a login feature yet.
   - Whenever a website adds login, you add a short `registerPortalLogin({ ... })` block to that website's `.spec.ts` file (see [`tests/PORTAL_LOGIN_TEMPLATE.md`](./tests/PORTAL_LOGIN_TEMPLATE.md) for copy-paste examples).
   - Websites with this block automatically display a **`Login Ready`** badge in the dashboard.

2. **Dashboard toggle & Login Settings**
   - Under **Execution Parameters**, tick **Test on Login** (unchecked by default).
   - Click **Login Settings** to choose your sign-in method (switchable anytime without editing test scripts):
     - **Email & Password**: one shared email and password used across all websites (with an optional switch to auto-save and refresh reusable sessions after sign-in).
     - **Saved Session (`storageState` JSON)**: reuses a saved browser session (per-website or shared). Upload a `.json` file or paste JSON under Advanced.
     - **Website Cookies (JSON)**: legacy server support only; not selectable in the dashboard because shared cookies do not fit multiple websites safely.
   - The modal shows per-website readiness for the selected method, saved session age, and blocks Save when required data is missing.
   - If a saved session is expired and shared credentials exist, the runner falls back to Email & Password login and refreshes the saved session when auto-save is on.
   - All credentials, saved sessions, and cookies stay private on the server in gitignored files (`data/login-config.json` and `.auth/storage-states/`) and are never sent back in API responses or pushed to Git.

3. **Safe skipping for websites without login**
   - When **Test on Login** is checked, any selected website that does not have a login step set up yet is **skipped cleanly** with the reason *"Login is not set up for this website yet."*
   - A login-ready website with missing login data for the selected method (for example, no saved session file) is also skipped with a clear reason before the run starts.
   - It never crashes and never silently runs as a guest.

4. **Sign in once, reuse across all sections**
   - For each login-ready website, the runner signs in **once** at the start of the run and shares that exact logged-in browser session (cookies, `localStorage`, and `sessionStorage`) across:
     - **Application Flow**
     - **Status Check**
     - **Contact Us**
   - All form steps and fields inside Application Flow remain the same as Guest Mode.

5. **Fail-fast & reporting**
   - If sign-in fails (wrong password, broken login page, etc.), the runner captures a failure screenshot and page DOM, masks the password from error logs, and stops immediately without retrying login on the remaining sections of that run.
   - Live progress, HTML reports, and Excel workbooks clearly label logged-in runs (and which auth method was used).
   - Visual comparison baselines for logged-in runs are stored separately (`<portal>--logged-in`) so they never conflict with Guest Mode baselines.
   - **Rerun Failed** and single-execution **Retry** remember whether the original run used **Test on Login**.

---

## Phase 2: Private Link Credential Popup Check (Implemented)

### Goal
Verify that private **Application Preview** and **Document Upload** links generated during an application flow cannot be opened freely by a stranger. When opened in a fresh, separate browser window, the website must display a verification popup asking for the **Order ID** and **Passport Number**, and only reveal the full page after valid details are submitted.

### How it will work (step by step)
1. **Optional dashboard switch (off by default)**
   - Add an optional checkbox/flag (for example, **Verify Link Credential Popup** / `RUN_POPUP_TEST=true`).
   - During normal runs (when unchecked), this check is completely skipped so day-to-day runs are unaffected.

2. **Reuses data from the single Application Flow (zero duplicate applications)**
   - While Application Flow runs, it automatically captures and remembers four values from that one application:
     - **Preview page URL**
     - **Document upload page URL**
     - **Order ID**
     - **Passport Number**
   - No new live application is ever created for this check.

3. **Opens each link in a brand-new private window**
   - For the Preview URL (and then the Document URL), the test opens a **brand-new isolated browser context** (like Incognito mode—no cookies, no saved login, no prior session).
   - Because the window is completely fresh, the website treats the visitor as an unauthenticated outsider.

4. **Asserts the credential popup appears**
   - On page load, the test checks that the verification popup asking for **Order ID** and **Passport Number** is visible.
   - If the full preview/document content renders immediately *without* prompting for credentials, the check **fails** (catching an unprotected link).

5. **Fills credentials, submits, and verifies unlock**
   - The test fills in the captured **Order ID** and **Passport Number** and submits the popup form.
   - It then asserts two conditions:
     1. The **verification popup disappears** (hidden/detached).
     2. The **full Preview or Document page is visible** right on the same page.

6. **Evidence & reporting**
   - Captures before-and-after screenshots (the credential popup screen and the unlocked page) using the standard captcha-safe screenshot helper.
   - Records a clear **Pass / Fail / Skipped** result in the dashboard, HTML session report, and Excel workbook.
   - Websites that do not generate a separate preview or document URL skip cleanly without failing the rest of the run.

### Link capture rule for Phase 2 (important)
- When RUN_POPUP_TEST is on, verify the link **immediately** when it is captured, in a brand-new private window, before the flow continues. Do not wait until the end of the flow or until the payment page.
- Save the **original private link** that the direct URL check opened, not the page it unlocked.
- The direct URL check opens `/application-status/` and `/complete-ongoing-application/` (or portal equivalents) in new tabs. In a logged-in or same-session browser those tabs may unlock and land on an edit or dashboard page. That unlocked page is not the right link for the popup check.
- The popup check must open the **original link** in a brand-new private window. In that fresh window the portal does not have cookies or a session, so it shows the credential form or lock screen.
- Capture the link **at the preview stage and again at the document stage**, before the flow continues to payment. After the flow reaches payment, the current page URL has changed and opening it in a new tab will not show the popup.
- Use the application Order ID and Passport Number captured earlier. Fill them in the fresh window, submit, then check that the credential form disappears and the full page appears.
- If the same link is captured for both preview and document, the document check is skipped to avoid duplicate work.

### Edge cases to handle when building Phase 2
- **Popup timing & hydration**: wait briefly for the popup/modal to render after navigation instead of asserting immediately on `domcontentloaded`.
- **Same-page reveal vs. reload**: handle both in-place modal dismissal and full page reload after submitting the popup.
- **Captcha on popup**: if any portal adds a captcha inside the credential popup, hook the existing captcha helper before submitting.
- **Portal differences**: some portals may ask for only Order ID or Email + Order ID instead of Order ID + Passport Number; support per-portal field overrides with sensible auto-detection defaults.
- **Guaranteed cleanup**: always close each fresh private browser context in a `finally` block so browser resources never leak on failure.

---

## How Phase 1 and Phase 2 Work Together
- **Guest Mode only**: both toggles off — existing behavior, 100% unchanged.
- **Phase 1 only**: **Test on Login** checked — signs in once and shares the logged-in session across Application Flow, Status Check, and Contact Us.
- **Phase 2 only**: **Verify Link Credential Popup** checked — runs Application Flow as a guest, then tests the captured Preview & Document links in a brand-new private window.
- **Phase 1 + Phase 2 together**: Application Flow runs inside the shared logged-in session, and Phase 2 still opens the captured Preview & Document links in a **separate logged-out private window** to confirm that anyone *without* that logged-in session is still prompted for credentials.
