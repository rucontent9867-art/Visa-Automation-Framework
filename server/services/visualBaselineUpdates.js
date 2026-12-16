/**
 * visualBaselineUpdates.js
 *
 * Explicit, one-time baseline replacement. Nothing here starts a test: a dashboard click only
 * queues a request. On the next run the user starts themselves, the run's captures are collected
 * in a staging area and promoted into visual-baselines/ only when
 *   1. the selected block passed functionally, and
 *   2. every requested capture is present in that run.
 * Otherwise the old baselines are kept and the reason is recorded on the execution.
 *
 * State file: data/visual-baseline-updates.json   Staging: data/visual-baseline-staging/
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { BASELINE_ROOT, DIFF_ROOT, baselineIdentity } = require('./visualBaselineService');

const DATA_DIR = path.join(process.cwd(), 'data');
const STATE_FILE = path.join(DATA_DIR, 'visual-baseline-updates.json');
const STAGING_ROOT = path.join(DATA_DIR, 'visual-baseline-staging');
const MAX_RECENT = 20;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function slug(value, max = 60) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, max);
}

function readState() {
  try {
    const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    return {
      pending: Array.isArray(parsed.pending) ? parsed.pending : [],
      recent: Array.isArray(parsed.recent) ? parsed.recent : [],
    };
  } catch {
    return { pending: [], recent: [] };
  }
}

function writeState(state) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const trimmed = { pending: state.pending, recent: state.recent.slice(0, MAX_RECENT) };
  const tmp = `${STATE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(trimmed, null, 2), 'utf8');
  fs.renameSync(tmp, STATE_FILE); // atomic within data/
}

function viewportKey(value) {
  return /^\d+x\d+$/i.test(String(value || '')) ? String(value).toLowerCase() : 'default';
}

function safeRel(rel) {
  const normalized = String(rel || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.includes('\0') || normalized.includes('..') || path.isAbsolute(normalized)) return null;
  if (normalized.split('/').some((seg) => seg === '' || seg === '.' || seg === '..')) return null;
  return normalized;
}

function fsPathForUrl(urlPath) {
  const raw = String(urlPath || '');
  if (!raw) return '';
  const normalized = raw.replace(/\\/g, '/');
  if (/^\/(screenshots|reports|visual-baselines)\//i.test(normalized)) {
    return path.join(process.cwd(), normalized.replace(/^\/+/, ''));
  }
  if (path.isAbsolute(raw)) return raw;
  return path.join(process.cwd(), normalized);
}

function httpError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function assertValidPngFile(filePath, label) {
  const buf = fs.readFileSync(filePath);
  if (!buf || buf.length < PNG_MAGIC.length || !buf.subarray(0, 8).equals(PNG_MAGIC)) {
    throw httpError(`Invalid PNG file for ${label}.`, 400);
  }
  try {
    const { PNG } = require('pngjs');
    const decoded = PNG.sync.read(buf);
    if (!decoded || decoded.width <= 0 || decoded.height <= 0) {
      throw new Error('empty dimensions');
    }
    return { width: decoded.width, height: decoded.height, size: buf.length };
  } catch (err) {
    if (err && err.code === 'MODULE_NOT_FOUND') {
      return { width: 0, height: 0, size: buf.length };
    }
    throw httpError(`Corrupt PNG image for ${label}.`, 400);
  }
}

function resolveSafeActualPng(actualUrl, shotsRoot, archiveName) {
  const raw = String(actualUrl || '').replace(/\\/g, '/').trim();
  if (!raw || raw.includes('\0') || raw.includes('..')) {
    return null;
  }
  let relShot = '';
  if (raw.startsWith('/screenshots/')) {
    relShot = raw.slice('/screenshots/'.length);
  } else if (archiveName) {
    const prefix = `/backups/${encodeURIComponent(archiveName)}/screenshots/`;
    const rawPrefix = `/backups/${archiveName}/screenshots/`;
    if (raw.startsWith(prefix)) relShot = raw.slice(prefix.length);
    else if (raw.startsWith(rawPrefix)) relShot = raw.slice(rawPrefix.length);
  }
  const cleanRel = safeRel(relShot);
  if (!cleanRel || !/\.png$/i.test(cleanRel)) return null;

  const resolvedRoot = path.resolve(shotsRoot);
  if (!fs.existsSync(resolvedRoot)) return null;
  const candidate = path.resolve(resolvedRoot, cleanRel);
  if (!candidate.startsWith(resolvedRoot + path.sep) || !fs.existsSync(candidate)) return null;

  const stat = fs.lstatSync(candidate);
  if (stat.isSymbolicLink() || !stat.isFile()) return null;

  const realRoot = fs.realpathSync(resolvedRoot);
  const realFile = fs.realpathSync(candidate);
  if (!realFile.startsWith(realRoot + path.sep)) return null;

  return realFile;
}

function resolveBaselineRelForItem(item, exec, block) {
  if (item && item.baselineRel != null && String(item.baselineRel).trim() !== '') {
    const fromRel = safeRel(item.baselineRel);
    if (!fromRel || !/\.png$/i.test(fromRel)) {
      throw httpError('Unsafe baseline target path.', 400);
    }
    return fromRel;
  }

  const rawUrl = String((item && item.baselineUrl) || '').replace(/\\/g, '/').trim();
  if (rawUrl) {
    if (!rawUrl.startsWith('/visual-baselines/')) {
      throw httpError('Unsafe baseline target path.', 400);
    }
    const fromUrl = safeRel(rawUrl.slice('/visual-baselines/'.length));
    if (!fromUrl || !/\.png$/i.test(fromUrl)) {
      throw httpError('Unsafe baseline target path.', 400);
    }
    return fromUrl;
  }

  const name = String((item && item.name) || '').trim();
  if (!name || !/\.png$/i.test(name)) return null;
  const specKey = slug(path.basename(String((exec && exec.testScript) || '')).replace(/\.spec\.ts$/i, '')) || 'spec';
  const blockSlug = slug((block && (block.visual && block.visual.blockSlug || block.title)) || '') || 'block';
  const project = String((exec && exec.project) || 'Desktop-Chromium');
  const viewport = String((exec && exec.viewport) || '');
  const id = baselineIdentity({
    name,
    specKey,
    blockSlug,
    project,
    platform: process.platform,
    viewport,
  });
  return safeRel(id.rel);
}

function resolveSafeBaselineTarget(rel) {
  const cleanRel = safeRel(rel);
  if (!cleanRel || !/\.png$/i.test(cleanRel)) {
    throw httpError('Unsafe baseline target path.', 400);
  }
  fs.mkdirSync(BASELINE_ROOT, { recursive: true });
  const rootResolved = path.resolve(BASELINE_ROOT);
  const rootReal = fs.realpathSync(rootResolved);
  const target = path.resolve(rootResolved, cleanRel);
  if (!target.startsWith(rootResolved + path.sep)) {
    throw httpError('Unsafe baseline target path.', 400);
  }

  // Verify no existing ancestor between target and BASELINE_ROOT is a symlink escaping BASELINE_ROOT.
  let probe = path.dirname(target);
  while (probe && probe !== rootResolved && !fs.existsSync(probe)) {
    probe = path.dirname(probe);
  }
  const probeReal = fs.realpathSync(probe);
  if (probeReal !== rootReal && !probeReal.startsWith(rootReal + path.sep)) {
    throw httpError('Unsafe baseline directory symlink.', 400);
  }

  if (fs.existsSync(target)) {
    const stat = fs.lstatSync(target);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw httpError('Baseline target must be a regular file.', 400);
    }
    const targetReal = fs.realpathSync(target);
    if (!targetReal.startsWith(rootReal + path.sep)) {
      throw httpError('Unsafe baseline target path.', 400);
    }
  }
  return { rel: cleanRel, target };
}

function pickVisualStatus(items) {
  const has = (status) => items.some((item) => item.status === status);
  if (has('MISMATCH')) return 'MISMATCH';
  if (has('COMPARE_ERROR')) return 'COMPARE_ERROR';
  if (has('UNBASELINED')) return 'UNBASELINED';
  if (has('MATCH')) return 'MATCH';
  if (has('CREATED')) return 'CREATED';
  return 'NONE';
}

function countVisualBy(items) {
  return {
    compared: items.filter((i) => i.status === 'MATCH' || i.status === 'MISMATCH').length,
    matches: items.filter((i) => i.status === 'MATCH').length,
    mismatches: items.filter((i) => i.status === 'MISMATCH').length,
    created: items.filter((i) => i.status === 'CREATED').length,
    unbaselined: items.filter((i) => i.status === 'UNBASELINED').length,
    errors: items.filter((i) => i.status === 'COMPARE_ERROR').length,
  };
}

function moveFileAtomic(source, target) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  try {
    fs.renameSync(source, target);
  } catch (err) {
    if (!err || err.code !== 'EXDEV') throw err;
    const tmpTarget = `${target}.tmp-${process.pid}-${Date.now()}`;
    fs.copyFileSync(source, tmpTarget);
    fs.renameSync(tmpTarget, target);
    fs.rmSync(source, { force: true });
  }
}

function removeStaleDiffSafely(diffUrl) {
  const raw = String(diffUrl || '').replace(/\\/g, '/').trim();
  if (!raw.startsWith('/reports/visual-diffs/')) return;
  const rel = safeRel(raw.slice('/reports/visual-diffs/'.length));
  if (!rel || !/\.png$/i.test(rel)) return;
  const rootResolved = path.resolve(DIFF_ROOT);
  if (!fs.existsSync(rootResolved)) return;
  const candidate = path.resolve(rootResolved, rel);
  if (!candidate.startsWith(rootResolved + path.sep) || !fs.existsSync(candidate)) return;
  try {
    const stat = fs.lstatSync(candidate);
    if (stat.isSymbolicLink() || !stat.isFile()) return;
    const rootReal = fs.realpathSync(rootResolved);
    const fileReal = fs.realpathSync(candidate);
    if (!fileReal.startsWith(rootReal + path.sep)) return;
    fs.rmSync(fileReal, { force: true });
  } catch {
    /* best effort cleanup of stale diff image */
  }
}

