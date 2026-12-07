# Project instructions (read this first)

This repository heals Playwright specs for live visa portals, one script at a time. The full
method — archetypes, verifier behaviour, portal facts, ledger rules, upload/continue gotchas — is in
**[`SCRIPT_GENERATOR_GUIDE.md`](./SCRIPT_GENERATOR_GUIDE.md)**. Read it before editing a spec. The
dashboard's script generator reads the same file, so it is the single source of truth.

## Non-negotiables

1. **One script at a time, one live application per script.** Reuse that Order ID for every stage and every re-run (resume by URL). The dashboard's 2-attempt cap and the `409 Application attempt cap reached` response were removed, so this discipline is now the only guard against duplicate live records.
2. **Fix statically first**: curl-verify both lookup URLs for *that* portal, read their HTML for
   field ids / button names / redirect targets, confirm where the Order ID first appears. Never copy
   another portal's paths — sibling portals disagree even inside one family.
3. **One Order ID capture** (on the preview page, or wherever it first appears) reused by every
   checkpoint. **Both lookups at every stage the flow passes (where an Order ID exists), in flow order, each result asserted.**
   A lookup whose result is discarded (or wrapped in a `try/catch` that only warns) is the defect
   this whole effort exists to remove.
4. **Resume, never re-apply.** After the Order ID exists, re-enter a broken document/payment stage by
   URL (`/document-upload/<btoa(id)>/`, `/visa-payment/<btoa(id)>/`, `/apply-now/?a=edit&o=…`).
   A reload never creates an application; only Register does.
5. **Green means one uninterrupted run** of the fixed spec, with evidence screenshots opened once.
   Stages proven across a run plus a resume are **amber** (`"partial": true` in the ledger), never
   green. Never write `partial` to dress up a broken script.
6. **Uploads are proved by the page's own flag** (`#<name>_uplod_<id> === '1'`), not by the `/api`
   response — the portal answers 200 while rejecting the file. Prefer `tests/assets/10kb.jpg` over
   the small placeholder PNG.
7. **Record in three places**: `tests/verified-scripts.json` (state + evidence), the status board
   artifact, and `tests/complete-flows.json` (gate list) when the script walks the whole flow.
   `verifiedAt` must be newer than the spec file's mtime or the dashboard marks it `stale`.
8. **The dashboard has no watch mode.** After editing `server/`, restart `node server/index.js` and
   re-check `/api/tests`.
9. **Evidence standard (see guide §8).** Every runnable spec captures `01-registration-filled`,
   `02-application-detail-filled`, `03-preview-page`, `06-document-uploaded`, `09-payment-page`.
   `verifyDirectUrls` adds the six `<stage>-<status|complete>` lookup images itself — no
   `customSelectors` are needed except for Azerbaijan, Cameroon and Madagascar.

## Run commands

```bash
npx playwright test tests/spec/<file>.spec.ts --list        # compile check
ENABLE_SCREENSHOT_CAPTURE=true npx playwright test tests/spec/<file>.spec.ts \
  --project=Desktop-Chromium --workers=1 --retries=0 --reporter=line \
  --timeout=900000 --grep "<Test name>"                     # one live run
npx playwright test tests/spec/<file>.spec.ts --project=Desktop-Chromium \
  --workers=1 --retries=0 --reporter=line --grep "<Portal> contact form"
```

Dashboard: `node server/index.js` → <http://127.0.0.1:3000/> (leave it running).

## Current standing restrictions (read before running anything)

1. **Status Check blocks only.** Until this note is removed, run no other `test()` block: no
   Application Flow, no Contact Us, no Watch Page. In the dashboard that means
   `enabledSections: ["Status Check"]`; from the CLI use the status-check `--grep`
   (`"asserts the status shown"`).
2. **No screenshot while a captcha is on screen.** Every capture waits for the solver extension
   (`utils/screenshot.ts` → `waitForCaptchaToClear`, `CAPTCHA_CLEAR_TIMEOUT_MS`, default 20000ms)
   and is skipped if the challenge never clears, so a dimmed captcha frame never becomes evidence
   or a visual baseline. Exceptions: failure screenshots (evidence wins, a warning is logged) and
   explicit `*-captcha` captures (the widget is the subject). Never add a capture path that calls
   `page.screenshot()` directly without this gate.

## Where things are

- `tests/spec/*.spec.ts` — one spec per portal.
- `tests/verified-scripts.json` — the ledger; the only thing that earns green.
- `tests/complete-flows.json` — which specs walk the full flow (gate for the dashboard runner).
- `utils/directUrlVerifier.ts` — the shared lookup verifier (universal field/submit autofill, captcha, popup/nav result capture, stage classification).
- `.logs/` — run logs and probes; `screenshots/<timestamp>/<portal>/` — evidence (`*-result.png`).
