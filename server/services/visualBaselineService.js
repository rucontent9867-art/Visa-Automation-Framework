/**
 * visualBaselineService.js
 *
 * Offline visual comparison, deliberately OUTSIDE the Playwright test process.
 * The spec only captures screenshots (utils/screenshot.ts); this service runs after the
 * execution result JSON is parsed, so a missing library, a corrupt PNG or a dimension
 * mismatch can never throw inside a test, change testInfo.status, touch block status or
 * move the functional failCount. A visual mismatch is evidence, not a failure.
 *
 * Verdicts: MATCH | MISMATCH | CREATED | UNBASELINED | COMPARE_ERROR.
 * When no baseline exists yet for a slot and autoCreateMissing is enabled (default), the
 * first passing non-stopped run saves its valid PNG as the baseline (verdict CREATED) and
 * subsequent runs compare against it until the user explicitly updates the baseline.
 * Runner-generated failure captures (test-failed*, error-context*) are diagnostics and are
 * skipped, never compared against a baseline.
 *
 * Baseline identity: <platform>/<project>/<spec>/<block>/<slot>.png
 *  - platform keeps Windows/Linux font rendering apart
 *  - project is the Playwright project (Desktop-Chromium …) so devices never mix
 *  - slot is the screenshot name with volatile parts (order ids, passport numbers,
 *    dates, project suffixes) normalised away
 */

const fs = require('fs');
const path = require('path');

const BASELINE_ROOT = path.join(process.cwd(), 'visual-baselines');
const DIFF_ROOT = path.join(process.cwd(), 'reports', 'visual-diffs');

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const DEFAULT_CONFIG = {
  // pixelmatch per-pixel colour tolerance (0..1); higher = more forgiving
  pixelThreshold: 0.1,
  // share of changed pixels above which the slot is reported as MISMATCH
  maxDiffRatio: 0.005,
  // automatically seed a missing baseline from the first passing capture (never overwrites existing)
  autoCreateMissing: true,
  // runner-generated diagnostics: never compared against a baseline
  ignore: ['^test-failed', '^error-context'],
};

let libs = null;
function libsOrThrow() {
  if (!libs) {
    const { PNG } = require('pngjs');
    const pixelmatchModule = require('pixelmatch');
    const pixelmatch = typeof pixelmatchModule === 'function' ? pixelmatchModule : pixelmatchModule.default;
    if (!PNG || typeof pixelmatch !== 'function') throw new Error('pngjs/pixelmatch unavailable');
    libs = { PNG, pixelmatch };
  }
  return libs;
}

function loadConfig() {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(BASELINE_ROOT, 'config.json'), 'utf8'));
    return {
      pixelThreshold: Number.isFinite(parsed.pixelThreshold) ? parsed.pixelThreshold : DEFAULT_CONFIG.pixelThreshold,
      maxDiffRatio: Number.isFinite(parsed.maxDiffRatio) ? parsed.maxDiffRatio : DEFAULT_CONFIG.maxDiffRatio,
      autoCreateMissing: typeof parsed.autoCreateMissing === 'boolean'
        ? parsed.autoCreateMissing
        : DEFAULT_CONFIG.autoCreateMissing,
      ignore: Array.isArray(parsed.ignore) && parsed.ignore.length ? parsed.ignore : DEFAULT_CONFIG.ignore,
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

function slug(value, max = 60) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, max);
}

/**
 * A stable slot name for one screenshot: the identity of "the same capture" across runs.
 * Volatile data (order id, passport, dates, project/hash suffixes) is normalised away so a
 * new application never creates a new baseline file.
 */