/**
 * Queue a one-time update for the mismatched captures of one block.
 * Default scope is that block only: never unrelated blocks in the spec.
 */
function queueRequest(exec, { blockTitle, captureNames } = {}) {
  if (!exec || !Array.isArray(exec.testBlocks)) throw new Error('Execution not found');
  const block = exec.testBlocks.find((b) => String(b.title) === String(blockTitle));
  if (!block) throw new Error('Test block not found in this execution');
  const visual = block.visual;
  if (!visual || visual.status !== 'MISMATCH') {
    throw new Error('Only a block with a real visual mismatch can queue a baseline update');
  }

  const mismatched = (visual.items || []).filter((item) => item.status === 'MISMATCH');
  const wanted = Array.isArray(captureNames) && captureNames.length
    ? mismatched.filter((item) => captureNames.includes(item.name))
    : mismatched;
  if (!wanted.length) throw new Error('No mismatched capture to update');

  const state = readState();
  // One pending request per spec + block: a second click replaces the first, never stacks.
  state.pending = state.pending.filter(
    (entry) => !(entry.specScript === exec.testScript && entry.blockTitle === block.title)
  );
  const request = {
    id: crypto.randomUUID(),
    executionId: exec.id,
    specScript: exec.testScript,
    project: exec.project || '',
    viewport: viewportKey(exec.viewport),
    blockTitle: block.title,
    captureNames: wanted.map((item) => item.name),
    baselineRels: wanted.map((item) => safeRel(item.baselineRel)).filter(Boolean),
    actualUrls: wanted.map((item) => item.actualUrl),
    queuedAt: new Date().toISOString(),
  };
  if (!request.baselineRels.length) throw new Error('Mismatch has no baseline identity to update');
  state.pending.push(request);
  writeState(state);
  return request;
}

