# Per-Website Login Setup Template (`Test on Login`)

Not all visa portals have user login enabled yet. Any website `.spec.ts` can opt into **Test on Login** mode independently by adding a single `registerPortalLogin(...)` block near the top of that spec file.

When **Test on Login** is checked in the dashboard:
- Websites **with** `registerPortalLogin(...)` sign in **once per worker** and reuse that exact logged-in browser session (cookies, `localStorage`, and `sessionStorage`) across **Application Flow**, **Status Check**, and **Contact Us**.
- Websites **without** `registerPortalLogin(...)` are **skipped cleanly** (`Login is not set up for this website yet.`) — they never crash and never silently run as a guest.
- When **Test on Login** is unchecked (default), `registerPortalLogin(...)` does nothing and the spec runs in normal guest mode.

---

## Option 1 — Standard Email & Password Form (Recommended)

Import `registerPortalLogin` from `../../utils/baseTest` and add this block at the top of the portal's `.spec.ts` file:

```typescript
import { test, expect, registerPortalLogin } from '../../utils/baseTest';

registerPortalLogin({
  loginUrl: 'https://example-visa-portal.com/login/',
  // Optional: URL to open when verifying Saved Session or Cookies login
  verifyUrl: 'https://example-visa-portal.com/dashboard/',
  // Optional: override selectors only if auto-detection doesn't match the login form
  emailSelector: 'input[type="email"], #email',
  passwordSelector: 'input[type="password"], #password',
  submitSelector: 'button[type="submit"], button:has-text("Login")',
  // Optional: set if the login page has a captcha input
  // captchaSelector: '#captcha',
  // Optional: how to confirm the login succeeded
  loggedInSelector: 'a:has-text("Logout"), .user-dashboard, .account-menu',
  loggedInUrlPattern: /dashboard|account|profile|apply/i,
});
```

---

## Option 2 — Custom Login Steps (Multi-Step, Modal, or Portal-Specific Flows)

If a website uses a login modal, two-step login, or custom validation, pass a custom `login` callback. Credentials still come from the dashboard's **Login Settings** (never hardcode passwords in spec files):

```typescript
import { test, expect, registerPortalLogin } from '../../utils/baseTest';

registerPortalLogin({
  loginUrl: 'https://example-visa-portal.com/',
  verifyUrl: 'https://example-visa-portal.com/dashboard/',
  async login({ page, credentials, waitForCaptcha }) {
    await page.goto('https://example-visa-portal.com/', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /sign in|login/i }).click();
    await page.getByLabel(/email/i).fill(credentials.email);
    await page.getByLabel(/password/i).fill(credentials.password);

    // If the portal requires a captcha on login:
    // const code = await waitForCaptcha(page);
    // await page.locator('#captcha').fill(code);

    await page.getByRole('button', { name: /submit|sign in|login/i }).click();
    await page.waitForLoadState('networkidle').catch(() => {});
  },
  async verifyLoggedIn(page) {
    return page.locator('a:has-text("Logout"), .user-profile').first().isVisible().catch(() => false);
  },
});
```

---

## Switching Authentication Methods (No Spec Changes Required)

Once a website has `registerPortalLogin(...)`, you can switch between the login methods anytime from the dashboard (**Login Settings** button next to **Test on Login**):

1. **Email & Password** — uses the shared email and password saved in `data/login-config.json` (or `PORTAL_LOGIN_EMAIL` / `PORTAL_LOGIN_PASSWORD` env vars). Enable **"Auto-save and refresh a saved session per website"** in Login Settings to store and refresh a per-portal session file in `.auth/storage-states/<spec-name>.json`.
2. **Saved Session (`storageState` JSON)** — loads cookies, `localStorage`, and saved `sessionStorage` from a Playwright storage-state JSON (either a per-portal file in `.auth/storage-states/<spec-name>.json` or the global saved session). Upload a `.json` file or paste JSON under Advanced. If the saved session is expired and shared credentials exist, the runner falls back to Email & Password login.
3. **Website Cookies (JSON)** — legacy server support only; not selectable in the dashboard.

---

## Verification Checklist Before Using a Newly Enabled Portal

1. Check the dashboard — the website card should show the **`Login Ready`** badge automatically.
2. Run a syntax / list check without executing the live portal:
   ```bash
   npx playwright test tests/spec/<portal>.spec.ts --list
   ```
3. Never commit passwords, cookies, or storage-state files into `.spec.ts` files — keep them in **Login Settings** (`data/login-config.json` and `.auth/storage-states/`, both gitignored).
