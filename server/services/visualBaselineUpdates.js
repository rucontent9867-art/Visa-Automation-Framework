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
const { BASELINE_ROOT } = require('./visualBaselineService');

const DATA_DIR = path.join(process.cwd(), 'data');
const STATE_FILE = path.join(DATA_DIR, 'visual-baseline-updates.json');
const STAGING_ROOT = path.join(DATA_DIR, 'visual-baseline-staging');
const MAX_RECENT = 20;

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
  const normalized = String(rel || '').replace(/\\/g, '/');
  if (!normalized || normalized.includes('..') || path.isAbsolute(normalized)) return null;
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
      fs.mkdirSync(path.dirname(entry.target), { recursive: true });
      fs.renameSync(entry.stagedFile, entry.target);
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

  return {
    status: 'APPLIED',
    blockTitle: request.blockTitle,
    executionId: exec.id,
    appliedAt: new Date().toISOString(),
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

    for (const request of matching) {
      const outcome = promote(exec, request);
      outcomes.push({ ...outcome, requestId: request.id, captureNames: request.captureNames });
      state.pending = state.pending.filter((entry) => entry.id !== request.id);
      state.recent.unshift({ ...outcome, requestId: request.id, captureNames: request.captureNames, specScript: request.specScript });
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
  applyForExecution,
  list,
  STATE_FILE,
  STAGING_ROOT,
};