function copyVerify(source, target) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(source, target);
  const srcSize = fs.statSync(source).size;
  const dstSize = fs.statSync(target).size;
  if (srcSize === 0 || srcSize !== dstSize) throw new Error(`staged copy failed for ${path.basename(target)}`);
}

/**
 * Immediately replace all failing (MISMATCH) baseline PNGs across every test block
 * of a complete script execution using the screenshots captured in that execution.
 * All-or-nothing: validates every PNG first, stages copies, and rolls back on any error.
 */
function applyImmediateForExecution(exec, { shotsRoot, archiveName = '', mutateExec = true } = {}) {
  if (!exec || !Array.isArray(exec.testBlocks)) {
    throw httpError('Execution not found.', 404);
  }
  const allowedShotsRoot = shotsRoot
    ? path.resolve(shotsRoot)
    : path.resolve(process.cwd(), 'screenshots');

  const candidates = [];
  for (const block of exec.testBlocks) {
    const items = block && block.visual && Array.isArray(block.visual.items) ? block.visual.items : [];
    for (const item of items) {
      if (item && String(item.status || '').toUpperCase() === 'MISMATCH') {
        candidates.push({ block, item });
      }
    }
  }
  if (!candidates.length) {
    throw httpError('No failing screenshot comparisons found for this script.', 400);
  }

  // Validate every source screenshot and baseline destination before changing any file on disk.
  const missingNames = [];
  const invalidBaselines = [];
  const planByRel = new Map();

  for (const { block, item } of candidates) {
    const label = path.basename(String(item.name || 'screenshot.png'));
    const rel = resolveBaselineRelForItem(item, exec, block);
    if (!rel) {
      invalidBaselines.push(label);
      continue;
    }
    const { rel: cleanRel, target } = resolveSafeBaselineTarget(rel);
    const sourcePath = resolveSafeActualPng(item.actualUrl, allowedShotsRoot, archiveName);
    if (!sourcePath) {
      missingNames.push(label);
      continue;
    }
    const pngMeta = assertValidPngFile(sourcePath, label);
    planByRel.set(cleanRel, {
      rel: cleanRel,
      target,
      sourcePath,
      label,
      pngMeta,
      items: [...((planByRel.get(cleanRel) && planByRel.get(cleanRel).items) || []), item],
    });
  }

  if (invalidBaselines.length) {
    throw httpError(
      `Cannot update baselines: missing baseline path for ${invalidBaselines.length} screenshot${invalidBaselines.length === 1 ? '' : 's'}.`,
      400
    );
  }
  if (missingNames.length) {
    throw httpError(
      `Cannot update baselines: ${missingNames.length} screenshot PNG file${missingNames.length === 1 ? ' is' : 's are'} missing from disk.`,
      400
    );
  }

  const plan = Array.from(planByRel.values());
  const requestId = crypto.randomUUID();
  const staging = path.join(STAGING_ROOT, requestId);
  const staged = [];

  try {
    for (const entry of plan) {
      const stagedFile = path.join(staging, entry.rel);
      copyVerify(entry.sourcePath, stagedFile);
      staged.push({ ...entry, stagedFile });
    }
  } catch (err) {
    fs.rmSync(staging, { recursive: true, force: true });
    throw httpError(`Failed while preparing baseline copies: ${err && err.message ? err.message : 'copy error'}`, 500);
  }

  // Promote atomically with rollback if any replacement fails.
  const backups = [];
  const replaced = [];
  try {
    for (const entry of staged) {
      if (fs.existsSync(entry.target)) {
        const backup = `${entry.target}.bak-${requestId}`;
        fs.copyFileSync(entry.target, backup);
        backups.push({ backup, target: entry.target });
      }
      moveFileAtomic(entry.stagedFile, entry.target);
      replaced.push(entry);
    }
  } catch (err) {
    for (const entry of replaced) {
      try { fs.rmSync(entry.target, { force: true }); } catch { /* best effort */ }
    }
    for (const b of backups) {
      try { fs.copyFileSync(b.backup, b.target); } catch { /* best effort */ }
    }
    for (const b of backups) {
      try { fs.rmSync(b.backup, { force: true }); } catch { /* best effort */ }
    }
    fs.rmSync(staging, { recursive: true, force: true });
    throw httpError(`Failed while replacing baseline files: ${err && err.message ? err.message : 'write error'}`, 500);
  }

  for (const b of backups) {
    try { fs.rmSync(b.backup, { force: true }); } catch { /* harmless */ }
  }
  fs.rmSync(staging, { recursive: true, force: true });

  const appliedAt = new Date().toISOString();
  const captureNames = candidates.map((c) => c.item.name).filter(Boolean);
  const files = staged.map((e) => e.rel);

  if (mutateExec) {
    const allItems = [];
    for (const block of exec.testBlocks) {
      if (!block || !block.visual || !Array.isArray(block.visual.items)) continue;
      for (const item of block.visual.items) {
        if (item && String(item.status || '').toUpperCase() === 'MISMATCH') {
          if (item.diffUrl) removeStaleDiffSafely(item.diffUrl);
          const matchedEntry = plan.find((p) => p.items.includes(item));
          item.status = 'MATCH';
          item.ratio = 0;
          item.changedPixels = 0;
          item.diffUrl = '';
          item.reason = '';
          item.regions = [];
          if (matchedEntry) {
            item.baselineRel = matchedEntry.rel;
            item.baselineUrl = `/visual-baselines/${matchedEntry.rel}`;
            if (matchedEntry.pngMeta.width && matchedEntry.pngMeta.height) {
              item.width = matchedEntry.pngMeta.width;
              item.height = matchedEntry.pngMeta.height;
              delete item.baselineWidth;
              delete item.baselineHeight;
            }
          }
          item.baselineUpdatedAt = appliedAt;
        }
      }
      const counts = countVisualBy(block.visual.items);
      block.visual = {
        ...block.visual,
        status: pickVisualStatus(block.visual.items),
        ...counts,
      };
      allItems.push(...block.visual.items);
    }
    const prevSkipped = exec.visualSummary && Number.isFinite(exec.visualSummary.skipped)
      ? exec.visualSummary.skipped
      : 0;
    exec.visualSummary = {
      ...countVisualBy(allItems),
      skipped: prevSkipped,
      status: pickVisualStatus(allItems),
      baselineUpdatedAt: appliedAt,
    };
  }

  const outcome = {
    status: 'APPLIED_IMMEDIATE',
    requestId,
    executionId: exec.id,
    specScript: exec.testScript,
    archiveName: archiveName || null,
    appliedAt,
    updatedCount: files.length,
    captureNames,
    files,
  };

  if (mutateExec) {
    exec.visualBaselineUpdates = [
      ...(Array.isArray(exec.visualBaselineUpdates) ? exec.visualBaselineUpdates : []),
      outcome,
    ];
  }

  try {
    const state = readState();
    state.pending = state.pending.filter((entry) => entry.specScript !== exec.testScript);
    state.recent.unshift(outcome);
    writeState(state);
  } catch {
    /* history write failure should not undo already-applied baselines */
  }

  return outcome;
}

