/**
 * scriptStatusService.js
 *
 * Derives a traffic-light status for every section (Application Flow, Contact Us, ...)
 * of every spec file, from the run history in the session store:
 *
 *   pass    - last run of that section passed and the spec file has not changed since
 *   stale   - last run passed (or failed) but the spec file changed afterwards, so the
 *             result no longer describes the current code  -> yellow
 *   fail    - last run of that section failed and the file has not changed since -> red
 *   not-run - the section has never been executed -> grey
 */

const fs = require('fs');
const path = require('path');
const store = require('./sessionStore');
const sectionDetector = require('./sectionDetector');

const SPEC_DIR = path.resolve(process.cwd(), process.env.TEST_DIR || './tests/spec');

// Portals whose spec walks the WHOLE live application flow and is verified end to end.
// Everything else only covers a few stages (payment page, complete-partially, status page),
// so it is greyed out and refused by /api/run until the full flow is built.
const COMPLETE_FLOW_FILE = path.resolve(
  process.cwd(),
  process.env.COMPLETE_FLOW_CONFIG || './tests/complete-flows.json'
);

let completeFlowCache = { mtime: 0, complete: new Set(), allowed: new Set() };

/**
 * Source of truth for GREEN. Old session history is not evidence: it was recorded before the
 * verifier could actually click the lookup submit buttons. A spec is green only when it is
 * listed in tests/verified-scripts.json, i.e. it was fixed, run inside the application
 * budget, had all three checkpoints executed, both lookup forms submitted, and the results
 * asserted. Everything else is grey until it earns its entry.
 */
const VERIFIED_FILE = path.resolve(
  process.cwd(),
  process.env.VERIFIED_SCRIPTS_CONFIG || './tests/verified-scripts.json'
);

let verifiedCache = { mtime: 0, entries: {} };

function loadVerifiedScripts() {
  try {
    const mtime = fs.statSync(VERIFIED_FILE).mtimeMs;
    if (verifiedCache.mtime === mtime) return verifiedCache.entries;
    const raw = JSON.parse(fs.readFileSync(VERIFIED_FILE, 'utf8'));
    verifiedCache = { mtime, entries: raw.verified || {} };
  } catch {
    // Missing/broken config must never make anything green.
    verifiedCache = { mtime: 0, entries: {} };
  }
  return verifiedCache.entries;
}

function cleanList(value) {
  return Array.isArray(value)
    ? value.map((v) => String(v).trim()).filter(Boolean)
    : [];
}

function loadCompleteFlowConfig() {
  try {
    const mtime = fs.statSync(COMPLETE_FLOW_FILE).mtimeMs;
    if (completeFlowCache.mtime === mtime) return completeFlowCache;
    const raw = JSON.parse(fs.readFileSync(COMPLETE_FLOW_FILE, 'utf8'));
    completeFlowCache = {
      mtime,
      complete: new Set(cleanList(raw.completeFlows)),
      allowed: new Set(cleanList(raw.allowIncomplete)),
    };
  } catch (err) {
    // Missing/broken config must not block the dashboard: nothing is disabled then.
    completeFlowCache = { mtime: 0, complete: new Set(), allowed: new Set() };
  }
  return completeFlowCache;
}

/**
 * All specs are allowed to run Application Flow: the complete-flow approval gate and the
 * "incomplete" grey marker have been removed (no caps). A spec only needs to exist.
 */
function isCompleteFlow(spec, specMap) {
  const map = specMap || sectionDetector.scanAllSections().specMap || {};
  return map[spec] !== undefined;
}

function mtimeOf(file) {
  try {
    return fs.statSync(path.join(SPEC_DIR, file)).mtimeMs;
  } catch {
    return 0;
  }
}

// Parsing 62 spec files on every dashboard request would be wasteful, so fingerprints are
// cached against the file's mtime and recomputed only when the file changes.
let hashCache = new Map();
function sectionHashesForSpec(spec) {
  const mtime = mtimeOf(spec);
  const cached = hashCache.get(spec);
  if (cached && cached.mtime === mtime) return cached.hashes;
  let hashes = {};
  try {
    hashes = sectionDetector.hashesForSpec(spec);
  } catch {
    hashes = {};
  }
  hashCache.set(spec, { mtime, hashes });
  return hashes;
}

function endTimeOf(execution) {
  const raw = execution.endTime || execution.startTime;
  const t = raw ? new Date(raw).getTime() : 0;
  return Number.isFinite(t) ? t : 0;
}

/**
 * Collects the latest execution per spec + section.
 * A section is credited when a test block with that section's title ran, or - for
 * Contact Us - when the execution carries a contactUsStatus.
 */