function normalizeSlot(rawName, specKey = '') {
  let base = String(rawName || '').replace(/\.(png|jpe?g|webp)$/i, '');
  // status-<orderId>-<passport>-<lookup>-assertion-<slug>
  const statusFrame = base.match(/^status-[a-z0-9]+-[^-]+-(.+)$/i);
  if (statusFrame) return `status/${slug(statusFrame[1]) || 'frame'}`;

  // <spec>-<test title>-desktop-chromium-09b-final-landing → final-landing
  const projectSuffix = base.search(/-(desktop|mobile|tablet)-(chromium|firefox|webkit)-[a-z0-9]+-/i);
  if (projectSuffix !== -1) {
    base = base.slice(projectSuffix).replace(/^-(desktop|mobile|tablet)-(chromium|firefox|webkit)-[a-z0-9]+-/i, '');
  } else if (specKey && base.toLowerCase().startsWith(`${specKey.toLowerCase()}-`)) {
    base = base.slice(specKey.length + 1);
  }

  // Stage numbers (01-…, 09-…) are meaningful and stable: protect them from the volatile
  // number rule below, which exists for dates and order ids.
  const stagePrefix = base.match(/^(\d{2})-/);
  if (stagePrefix) base = base.slice(stagePrefix[0].length);

  base = base
    .replace(/\d{2,}/g, 'num')
    .replace(/[a-z0-9]{8,}/gi, (token) => (/\d/.test(token) ? 'id' : token))
    .replace(/num(?:-num)+/gi, 'num');

  if (stagePrefix) base = `${stagePrefix[1]}-${base}`;

  return slug(base) || 'capture';
}

function baselineIdentity({ name, specKey, blockSlug, project, platform, viewport }) {
  const slot = normalizeSlot(name, specKey);
  // The plan requires browser/device/viewport separation: the same project can run at more
  // than one viewport, and a 1280-wide baseline must never judge a 390-wide capture.
  const viewportSlug = /^\d+x\d+$/i.test(String(viewport || '')) ? String(viewport).toLowerCase() : 'default';
  const rel = path.posix.join(platform, project, viewportSlug, specKey, blockSlug, `${slot}.png`);
  return {
    slot,
    rel,
    baselinePath: path.join(BASELINE_ROOT, rel),
    baselineUrl: `/visual-baselines/${rel}`,
  };
}

/**
 * Locate an existing baseline reference PNG on disk.
 * First checks the exact platform (<platform>/<project>/...).
 * If not found, checks any other platform committed to Git (e.g. win32/...) so a fresh
 * repository clone on a new computer (Linux, macOS, or Windows) can immediately compare
 * against existing reference images without starting from zero.
 */
function findExistingBaseline({ name, specKey, blockSlug, project, platform, viewport }) {
  const exact = baselineIdentity({ name, specKey, blockSlug, project, platform, viewport });
  if (fs.existsSync(exact.baselinePath)) {
    return { ...exact, isFallback: false };
  }

  try {
    if (fs.existsSync(BASELINE_ROOT)) {
      const dirs = fs.readdirSync(BASELINE_ROOT, { withFileTypes: true })
        .filter((d) => d.isDirectory() && !d.name.startsWith('.') && !d.name.startsWith('_'))
        .map((d) => d.name);
      for (const otherPlatform of dirs) {
        if (otherPlatform === platform) continue;
        const candidate = baselineIdentity({ name, specKey, blockSlug, project, platform: otherPlatform, viewport });
        if (fs.existsSync(candidate.baselinePath)) {
          return {
            ...candidate,
            isFallback: true,
            fallbackFromPlatform: otherPlatform,
            exactRel: exact.rel,
            exactBaselinePath: exact.baselinePath,
          };
        }
      }
    }
  } catch {
    /* fallback search is best-effort */
  }

  return { ...exact, isFallback: false };
}

// Execution records store report URLs ("/screenshots/<ts>/<portal>/x.png"), not OS paths.
// On Windows a leading "/" also looks like an absolute path (current drive), so resolve the
// served roots against the project first; everything else keeps normal absolute semantics.
const SERVED_ROOTS = /^\/(screenshots|reports|visual-baselines)\//i;

function fsPathFor(urlPath) {
  const raw = String(urlPath || '');
  if (!raw) return '';
  const normalized = raw.replace(/\\/g, '/');
  if (SERVED_ROOTS.test(normalized)) {
    return path.join(process.cwd(), normalized.replace(/^\/+/, ''));
  }
  if (path.isAbsolute(raw)) return raw;
  return path.join(process.cwd(), normalized);
}

function diffUrlFor(execId, rel) {
  return `/reports/visual-diffs/${execId}/${rel}`;
}

/**
 * Compare one actual capture with its baseline. Never throws: every failure mode becomes a
 * verdict (COMPARE_ERROR) with a reason, so a broken comparison can never look like a match.
 */