function promote(exec, request) {
  const block = (exec.testBlocks || []).find((b) => String(b.title) === String(request.blockTitle));
  if (!block) {
    return { status: 'NOT_APPLIED', blockTitle: request.blockTitle, reason: 'the selected block did not run in this execution' };
  }
  if (!['PASS', 'RETRY_PASS'].includes(String(block.status || '').toUpperCase())) {
    return {
      status: 'NOT_APPLIED',
      blockTitle: request.blockTitle,
      reason: `the block did not pass functionally (${block.status})`,
    };
  }

  const items = ((block.visual && block.visual.items) || []).filter((item) => request.captureNames.includes(item.name));
  const missing = request.captureNames.filter((name) => !items.some((item) => item.name === name));
  if (missing.length) {
    return {
      status: 'NOT_APPLIED',
      blockTitle: request.blockTitle,
      reason: `capture set incomplete — missing ${missing.join(', ')}`,
    };
  }
  const noFile = items.filter((item) => !fs.existsSync(fsPathForUrl(item.actualUrl)));
  if (noFile.length) {
    return {
      status: 'NOT_APPLIED',
      blockTitle: request.blockTitle,
      reason: `capture set incomplete — file missing for ${noFile.map((i) => i.name).join(', ')}`,
    };
  }

  const staging = path.join(STAGING_ROOT, request.id);
  const staged = [];
  try {
    for (const item of items) {
      const rel = safeRel(item.baselineRel);
      if (!rel) throw new Error(`unsafe baseline path for ${item.name}`);
      const stagedFile = path.join(staging, rel);
      copyVerify(fsPathForUrl(item.actualUrl), stagedFile);
      staged.push({ rel, stagedFile, target: path.join(BASELINE_ROOT, rel) });
    }
  } catch (err) {
    fs.rmSync(staging, { recursive: true, force: true });
    return { status: 'NOT_APPLIED', blockTitle: request.blockTitle, reason: `staging failed: ${err.message}` };
  }

  // Promote: backup what is replaced, rename staged files into place, roll back on any error.
  const backups = [];
  const renamed = [];
  try {
    for (const entry of staged) {
      if (fs.existsSync(entry.target)) {
        const backup = `${entry.target}.bak-${request.id}`;
        fs.copyFileSync(entry.target, backup);
        backups.push({ backup, target: entry.target });
      }
      moveFileAtomic(entry.stagedFile, entry.target);
      renamed.push(entry);
    }
  } catch (err) {
    for (const entry of renamed) {
      try {
        fs.rmSync(entry.target, { force: true });
      } catch {
        /* best effort */
      }
    }
    for (const backup of backups) {
      try {
        fs.copyFileSync(backup.backup, backup.target);
      } catch {
        /* best effort */
      }
    }
    for (const backup of backups) {
      try {
        fs.rmSync(backup.backup, { force: true });
      } catch {
        /* best effort */
      }
    }
    fs.rmSync(staging, { recursive: true, force: true });
    return { status: 'NOT_APPLIED', blockTitle: request.blockTitle, reason: `promotion failed: ${err.message}` };
  }

  for (const backup of backups) {
    try {
      fs.rmSync(backup.backup, { force: true });
    } catch {
      /* leftovers are harmless */
    }
  }
  fs.rmSync(staging, { recursive: true, force: true });

  const appliedAt = new Date().toISOString();
  const stagedByRel = new Map(staged.map((entry) => [entry.rel, entry]));
  if (block.visual && Array.isArray(block.visual.items)) {
    for (const item of items) {
      if (item.diffUrl) removeStaleDiffSafely(item.diffUrl);
      const matchedEntry = stagedByRel.get(safeRel(item.baselineRel));
      item.status = 'MATCH';
      item.ratio = 0;
      item.changedPixels = 0;
      item.diffUrl = '';
      item.reason = '';
      item.regions = [];
      if (matchedEntry) {
        item.baselineRel = matchedEntry.rel;
        item.baselineUrl = `/visual-baselines/${matchedEntry.rel}`;
      }
      item.baselineUpdatedAt = appliedAt;
    }
    const counts = countVisualBy(block.visual.items);
    block.visual = {
      ...block.visual,
      status: pickVisualStatus(block.visual.items),
      ...counts,
    };
  }

  return {
    status: 'APPLIED',
    blockTitle: request.blockTitle,
    executionId: exec.id,
    appliedAt,
    files: staged.map((entry) => entry.rel),
  };
}

