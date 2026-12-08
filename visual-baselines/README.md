# Visual baselines (reviewed reference images)

These are **reference images a human approved**, not run evidence. They live in version
control; the evidence from a run stays in `screenshots/<timestamp>/<portal>/`.

## What gets compared

Every intentional named capture attached to a test block is compared after the run
(`server/services/visualBaselineService.js`, called from `executionQueue.js` once the result
JSON is parsed). Comparison happens **outside** the Playwright process, so a mismatch can never
change a test status, a block status or `failCount`.

- Skipped as diagnostics: `test-failed*`, `error-context*` (runner failure captures).
- Verdicts: `MATCH`, `MISMATCH`, `UNBASELINED` (no reference yet), `COMPARE_ERROR`
  (could not compare — missing actual, undecodable PNG, dimension mismatch reason, library missing).

## Where a baseline lives

```
visual-baselines/<platform>/<project>/<viewport>/<spec>/<block>/<slot>.png
```

- `platform` (`win32`, `linux`, `darwin`) keeps font rendering apart: the same page renders
  differently per OS, so one OS never overwrites another's reference.
- `project` is the Playwright project (`desktop-chromium`), so desktop and mobile never mix.
- `viewport` is the run's viewport (`1280x720`), or `default` when the run did not record one, so
  a narrow capture is never judged against a wide baseline.
- `spec` is the portal spec key (e.g. `kenya-eta`).
- `block` is the test block title, slugified.
- `slot` is the screenshot name with volatile parts normalised away:
  `status-fj4803578tvu-111-checkapplicationstatus-assertion-under-review.png` →
  `status/checkapplicationstatus-assertion-under-review`.

## Masks for volatile fields

`masks.json` holds narrowly scoped masks applied at capture time (`utils/screenshot.ts`), so an
order id, date or captcha does not produce a false difference:

```json
{
  "defaults": { "captures": [] },
  "specs": {
    "kenya-eta": {
      "captures": [
        { "namePattern": "^status-", "selectors": ["#order_id", "#passport_no"] }
      ]
    }
  }
}
```

`utils/screenshot.ts` refuses mass-masking: `body`, `html`, `main`, `#app`, `#root`, `form`,
`section`, `article`, `div` and `*` are ignored, and so is any selector deeper than four
combinators. Captures are taken with animations disabled, caret hidden and CSS-pixel scale, and
the browser context runs with `reducedMotion: 'reduce'` and `colorScheme: 'light'`.

## Seeding and updating (explicit, never automatic)

```bash
# 1. See what the last run produced
node scripts/visual-baselines.js list --session <session-id>

# 2. Review the images, then seed the ones you accept
node scripts/visual-baselines.js seed --session <session-id> --spec kenya-eta.spec.ts
node scripts/visual-baselines.js seed --session <session-id> --block "status verification" --include-mismatch
```

`seed` refuses blocks whose functional status is `FAIL` — a failed flow is not a reference for
how the page should look. Neither command starts a test.

## Thresholds & Automatic Creation

`config.json`:

- `pixelThreshold` — per-pixel colour tolerance handed to `pixelmatch` (default `0.1`).
- `maxDiffRatio` — share of changed pixels above which a slot is `MISMATCH` (default `0.005`,
  i.e. 0.5%).
- `autoCreateMissing` — when `true` (default), any capture slot lacking a reference baseline
  is automatically saved on its first passing run. Subsequent runs compare against this baseline
  until explicitly updated.
- `ignore` — regex list of runner-generated diagnostics, never compared.

## Git Sharing & New Computer Fresh Setup

All baseline PNGs under `visual-baselines/` are tracked by Git (explicitly unignored in `.gitignore`
via `!visual-baselines/**/*.png`), while test-run evidence under `screenshots/` remains ignored.

1. **Pushing baselines to Git**:
   ```bash
   git add visual-baselines/
   git commit -m "feat(visual): update reference baselines"
   git push origin main
   ```
2. **Fresh setup on a new computer**:
   When cloning the repository on a new machine (`git clone ...`), all reference baselines are
   immediately available in `visual-baselines/`.
3. **Cross-platform fallback**:
   If baselines were captured on one operating system (e.g. `win32`) and the dashboard is installed
   on a different OS (e.g. `linux` or `darwin`), the comparison service (`findExistingBaseline`)
   automatically falls back to compare against the existing committed baseline images. If no baseline
   exists at all for a slot, the auto-creation engine seeds it from the first passing run on that machine.

## Updating baselines

- **Immediate whole-script update**: Inside the Full Session Report (`/reports/session/:id`),
  clicking `↻ Update baselines (N)` immediately replaces all failing baseline PNGs with the new
  screenshots captured in that run.
- **Queued block update**: In the dashboard Test Blocks modal, clicking `Update baselines on next run`
  queues the update for the next scheduled run.
- **CLI update**: `node scripts/visual-baselines.js seed --session <session-id>` selectively promotes
  reviewed captures.

Raising `maxDiffRatio` hides real changes; prefer a per-slot mask over a global threshold bump.
