# AI Playbook — Add "Test on Login" for a New Portal

This file is for any AI model or developer. The user gives **only a login page URL**. You must find everything else yourself: the portal spec, the login form flow, captcha/OTP behavior, the logged-in state, the saved session, the assertions, the screenshots, and the report wiring.

The shared email and password already live in the local **Login Settings** file (`data/login-config.json`, gitignored) or in environment variables `PORTAL_LOGIN_EMAIL` / `PORTAL_LOGIN_PASSWORD`. **Never copy those values into this file, a spec file, a log, chat output, or a commit.** Never print the password or cookie values.

---

## 1. What the user provides

- A login / dashboard URL, for example: `https://example-visa.com/my-applications-dashboard/`
- Sometimes they say "use the same password". That means: use the existing shared credentials from Login Settings. Do not ask for the password again unless Login Settings is empty.

You handle the rest:

1. Find the portal spec file.
2. Inspect the login page and discover its real flow.
3. Test a real login once.
4. Save the logged-in session privately.
5. Add the login step to the portal spec with assertions.
6. Keep the login screenshots in the HTML report.
7. Verify everything.
8. Report back: what worked, session expiry, and the next step.

---

## 2. Hard rules (do not break these)

- **Do not run a full application flow.** Login testing is separate. Only log in and read the dashboard. Status Check is allowed when needed. Never click Register or create a new application.
- **Never put credentials in tracked files.** No password, cookies, or storage-state JSON in `tests/spec/*.spec.ts`, `.md`, `README`, or any file Git tracks.
- **Secrets stay in local, gitignored files only:**
  - `data/login-config.json` — shared email/password and selected auth mode
  - `.auth/storage-states/<spec-key>.json` — saved per-portal session
  - `.env` / environment variables — optional overrides
- **Never echo secrets.** No password in command output, screenshots shown in chat, commit messages, or final answers.
- **Take screenshots of credentials carefully.** Before-login and after-login screenshots must not show the password field filled. The generic login screenshot capture runs before filling credentials and after login is complete.
- **Never modify `data/store.json`** unless the user asks. It is live runtime data.

Check at the end:

```bash
git check-ignore -v .auth/storage-states/<spec-key>.json data/login-config.json
git status --short
git diff | grep -i "<password>" || echo "no secret in tracked diff"
```

---

## 3. Step-by-step process

### Step 1 — Find the portal spec

```bash
ls tests/spec | grep -i <portal-name>
```

Read the top of `tests/spec/<portal>.spec.ts`. Find:

- `const PORTAL = '...'` — the base URL.
- the spec key = file name without `.spec.ts` (for example `djibouti-evisa`).
- existing imports from `../../utils/baseTest`.

The spec key is used everywhere: saved session path, screenshots folder, report portal key.

---

### Step 2 — Inspect the login page (static first)

Fetch the page and read its markup and JavaScript:

```bash
curl -s -L "<LOGIN_URL>" -o /tmp/<portal>-dashboard.html
grep -niE 'type="email"|type="password"|name="[^"]*"|id="[^"]*"|login|signin|captcha|otp|recaptcha|auth_api|logout' /tmp/<portal>-dashboard.html | head -100
```

Look for:

- Email input id/name, password input id/name.
- Button id and `data-type` attribute. Many portals use two steps:
  1. enter email → click button (check login) → password field appears
  2. enter password → click button again → signed in
- AJAX endpoint (for example `/auth_api/`) and request fields.
- Captcha: image challenge endpoint (`create_captcha.php`, `simple-php-captcha.php`) or reCAPTCHA.
- OTP-only accounts: if the portal only offers email OTP, stop and tell the user; password login is not possible.
- Passkey code: some portals auto-run a passkey discovery call on email input/click. This can make a normal button click do nothing in automation. If the page exposes a global function such as `user_login2()`, calling it with `page.evaluate(() => window.user_login2())` is more reliable.
- Logged-in marker: visible Logout button and hidden login form. Find the exact visible selector (for example `.crn-logout-button`, `.djb-logout-button`). Do not assume an anchor with `href*="dashboard"` means logged in — the dashboard link may exist while logged out.
- Cookie names and expiry. Note whether a persistent "remember me" cookie exists.

---

### Step 3 — Test one real login (live, controlled)

Use a temporary script in the project root. Name it `.temp-<portal>-login.js` so Git ignores it (`.temp*` is in `.gitignore`). Delete it when finished.

The script must:

1. Open the login URL in Playwright Chromium.
2. Fill the shared email from Login Settings (read it locally; never print it).
3. Click the login button, or call the page's login function if a boostrap/passkey race blocks the click.
4. Wait for the password field. If an image captcha appears:
   - Screenshot only the captcha image element to `.temp-<portal>-captcha-<n>.png`.
   - Read that image (an AI with image input can read it), write the answer to a temp file, and let the script fill it and submit.
   - If the AI cannot read images, report that the captcha blocks automated email/password login and use a saved session instead.
