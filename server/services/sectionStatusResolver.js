/**
 * sectionStatusResolver.js
 *
 * Single source of truth for how a report describes each section of an execution.
 *
 * The reports must answer three different questions without lying:
 *   - Was this section part of the spec at all?          -> N/A
 *   - Was the section selected for this run?             -> Not run (disabled/not selected)
 *   - Did its tests run, and how did they finish?        -> PASS / FAIL / SKIPPED (+ counts)
 *
 * Before this module the Excel report fell back to "Application Flow" for any block whose
 * title did not match the detector, so a Watch-Page-only or Contact-Us-only run could be
 * reported as an Application Flow PASS. This resolver classifies by every available signal
 * and never invents a pass for a section that did not execute.
 */

const sectionDetector = require('./sectionDetector');

const APP = 'Application Flow';
const STATUS = 'Status Check';
const CONTACT = 'Contact Us';
const WATCH = 'Watch Page';

// Canonical report order. The Excel columns and the HTML chips follow this order.
const ORDER = [APP, STATUS, CONTACT, WATCH];

function norm(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Map any detected section name into one of the three report buckets. */
function bucketOf(sectionName) {
  const s = norm(sectionName);
  if (!s) return APP;
  if (s.includes('watch') || s.includes('comment on the video')) return WATCH;
  if (s.includes('contact') || s.includes('enquiry') || s.includes('inquiry')) return CONTACT;
  // Read-only status / tracking verification is its own section, not the application journey.
  if (s.includes('status') || s.includes('track')) return STATUS;
  // Payment, Eligibility, FAQ ... belong to the application journey.
  return APP;
}

/** Last-resort classification when the spec cannot be parsed. */
function bucketOfTitle(title) {
  return bucketOf(norm(title));
}

/** Build a title -> bucket map from the spec's declared test blocks. */
function plannedBuckets(specBlocks) {
  const map = new Map();
  const byBucket = { [APP]: [], [STATUS]: [], [CONTACT]: [], [WATCH]: [] };
  for (const block of specBlocks) {
    const bucket = bucketOf(block.section);
    byBucket[bucket].push(block);
    if (block.title) map.set(norm(block.title), bucket);
  }
  return { map, byBucket };
}

/** Resolve a block's bucket using the spec map first, then the title heuristic. */
function resolveBlockBucket(block, plannedMap) {
  const title = norm(block && block.title);
  if (!title) return APP;
  if (plannedMap.has(title)) return plannedMap.get(title);
  // Tolerate detector titles that gained/lost a suffix (e.g. "(7.2s)").
  for (const [plannedTitle, bucket] of plannedMap.entries()) {
    if (plannedTitle && (title.includes(plannedTitle) || plannedTitle.includes(title))) {
      return bucket;
    }
  }
  return bucketOfTitle(block && block.title);
}

function aggregate(blocks) {
  if (!blocks || blocks.length === 0) return null;
  const pass = blocks.filter((b) => b.status === 'PASS' || b.status === 'RETRY_PASS').length;
  const fail = blocks.filter((b) => b.status === 'FAIL').length;
  const skip = blocks.filter((b) => /SKIP/i.test(String(b.status))).length;
  if (fail > 0) return { status: 'FAIL', count: fail, total: blocks.length };
  if (pass > 0) return { status: 'PASS', count: pass, total: blocks.length };
  if (skip > 0) return { status: 'SKIPPED', count: skip, total: blocks.length };
  const first = String((blocks[0] && blocks[0].status) || '').toUpperCase();
  return { status: first || 'UNKNOWN', count: 0, total: blocks.length };
}

function matchesAny(list, name) {
  const target = norm(name);
  return (Array.isArray(list) ? list : []).some((entry) => {
    const value = norm(entry);
    return value && (value === target || value.includes(target) || target.includes(value));
  });
}

/**
 * Resolve every report section for one execution.
 *
 * @param {object} exec   Session-store execution record.
 * @param {object} options Session options (enabledSections / disabledSections).
 */
function resolveExecutionSections(exec, options = {}) {
  const specBlocks = (() => {
    try {
      return sectionDetector.getTestsForSpec(exec.testScript) || [];
    } catch (e) {
      return [];
    }
  })();

  const { map: plannedMap, byBucket: plannedByBucket } = plannedBuckets(specBlocks);
  const executedByBucket = { [APP]: [], [STATUS]: [], [CONTACT]: [], [WATCH]: [] };

  if (Array.isArray(exec.testBlocks)) {
    for (const block of exec.testBlocks) {
      const bucket = resolveBlockBucket(block, plannedMap);
      executedByBucket[bucket].push(block);
    }
  }

  // Contact Us is sometimes recorded only as a status (no test block), so treat a real
  // status as an executed result rather than "not run".
  const contactStatus = String(exec.contactUsStatus || '').toUpperCase();
  const hasContactStatus = !!contactStatus && contactStatus !== 'N/A';
  if (hasContactStatus && contactStatus !== 'SKIPPED' && executedByBucket[CONTACT].length === 0) {
    executedByBucket[CONTACT].push({ status: contactStatus, title: 'Contact Us', synthetic: true });
  }

  const enabled = Array.isArray(options.enabledSections) ? options.enabledSections : [];
  const disabled = Array.isArray(options.disabledSections) ? options.disabledSections : [];
  const someEnabledFilter = enabled.length > 0;

  const result = {};
  for (const bucket of ORDER) {
    const planned = plannedByBucket[bucket] || [];
    const executed = executedByBucket[bucket] || [];
    const aggregateResult = aggregate(executed);

    // Contact Us gets its recorded status even when the test block itself was skipped.
    const sectionNames = planned.length
      ? planned.map((b) => b.section)
      : bucket === CONTACT
        ? ['Contact Us']
        : bucket === WATCH
          ? ['Watch Page']
          : bucket === STATUS
            ? ['Status Check']
            : ['Application Flow'];

    const isSelected = someEnabledFilter
      ? sectionNames.some((n) => matchesAny(enabled, n)) || matchesAny(enabled, bucket)
      : true;
    const isDisabled = matchesAny(disabled, bucket) || sectionNames.some((n) => matchesAny(disabled, n));

    let status;
    let detail;
    if (aggregateResult) {
      status = aggregateResult.status;
      detail = `${aggregateResult.count}/${aggregateResult.total} ${status === 'FAIL' ? 'failed' : status === 'PASS' ? 'passed' : 'skipped'}`;
    } else if (planned.length === 0) {
      status = 'N/A';
      detail = 'not part of this spec';
    } else if (isDisabled) {
      status = 'Not run';
      detail = 'disabled for this run';
    } else if (!isSelected) {
      status = 'Not run';
      detail = 'not selected for this run';
    } else if (normalizeReportStatus(contactStatus) === 'PASS' && bucket === CONTACT) {
      status = 'PASS';
      detail = 'recorded by Contact Us step';
    } else if (contactStatus === 'SKIPPED' && bucket === CONTACT) {
      status = 'SKIPPED';
      detail = 'skipped by Contact Us step';
    } else {
      status = 'Not run';
      detail = 'no test block executed';
    }

    result[bucket] = {
      section: bucket,
      status,
      detail,
      plannedCount: planned.length,
      executedCount: executed.length,
      disabled: isDisabled,
      selected: isSelected,
    };
  }

  return result;
}

function normalizeReportStatus(raw) {
  const s = String(raw || '').toUpperCase();
  if (s === 'PASS' || s === 'RETRY_PASS') return 'PASS';
  if (s === 'FAIL') return 'FAIL';
  if (/SKIP/i.test(s)) return 'SKIPPED';
  return s;
}

/** Compact label for a cell/chip, e.g. "PASS (2/2)" or "Not run — disabled for this run". */
function labelFor(section) {
  if (!section) return 'N/A';
  const base = String(section.status || 'N/A');
  if (/^(PASS|FAIL|SKIPPED)$/.test(base) && section.detail) {
    return `${base} (${section.detail.replace(/\s+(passed|failed|skipped)$/, '')})`;
  }
  return section.detail ? `${base} — ${section.detail}` : base;
}

/** Ordered list of sections worth showing (skip N/A for a compact summary). */
function orderedSections(resolved, { includeNA = true } = {}) {
  return ORDER.map((name) => resolved[name]).filter((s) => s && (includeNA || s.status !== 'N/A'));
}

module.exports = {
  ORDER,
  APP,
  STATUS,
  CONTACT,
  WATCH,
  resolveExecutionSections,
  labelFor,
  orderedSections,
  bucketOf,
};