function collectLatestResults(specMap) {
  const titleToSection = new Map(); // `${spec}::${title}` -> section
  for (const [spec, blocks] of Object.entries(specMap || {})) {
    for (const block of blocks || []) {
      if (block && block.title && block.section) {
        titleToSection.set(`${spec}::${block.title}`, block.section);
      }
    }
  }

  const latest = new Map(); // `${spec}::${section}` -> { status, at, hash }

  // hash = fingerprint of that section's block(s) at the moment the run started, so a
  // later edit to a *different* block cannot stale this section's verdict.
  const record = (spec, section, status, at, hash) => {
    if (!spec || !section || !status) return;
    const key = `${spec}::${section}`;
    const prev = latest.get(key);
    if (!prev || at >= prev.at) latest.set(key, { status, at, hash: hash || null });
  };

  for (const session of store.getAllSessions()) {
    for (const execution of store.getExecutionsForSession(session.id)) {
      const spec = execution.testScript;
      if (!spec) continue;
      const at = endTimeOf(execution);
      const blocks = Array.isArray(execution.testBlocks) ? execution.testBlocks : [];
      const sectionHashes = execution.sectionHashes || {};

      let credited = false;
      for (const block of blocks) {
        const section = titleToSection.get(`${spec}::${block.title}`);
        if (!section) continue;
        credited = true;
        if (block.status === 'PASS' || block.status === 'RETRY_PASS' || block.status === 'FAIL') {
          const normalizedStatus = block.status === 'RETRY_PASS' ? 'PASS' : block.status;
          record(spec, section, normalizedStatus, at, sectionHashes[section]);
        }
      }

      const contactStatus = execution.contactUsStatus;
      if (!credited && (contactStatus === 'PASS' || contactStatus === 'FAIL')) {
        record(spec, 'Contact Us', contactStatus, at);
      }
    }
  }

  return latest;
}

/**
 * How many times each spec created an application (Application Flow blocks executed).
 * @returns {Object} spec file -> attempt count
 */
function getApplicationAttemptCounts(specMap) {
  const map = specMap || sectionDetector.scanAllSections().specMap || {};
  const titleToSection = new Map();
  for (const [spec, blocks] of Object.entries(map)) {
    for (const block of blocks || []) {
      if (block && block.title && block.section) {
        titleToSection.set(`${spec}::${block.title}`, block.section);
      }
    }
  }

  const counts = {};
  for (const session of store.getAllSessions()) {
    for (const execution of store.getExecutionsForSession(session.id)) {
      const spec = execution.testScript;
      if (!spec) continue;
      const blocks = Array.isArray(execution.testBlocks) ? execution.testBlocks : [];
      const ranApplicationFlow = blocks.some((block) => {
        const section = titleToSection.get(`${spec}::${block.title}`);
        return section === 'Application Flow' && (block.status === 'PASS' || block.status === 'RETRY_PASS' || block.status === 'FAIL');
      });
      if (ranApplicationFlow) counts[spec] = (counts[spec] || 0) + 1;
    }
  }
  return counts;
}

function buildEntry(state, at, section, spec, detailOverride) {
  const entry = { state, section, spec, at: at ? new Date(at).toISOString() : null };
  if (detailOverride) entry.detail = detailOverride;
  else if (state === 'pass') entry.detail = `Passed on ${entry.at}`;
  else if (state === 'fail') entry.detail = `Failing - last run on ${entry.at} failed`;
  else if (state === 'incomplete')
    entry.detail =
      'Incomplete application flow - only some stages (payment / complete-partially / status) are covered; the full flow is not built yet';
  else if (state === 'stale') entry.detail = `Code changed after the last run (${entry.at}) - rerun needed`;
  else if (state === 'partial')
    entry.detail =
      'Partially verified - the stages and lookups were proven across runs / URL resumes on one order, but never in a single end-to-end run';
  else entry.detail = 'Not run yet';
  return entry;
}

/**
 * @returns {Object} spec file -> { sectionName: { state, detail, at } }
 */