5. Fill the shared password (never print it), submit.
6. Confirm success in TWO ways:
   - Network response says success (for example `{"status":"SUCCESS"}`), **and**
   - Page state shows the signed-in dashboard: login form hidden, Logout visible, account name/orders visible.
7. Save the browser storage state to a temp file.
8. Open a **brand-new browser context** with that temp storage state, load the dashboard, and confirm it is still logged in.
9. Print cookie metadata only: name, domain, session/persistent, expiry date. Never print cookie values.

Command pattern:

```bash
node .temp-<portal>-login.js
```

If the login hangs waiting for a captcha answer, run the script in the background, read the captcha PNG, and write the answer file.

---

### Step 4 — Save the session privately

Copy the verified storage state to:

```bash
mkdir -p .auth/storage-states
cp .temp-<portal>-state.json .auth/storage-states/<spec-key>.json
```

Confirm it is ignored:

```bash
git check-ignore -v .auth/storage-states/<spec-key>.json
```

Login Settings (`data/login-config.json`) should use `authMode: "storageState"` when saved sessions are the practical path, especially when an image captcha blocks repeated password logins. Do not rewrite the shared email/password values unless needed.

---

### Step 5 — Add the login step to the spec

In `tests/spec/<portal>.spec.ts`:

1. Add `registerPortalLogin` to the import from `../../utils/baseTest`.
2. Add a helper that checks the signed-in state.
3. Add a helper with **explicit `expect()` assertions**:
   - login email field is hidden
   - visible Logout button/link is visible
4. Register the login config:

```ts
async function isPortalLoggedIn(page: any): Promise<boolean> {
  const emailVisible = await page.locator('<EMAIL_SELECTOR>').isVisible().catch(() => false);
  if (emailVisible) return false;
  const logout = page.locator('<VISIBLE_LOGOUT_SELECTOR>').first();
  if (await logout.isVisible().catch(() => false)) return true;
  const bodyText = await page.locator('body').innerText().catch(() => '');
  return /\bLogout\b/i.test(bodyText) && !emailVisible;
}

async function assertPortalLoggedIn(page: any): Promise<void> {
  await expect(page.locator('<EMAIL_SELECTOR>')).toBeHidden({ timeout: 15000 });
  const logout = page.locator('<VISIBLE_LOGOUT_SELECTOR>').first();
  await expect(logout).toBeVisible({ timeout: 15000 });
}

registerPortalLogin({
  loginUrl: '<LOGIN_URL>',
  verifyUrl: '<LOGIN_URL>',
  verifyLoggedIn: async (page) => {
    await assertPortalLoggedIn(page);
    return true;
  },
  async login({ page, credentials }) {
    // Only needed for multi-step / custom login forms.
    await page.goto('<LOGIN_URL>', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.locator('<EMAIL_SELECTOR>').waitFor({ state: 'visible', timeout: 30000 });
    if (!(await page.locator('<EMAIL_SELECTOR>').isVisible().catch(() => false))) return;
    await page.locator('<EMAIL_SELECTOR>').fill(credentials.email);
    await page.locator('<LOGIN_BUTTON>').click();

    await page.locator('<PASSWORD_SELECTOR>').waitFor({ state: 'visible', timeout: 20000 });
    await page.locator('<PASSWORD_SELECTOR>').fill(credentials.password);
    await page.locator('<LOGIN_BUTTON>').click();

    await expect(page.locator('<EMAIL_SELECTOR>')).toBeHidden({ timeout: 25000 });
    await assertPortalLoggedIn(page);
  },
});
```

**Use a custom `login` callback when:**

- The login form is modal.
- The login is two-step (email then password).
- A passkey auto-check or Cloudflare handler blocks the button click. In that case, call the page's function directly, e.g. `await page.evaluate(() => (window as any).user_login2());`, and wait for the password field.
- There is an image captcha. The callback should detect the captcha row and throw a clear error: "Image security check (captcha) required. Use a saved session in Login Settings." Do not silently continue.

**Verify `verifyLoggedIn` works for storageState and cookies too.** `performPortalLogin` uses it for all modes, so it must assert a real signed-in page, not just a URL match.

---

### Step 6 — Screenshots in the HTML report

`utils/portalLogin.ts` already captures two screenshots for **all login modes** when `ENABLE_SCREENSHOT_CAPTURE=true`:

- `00-login-dashboard-before.png` — the signed-out login page, before credentials are entered
- `00-login-dashboard-signed-in.png` — the dashboard after login is verified