function compareToBaseline({ actualPath, baselinePath, diffPath }, cfg) {
  if (!actualPath || !fs.existsSync(actualPath)) {
    return { status: 'COMPARE_ERROR', reason: 'actual screenshot is missing' };
  }
  if (!fs.existsSync(baselinePath)) {
    return { status: 'UNBASELINED', reason: 'no reviewed baseline for this slot yet' };
  }

  let actual;
  let baseline;
  try {
    const { PNG } = libsOrThrow();
    actual = PNG.sync.read(fs.readFileSync(actualPath));
    baseline = PNG.sync.read(fs.readFileSync(baselinePath));
  } catch (err) {
    return {
      status: 'COMPARE_ERROR',
      reason:
        err && err.code === 'MODULE_NOT_FOUND'
          ? 'pngjs/pixelmatch are not installed'
          : `cannot decode PNG: ${err && err.message ? err.message : err}`,
    };
  }

  if (actual.width !== baseline.width || actual.height !== baseline.height) {
    const total = actual.width * actual.height;
    return {
      status: 'MISMATCH',
      reason: 'dimension mismatch',
      changedPixels: total,
      totalPixels: total,
      ratio: 1,
      width: actual.width,
      height: actual.height,
      baselineWidth: baseline.width,
      baselineHeight: baseline.height,
    };
  }

  const total = actual.width * actual.height;
  let changedPixels = 0;
  try {
    const { PNG, pixelmatch } = libsOrThrow();
    const diff = new PNG({ width: actual.width, height: actual.height });
    changedPixels = pixelmatch(actual.data, baseline.data, diff.data, actual.width, actual.height, {
      threshold: cfg.pixelThreshold,
      includeAA: false,
    });
    if (changedPixels > 0 && diffPath) {
      try {
        fs.mkdirSync(path.dirname(diffPath), { recursive: true });
        fs.writeFileSync(diffPath, PNG.sync.write(diff));
      } catch {
        /* the diff image is a convenience; its absence must not change the verdict */
      }
    }
  } catch (err) {
    return { status: 'COMPARE_ERROR', reason: `comparison failed: ${err && err.message ? err.message : err}` };
  }

  const ratio = total > 0 ? changedPixels / total : 0;
  return {
    status: ratio > cfg.maxDiffRatio ? 'MISMATCH' : 'MATCH',
    changedPixels,
    totalPixels: total,
    ratio: Number(ratio.toFixed(6)),
    width: actual.width,
    height: actual.height,
  };
}

/**
 * Save a valid captured PNG as a brand-new baseline without ever overwriting an existing one.
 * Confines the destination strictly inside BASELINE_ROOT and rejects symlinks. Never throws.
 */