/**
 * Called right after a run's visual comparison. Applies only the requests that belong to this
 * execution's spec/project/viewport, and never throws into the execution pipeline.
 */
function applyForExecution(exec) {
  let outcomes = [];
  try {
    if (!exec || !Array.isArray(exec.testBlocks)) return outcomes;
    const state = readState();
    if (!state.pending.length) return outcomes;

    const matching = state.pending.filter(
      (request) =>
        request.specScript === exec.testScript &&
        String(request.project || '') === String(exec.project || '') &&
        viewportKey(request.viewport) === viewportKey(exec.viewport)
    );
    if (!matching.length) return outcomes;

    let anyApplied = false;
    let lastAppliedAt = '';
    for (const request of matching) {
      const outcome = promote(exec, request);
      if (outcome.status === 'APPLIED') {
        anyApplied = true;
        lastAppliedAt = outcome.appliedAt || new Date().toISOString();
      }
      outcomes.push({ ...outcome, requestId: request.id, captureNames: request.captureNames });
      state.pending = state.pending.filter((entry) => entry.id !== request.id);
      state.recent.unshift({ ...outcome, requestId: request.id, captureNames: request.captureNames, specScript: request.specScript });
    }
    if (anyApplied) {
      const allItems = [];
      for (const b of exec.testBlocks) {
        if (b && b.visual && Array.isArray(b.visual.items)) {
          allItems.push(...b.visual.items);
        }
      }
      const prevSkipped = exec.visualSummary && Number.isFinite(exec.visualSummary.skipped)
        ? exec.visualSummary.skipped
        : 0;
      exec.visualSummary = {
        ...countVisualBy(allItems),
        skipped: prevSkipped,
        status: pickVisualStatus(allItems),
        baselineUpdatedAt: lastAppliedAt,
      };
    }
    writeState(state);
    exec.visualBaselineUpdates = outcomes;
  } catch (err) {
    exec.visualBaselineUpdates = [{ status: 'ERROR', reason: err && err.message ? err.message : String(err) }];
  }
  return exec.visualBaselineUpdates || outcomes;
}

function list() {
  const state = readState();
  return { pending: state.pending, recent: state.recent };
}

module.exports = {
  queueRequest,
  applyImmediateForExecution,
  applyForExecution,
  list,
  STATE_FILE,
  STAGING_ROOT,
};