`server/services/reportViewerService.js` has capture point **0 — Login dashboard** in `CAPTURE_POINTS`, so both images appear first in the HTML report flow. Page URLs are recorded by `captureScreenshot` in `captures.json`.

If you add a new screenshot name in a spec, also add a matching regex to `CAPTURE_POINTS` in `server/services/reportViewerService.js`, or the report will hide it.

---

### Step 7 — Verify everything

Run these checks:

```bash
npm run lint
npx playwright test tests/spec/<portal>.spec.ts --list
```

Then run a short framework verification (temp `.ts` script, delete it afterwards) that:

1. Sets `ENABLE_SCREENSHOT_CAPTURE=true`, `SESSION_TIMESTAMP=<temp>`, `CURRENT_SPEC_KEY=<spec-key>`.
2. Calls `performPortalLogin(context, registration, { specKey, device: 'Desktop', browser: 'Chromium' })`.
3. Confirms `status === 'PASS'` in `storageState` mode.
4. Confirms both login PNGs exist under `screenshots/<temp>/<spec-key>/`.
5. Renders the HTML report with `renderSessionHtml` and checks it contains "Login dashboard" and both PNG names.
6. Deletes the temporary screenshots/report folders and temp script.

Check the dashboard API:

```bash
curl -s http://127.0.0.1:3000/api/tests
# loginSupported for the spec must be true

curl -s http://127.0.0.1:3000/api/login-config
# configured: true, savedPortalStates includes the spec key; no secret values are returned
```

Restart the dashboard server after editing `utils/portalLogin.ts` or `server/` files:

```bash
# stop the process on port 3000, then:
node server/index.js
```

---

## 4. Session expiry — always report it

Read cookie metadata after login and tell the user:

- Session cookie with `expires <= 0` (e.g. `PHPSESSID`): ends when the browser closes, unless the server sets a persistent lifetime.
- Persistent cookie with an expiry date: saved session should work until that date, unless the user logs out, changes the password, or the site revokes it.
- Always refresh the saved session before expiry.
- `storageState` works only while its cookies/localStorage are valid.

Examples seen in this project:

- **Djibouti**: `PHPSESSID` is a session cookie; `djb_remember` persists until about 1 year. Saved session worked in a fresh browser.
- **Cameroon**: `PHPSESSID` is persistent for about 7 days; no long "remember me" cookie. Saved session worked in a fresh browser.

---

## 5. Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Button click does nothing, no login request | Passkey discovery or Cloudflare inline handler intercepts the click | Wait for page load; use `page.evaluate(() => (window as any).user_login2())` if that global function exists; verify request in network log |
| Check step returns "Password cannot be empty" but password field stays hidden | An automatic passkey status request answered first; button click did not invoke login | Call the page login function directly; wait for `#<prefix>-password_login` to become visible |
| Image captcha appears | Repeated sign-in attempts trigger security check | Solve once manually for testing; save storageState; prefer saved session for automated runs; login callback must throw clear message if captcha appears |
| reCAPTCHA challenge visible | Solver extension runs on persistent Chromium profile | Use framework `launchExecutionContext` path; `captureScreenshot` waits for it to clear |
| Login form visible after page load with saved state | `verifyLoggedIn` too weak, or stale/invalid session | Assert email field hidden AND visible Logout; re-run login; check cookie expiry |
| Saved session fails after restart/browser close | Session cookie only, or server revoked session | Log in again and refresh `.auth/storage-states/<spec-key>.json`; tell user expiry |
| Report does not show login images | Capture point missing or screenshot capture off | Check `ENABLE_SCREENSHOT_CAPTURE=true`; verify `CAPTURE_POINTS` regex matches filenames |
| Spec shows "Login not set up" | Active `registerPortalLogin(` not detected | Ensure the call is not commented out; re-run `/api/tests`; restart server if needed |

---

## 6. Definition of done

- [ ] Spec has `registerPortalLogin` with real `verifyLoggedIn` assertions.
- [ ] Live login tested: network success + dashboard signed in + Logout visible.
- [ ] Saved session copied to `.auth/storage-states/<spec-key>.json` and verified in a fresh browser.
- [ ] Login callback handles two-step/modal/captcha quirks or clearly errors on captcha.
- [ ] Login screenshots captured and proven in rendered HTML report.
- [ ] `npm run lint` and `playwright test --list` pass.
- [ ] `/api/tests` marks the portal login ready; `/api/login-config` configured without exposing secrets.
- [ ] No secret in git diff or tracked files; `.auth` and `data/login-config.json` remain ignored.
- [ ] Expiry date reported to the user, plus recommended next step (e.g. run Status Check with Test on Login + Saved Session).