function createBaselineFromActual({ actualPath, baselinePath }) {
  try {
    if (!actualPath || !fs.existsSync(actualPath)) {
      return { status: 'UNBASELINED', reason: 'actual screenshot is missing' };
    }
    const srcStat = fs.lstatSync(actualPath);
    if (srcStat.isSymbolicLink() || !srcStat.isFile()) {
      return { status: 'UNBASELINED', reason: 'actual screenshot must be a regular file' };
    }

    const buf = fs.readFileSync(actualPath);
    if (!buf || buf.length < PNG_MAGIC.length || !buf.subarray(0, 8).equals(PNG_MAGIC)) {
      return { status: 'UNBASELINED', reason: 'invalid PNG header — baseline not created' };
    }

    let width = 0;
    let height = 0;
    try {
      const { PNG } = libsOrThrow();
      const decoded = PNG.sync.read(buf);
      if (!decoded || decoded.width <= 0 || decoded.height <= 0) {
        return { status: 'UNBASELINED', reason: 'empty PNG dimensions — baseline not created' };
      }
      width = decoded.width;
      height = decoded.height;
    } catch (err) {
      if (!err || err.code !== 'MODULE_NOT_FOUND') {
        return {
          status: 'UNBASELINED',
          reason: `corrupt PNG — baseline not created (${err && err.message ? err.message : err})`,
        };
      }
    }

    fs.mkdirSync(BASELINE_ROOT, { recursive: true });
    const rootResolved = path.resolve(BASELINE_ROOT);
    const rootReal = fs.realpathSync(rootResolved);
    const target = path.resolve(baselinePath);
    if (!target.startsWith(rootResolved + path.sep)) {
      return { status: 'UNBASELINED', reason: 'unsafe baseline destination path' };
    }

    // Verify no existing ancestor directory is a symlink pointing outside BASELINE_ROOT.
    let probe = path.dirname(target);
    while (probe && probe !== rootResolved && !fs.existsSync(probe)) {
      probe = path.dirname(probe);
    }
    const probeReal = fs.realpathSync(probe);
    if (probeReal !== rootReal && !probeReal.startsWith(rootReal + path.sep)) {
      return { status: 'UNBASELINED', reason: 'unsafe baseline directory symlink' };
    }

    if (fs.existsSync(target)) {
      return { alreadyExists: true };
    }

    const targetDir = path.dirname(target);
    fs.mkdirSync(targetDir, { recursive: true });
    const dirReal = fs.realpathSync(targetDir);
    if (dirReal !== rootReal && !dirReal.startsWith(rootReal + path.sep)) {
      return { status: 'UNBASELINED', reason: 'unsafe baseline directory symlink' };
    }

    const tmp = `${target}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    fs.writeFileSync(tmp, buf);
    try {
      try {
        // Atomic no-clobber link prevents two concurrent executions from overwriting each other.
        fs.linkSync(tmp, target);
        fs.rmSync(tmp, { force: true });
      } catch (linkErr) {
        if (linkErr && linkErr.code === 'EEXIST') {
          fs.rmSync(tmp, { force: true });
          return { alreadyExists: true };
        }
        if (linkErr && (linkErr.code === 'EPERM' || linkErr.code === 'ENOTSUP' || linkErr.code === 'EXDEV')) {
          if (fs.existsSync(target)) {
            fs.rmSync(tmp, { force: true });
            return { alreadyExists: true };
          }
          fs.renameSync(tmp, target);
        } else {
          throw linkErr;
        }
      }
    } catch (writeErr) {
      try { fs.rmSync(tmp, { force: true }); } catch { /* best effort */ }
      throw writeErr;
    }

    return {
      status: 'CREATED',
      reason: 'baseline automatically created from passing run',
      changedPixels: 0,
      totalPixels: width * height,
      ratio: 0,
      width,
      height,
    };
  } catch (err) {
    return {
      status: 'UNBASELINED',
      reason: `could not auto-create baseline: ${err && err.message ? err.message : err}`,
    };
  }
}

function pickStatus(items) {
  const has = (status) => items.some((item) => item.status === status);
  if (has('MISMATCH')) return 'MISMATCH';
  if (has('COMPARE_ERROR')) return 'COMPARE_ERROR';
  if (has('UNBASELINED')) return 'UNBASELINED';
  if (has('MATCH')) return 'MATCH';
  if (has('CREATED')) return 'CREATED';
  return 'NONE';
}

function countBy(items) {
  return {
    compared: items.filter((i) => i.status === 'MATCH' || i.status === 'MISMATCH').length,
    matches: items.filter((i) => i.status === 'MATCH').length,
    mismatches: items.filter((i) => i.status === 'MISMATCH').length,
    created: items.filter((i) => i.status === 'CREATED').length,
    unbaselined: items.filter((i) => i.status === 'UNBASELINED').length,
    errors: items.filter((i) => i.status === 'COMPARE_ERROR').length,
  };
}

/**
 * Attach a visual verdict to every block (and a summary to the execution).
 * Additive only: it never edits block.status, block.error, exec.failCount or exec.error.
 */
function evaluateExecution(exec, options = {}) {
  try {
    if (!exec || !Array.isArray(exec.testBlocks) || exec.testBlocks.length === 0) return exec;

    const cfg = loadConfig();
    const ignore = cfg.ignore.map((pattern) => {
      try {
        return new RegExp(pattern, 'i');
      } catch {
        return null;
      }
    }).filter(Boolean);

    const specKey = slug(path.basename(String(exec.testScript || '')).replace(/\.spec\.ts$/i, '')) || 'spec';
    const project = String(exec.project || 'Desktop-Chromium');
    const browser = String(exec.browser || '').toLowerCase();
    const device = String(exec.device || exec.deviceType || '').toLowerCase();
    const isDesktopChromium = (!browser || browser.includes('chromium') || browser.includes('chrome')) &&
      (!device || device.includes('desktop'));

    if (!isDesktopChromium) {
      // Non-desktop or non-chromium runs focus on functional execution; visual comparison is scoped to Desktop Chromium.
      return exec;
    }

    const viewport = String(exec.viewport || '');
    const platform = options.platform || process.platform;
    const execId = String(exec.id || 'execution');
    const execDiffDir = path.join(DIFF_ROOT, execId);

    const autoCreateEnabled = typeof options.autoCreate === 'boolean'
      ? options.autoCreate
      : cfg.autoCreateMissing !== false;
    const execStopped = String(exec.status || '').toUpperCase() === 'STOPPED';
    const createdTimestamp = new Date().toISOString();

    const all = [];
    let skipped = 0;

    for (const block of exec.testBlocks) {
      const blockSlug = slug(block.title) || 'block';
      const blockStatus = String(block.status || exec.status || '').toUpperCase();
      const canAutoCreate = autoCreateEnabled && !execStopped && (blockStatus === 'PASS' || blockStatus === 'RETRY_PASS');
      const shots = Array.isArray(block.screenshots) && block.screenshots.length
        ? block.screenshots
        : block.screenshotPath && block.screenshotPath !== 'N/A'
          ? [block.screenshotPath]
          : [];

      const items = [];
      for (const shot of shots) {
        const actualUrl = typeof shot === 'string' ? shot : String(shot && shot.url ? shot.url : '');
        const name = path.basename(actualUrl);
        if (!/\.(png|jpe?g|webp)$/i.test(name)) continue;
        if (ignore.some((re) => re.test(name))) {
          skipped += 1;
          continue;
        }
        if (!/\.png$/i.test(name)) {
          items.push({ name, actualUrl, status: 'COMPARE_ERROR', reason: 'only PNG captures can be compared' });
          continue;
        }

        const identity = findExistingBaseline({ name, specKey, blockSlug, project, platform, viewport });
        const actualPath = fsPathFor(actualUrl);
        const diffPath = path.join(execDiffDir, identity.rel);
        let verdict = compareToBaseline(
          {
            actualPath,
            baselinePath: identity.baselinePath,
            diffPath,
          },
          cfg
        );

        if (verdict.status === 'UNBASELINED') {
          if (canAutoCreate) {
            const targetPath = identity.exactBaselinePath || identity.baselinePath;
            const seeded = createBaselineFromActual({
              actualPath,
              baselinePath: targetPath,
            });
            if (seeded && seeded.alreadyExists) {
              verdict = compareToBaseline(
                {
                  actualPath,
                  baselinePath: targetPath,
                  diffPath,
                },
                cfg
              );
            } else {
              verdict = seeded;
            }
          } else if (autoCreateEnabled) {
            verdict = {
              status: 'UNBASELINED',
              reason: execStopped
                ? 'not auto-created because run was stopped (will auto-create on next passing run)'
                : `not auto-created because test did not pass (${blockStatus || 'UNKNOWN'}) — will auto-create on next passing run`,
            };
          }
        }

        items.push({
          name,
          slot: identity.slot,
          actualUrl,
          baselineRel: identity.rel,
          baselineUrl: identity.baselineUrl,
          diffUrl: verdict.status === 'MISMATCH' ? diffUrlFor(execId, identity.rel) : '',
          status: verdict.status,
          reason: verdict.reason || '',
          changedPixels: verdict.changedPixels || 0,
          totalPixels: verdict.totalPixels || 0,
          ratio: verdict.ratio || 0,
          width: verdict.width || 0,
          height: verdict.height || 0,
          ...(verdict.status === 'CREATED' ? { baselineCreatedAt: createdTimestamp } : {}),
        });
      }

      const counts = countBy(items);
      block.visual = {
        status: pickStatus(items),
        blockSlug,
        items,
        ...counts,
      };
      all.push(...items);
    }

    exec.visualSummary = { ...countBy(all), skipped, status: pickStatus(all) };
  } catch (err) {
    // Even a bug in this service must not break the execution record.
    exec.visualSummary = {
      status: 'COMPARE_ERROR',
      error: err && err.message ? err.message : String(err),
      compared: 0,
      matches: 0,
      mismatches: 0,
      created: 0,
      unbaselined: 0,
      errors: 1,
      skipped: 0,
    };
  }
  return exec;
}

module.exports = {
  BASELINE_ROOT,
  DIFF_ROOT,
  evaluateExecution,
  normalizeSlot,
  baselineIdentity,
  findExistingBaseline,
  compareToBaseline,
  createBaselineFromActual,
  loadConfig,
  DEFAULTS: DEFAULT_CONFIG,
};