function getScriptStatuses(specMap) {
  const map = specMap || sectionDetector.scanAllSections().specMap || {};
  const latest = collectLatestResults(map);
  const verified = loadVerifiedScripts();
  const out = {};

  for (const [spec, blocks] of Object.entries(map)) {
    const sections = Array.from(new Set((blocks || []).map((b) => b.section).filter(Boolean)));
    const fileTime = mtimeOf(spec);
    const currentHashes = sectionHashesForSpec(spec);
    out[spec] = {};

    const completeFlow = isCompleteFlow(spec, map);
    const verifiedRecord = verified[spec];
    const verifiedAt = verifiedRecord ? new Date(verifiedRecord.verifiedAt).getTime() || 0 : 0;

    for (const section of sections) {
      const hit = latest.get(`${spec}::${section}`);

      // No entry in verified-scripts.json -> never green, whatever old sessions say.
      if (!verifiedRecord) {
        out[spec][section] = buildEntry(
          'not-run',
          0,
          section,
          spec,
          completeFlow
            ? 'Not verified - needs a run with all stages, both lookups clicked, and assertions'
            : 'Not verified - application flow does not cover every stage yet'
        );
        continue;
      }

      // Watch Page is its own submission with its own evidence: it is credited per
      // watchPageAt, so adding or changing this block never speaks for the flow.
      // A real Watch Page run (hit below) is stronger evidence and wins over the ledger.
      if (section === 'Watch Page' && !hit) {
        const watchAt = verifiedRecord.watchPageAt ? new Date(verifiedRecord.watchPageAt).getTime() : 0;
        const watchState = verifiedRecord.watchPage;
        if (!watchState || !watchAt) {
          out[spec][section] = buildEntry('not-run', 0, section, spec, 'Watch page comment has not been run yet');
        } else if (fileTime > watchAt + 1000) {
          out[spec][section] = buildEntry('stale', watchAt, section, spec);
        } else if (watchState === 'PASS') {
          out[spec][section] = buildEntry(
            'pass',
            watchAt,
            section,
            spec,
            `Comment posted on the video watch page (${verifiedRecord.watchPageAt})`
          );
        } else {
          out[spec][section] = buildEntry('fail', watchAt, section, spec);
        }
        continue;
      }

      // Per-block staleness: compare the section's fingerprint now with the one recorded
      // when its last run started. Only the block that was edited goes stale, which is why
      // editing Contact Us leaves an already-verified Application Flow green.
      const currentHash = currentHashes[section] || null;
      const blockChanged = hit && hit.hash && currentHash ? hit.hash !== currentHash : null;
      if (blockChanged === true) {
        out[spec][section] = buildEntry(
          'stale',
          hit.at ? new Date(hit.at).getTime() : verifiedAt,
          section,
          spec,
          'This block changed after its last run - rerun this section only'
        );
        continue;
      }

      // No fingerprint on the run (a result recorded before per-block tracking): the whole
      // file timestamp is the only signal left, so fall back to it.
      if (blockChanged === null && fileTime > verifiedAt + 1000) {
        out[spec][section] = buildEntry('stale', verifiedAt, section, spec);
        continue;
      }

      // Amber: proven piecemeal (run + resume, or some stages only) - never a single green run.
      // The Contact Us submission is its own test and is credited separately.
      if (verifiedRecord.partial) {
        // The partial flag describes the APPLICATION FLOW (stages proven across runs). A
        // Status Check block is its own read-only run with its own recorded PASS, so that
        // result speaks for this section instead of inheriting the flow's amber note.
        if (section === 'Status Check' && hit && hit.at && (hit.status === 'PASS' || hit.status === 'RETRY_PASS')) {
          out[spec][section] = buildEntry(
            'pass',
            new Date(hit.at).getTime(),
            section,
            spec,
            `Status lookups passed on ${new Date(hit.at).toISOString()}`
          );
          continue;
        }
        if (section === 'Contact Us' && verifiedRecord.contactUs) {
          // The contact form is verified on its own run, so date it from contactUsAt when the
          // ledger records one; verifiedAt describes the (older) application-flow work.
          const contactAt = verifiedRecord.contactUsAt || verifiedRecord.verifiedAt;
          out[spec][section] = buildEntry(
            'pass',
            new Date(contactAt).getTime() || verifiedAt,
            section,
            spec,
            `Contact form verified on ${contactAt} - the application flow itself is still amber`
          );
        } else {
          out[spec][section] = buildEntry(
            'partial',
            verifiedAt,
            section,
            spec,
            `Partially verified on order ${verifiedRecord.orderId || 'n/a'} (${verifiedRecord.verifiedAt}) - ${verifiedRecord.partialReason || 'no single end-to-end run yet'}`
          );
        }
        continue;
      }

      // Verified, no newer run than the verification itself: green.
      // Contact Us is its own submission and is only credited when the entry says so.
      if (section === 'Contact Us' && !verifiedRecord.contactUs && (!hit || !hit.at || new Date(hit.at).getTime() < verifiedAt)) {
        out[spec][section] = buildEntry(
          'not-run',
          0,
          section,
          spec,
          'Application flow is verified; the contact form has not been run yet'
        );
        continue;
      }
      if (!hit || !hit.at || new Date(hit.at).getTime() < verifiedAt) {
        out[spec][section] = buildEntry(
          'pass',
          verifiedAt,
          section,
          spec,
          `Verified on ${verifiedRecord.verifiedAt} (order ${verifiedRecord.orderId || 'n/a'})`
        );
        continue;
      }

      if (!completeFlow && section === 'Application Flow') {
        // Grey marker only: the script does not walk the whole application flow yet, but it stays runnable.
        out[spec][section] = buildEntry('incomplete', 0, section, spec);
        continue;
      }
      if (!hit || !hit.at) {
        out[spec][section] = buildEntry('not-run', 0, section, spec);
        continue;
      }
      // Unchanged block -> the stored result still describes this code.
      const stale = blockChanged === null && fileTime > hit.at + 1000;
      if (stale) {
        out[spec][section] = buildEntry('stale', hit.at, section, spec);
      } else if (hit.status === 'PASS' || hit.status === 'RETRY_PASS') {
        out[spec][section] = buildEntry('pass', hit.at, section, spec);
      } else if (hit.status === 'FAIL') {
        out[spec][section] = buildEntry('fail', hit.at, section, spec);
      } else {
        out[spec][section] = buildEntry('not-run', 0, section, spec);
      }
    }
  }

  return out;
}

module.exports = {
  getScriptStatuses,
  getApplicationAttemptCounts,
  isCompleteFlow,
};
