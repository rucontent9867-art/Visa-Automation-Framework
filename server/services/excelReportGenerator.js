/**
 * excelReportGenerator.js
 *
 * Flat Excel report: 16 agreed columns, one sheet per run date (DD-MM-YYYY),
 * newest sheet leftmost.
 *
 * Design:
 *  - One worksheet ("Test Results"), one row per `test()` block.
 *  - Rows are the union of planned blocks (sectionDetector.getTestsForSpec) and executed
 *    blocks (exec.testBlocks), so a declared-but-unrun test appears as NOT RUN.
 *  - Section-level columns (Application Flow / Contact Us / Watch Page) are filled on the
 *    row belonging to that section. If a section produced no rows at all, its status is
 *    surfaced on every row of the execution so it is never hidden.
 *  - Execution-level evidence (payment URL/screenshot, Preview/Document order IDs) is
 *    repeated on every row of that execution.
 *  - Rebuilt from data/store.json on every write. No migrations, no header syncing,
 *    no hidden columns.
 */

const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const store = require('./sessionStore');
const sectionDetector = require('./sectionDetector');

const EXCEL_PATH = path.join(process.cwd(), 'reports', 'test-reports.xlsx');

const APP = 'Application Flow';
const STATUS_CHECK = 'Status Check';
const CONTACT = 'Contact Us';
const WATCH = 'Watch Page';
const SECTIONS = [APP, STATUS_CHECK, CONTACT, WATCH];

const COLUMNS = [
  { header: 'Run #', key: 'run', width: 7 },
  { header: 'Date & Time', key: 'date', width: 20 },
  { header: 'Script', key: 'script', width: 26 },
  { header: 'Environment', key: 'env', width: 19 },
  { header: 'Sections Run', key: 'sectionsRun', width: 30 },
  { header: 'Duration (s)', key: 'duration', width: 11 },
  { header: 'Attempts', key: 'attempts', width: 10 },
  { header: 'Error', key: 'error', width: 36 },
  { header: 'Application Flow Status', key: 'appStatus', width: 22 },
  { header: 'Status Check Status', key: 'statusCheckStatus', width: 22 },
  { header: 'Payment Page URL', key: 'paymentUrl', width: 44 },
  { header: 'Payment Page Screenshot', key: 'paymentShot', width: 13 },
  { header: 'Preview Page Order ID', key: 'previewOrder', width: 24 },
  { header: 'Document Page Order ID', key: 'docOrder', width: 25 },
  { header: 'Contact Us Status', key: 'contactStatus', width: 19 },
  { header: 'Contact Us Screenshot', key: 'contactShot', width: 13 },
  { header: 'Watch Page Status', key: 'watchStatus', width: 20 },
  { header: 'Watch Page Screenshot', key: 'watchShot', width: 13 },
  // Phase 2 link credential popup check: dedicated result plus both evidence screenshots.
  { header: 'Link Popup Status', key: 'popupStatus', width: 18 },
  { header: 'Link Popup Prompt Screenshot', key: 'popupPromptShot', width: 15 },
  { header: 'Link Popup Unlocked Screenshot', key: 'popupUnlockedShot', width: 15 },
  // The six lookup captures, one pair per stage, so the Excel report carries the same
  // stage evidence the HTML report shows (no evidence lives only in the run folder).
  { header: 'Preview Status Screenshot', key: 'previewStatusShot', width: 14 },
  { header: 'Preview Complete Screenshot', key: 'previewCompleteShot', width: 14 },
  { header: 'Document Status Screenshot', key: 'docStatusShot', width: 14 },
  { header: 'Document Complete Screenshot', key: 'docCompleteShot', width: 14 },
  { header: 'Payment Status Screenshot', key: 'paymentStatusShot', width: 14 },
  { header: 'Payment Complete Screenshot', key: 'paymentCompleteShot', width: 14 },
  // Visual-regression evidence. Blank unless a reviewed baseline differs for this run; the
  // functional status columns above are untouched by it.
  { header: 'Visual Difference', key: 'visualDiff', width: 26 },
  { header: 'Visual Diff Image', key: 'visualDiffShot', width: 15 },
  // Failure evidence: the last screen, URL and DOM captured when a run died, so a failed
  // execution's cause is visible in the workbook without opening the run folder.
  { header: 'Failure Screenshot', key: 'failureShot', width: 13 },
  { header: 'Failure URL', key: 'failureUrl', width: 44 },
  { header: 'Failure DOM Snapshot', key: 'failureDom', width: 15 },
];

// Columns that wrap their text; used to size each row so nothing spills over.
const WRAP_COLS = [3, 5, 8, 9, 10, 15, 17, 31];

const STATUS_STYLE = {
  PASS: { fill: 'FFE8F7EE', font: 'FF15803D', accent: 'FF22C55E' },
  FAIL: { fill: 'FFFDECEC', font: 'FFB91C1C', accent: 'FFEF4444' },
  SKIPPED: { fill: 'FFF1F5F9', font: 'FF475569', accent: 'FF94A3B8' },
  'NOT RUN': { fill: 'FFFEF6E7', font: 'FFB45309', accent: 'FFF59E0B' },
  'N/A': { fill: 'FFF8FAFC', font: 'FF94A3B8', accent: 'FFCBD5E1' },
};

const THEME = {
  titleFrom: 'FF0F172A',
  titleTo: 'FF3730A3',
  header: 'FF0F172A',
  headerAccent: 'FF4F46E5',
  text: 'FF1E293B',
  muted: 'FF64748B',
  line: 'FFE2E8F0',
  zebra: 'FFF8FAFC',
  white: 'FFFFFFFF',
  link: 'FF2563EB',
};

function stripAnsi(value) {
  return String(value == null ? '' : value).replace(/\u001b\[[0-9;]*m/g, '').trim();
}

function norm(value) {
  return String(value == null ? '' : value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function baseStatus(label) {
  const s = String(label || '').toUpperCase();
  if (s.startsWith('PASS')) return 'PASS';
  if (s.startsWith('FAIL')) return 'FAIL';
  if (s.startsWith('SKIPPED')) return 'SKIPPED';
  if (s.startsWith('NOT RUN')) return 'NOT RUN';
  return 'N/A';
}

// Playwright failures carry a multi-line call log; the cell shows the message head and
// the full text goes into a hover note so rows keep a predictable height.
function condenseError(raw) {
  const clean = stripAnsi(raw).replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const head = clean.split(/Call log:/i)[0].trim() || clean;
  const limit = 120;
  if (head.length <= limit) return head;
  return head.slice(0, limit).replace(/[\s,;:.-]+$/, '') + '…';
}

function formatDateTime(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function formatDateKey(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '1970-01-01';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function safeCellText(value) {
  if (value == null || typeof value === 'number' || typeof value === 'boolean') return value;
  const str = String(value);
  if (!str || str === '—') return str;
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function isSafeHttpUrl(url) {
  return /^https?:\/\//i.test(String(url || '').trim());
}

function relShot(shotPath) {
  if (!shotPath) return '';
  const clean = String(shotPath).trim();
  if (/[\0\r\n]/.test(clean) || /\.\./.test(clean)) return '';
  if (clean.startsWith('/screenshots/')) return '.' + clean;
  if (clean.startsWith('screenshots/')) return './' + clean;
  if (clean.startsWith('/reports/')) return '.' + clean.slice('/reports'.length);
  if (clean.startsWith('reports/')) return './' + clean.slice('reports/'.length);
  return '';
}

function shotCell(shotPath) {
  const rel = relShot(shotPath);
  return rel ? { text: 'View', hyperlink: rel, tooltip: String(shotPath) } : '—';
}

function normalizeUrl(url) {
  return String(url == null ? '' : url).replace(/&amp;/gi, '&').trim();
}

function urlCell(url) {
  const clean = normalizeUrl(url);
  if (!clean || /^about:blank$/i.test(clean)) return '—';
  const safeText = safeCellText(clean);
  return isSafeHttpUrl(clean) ? { text: safeText, hyperlink: clean, tooltip: safeText } : safeText;
}

function idCell(id, url) {
  if (!id) return '—';
  const safeId = safeCellText(id);
  const cleanUrl = normalizeUrl(url);
  return cleanUrl && isSafeHttpUrl(cleanUrl)
    ? { text: safeId, hyperlink: cleanUrl, tooltip: cleanUrl }
    : safeId;
}

function normalizeSection(name) {
  const n = norm(name);
  if (!n) return '';
  if (n.includes('application')) return APP;
  if (n.includes('contact')) return CONTACT;
  if (n.includes('watch')) return WATCH;
  if (n.includes('status') || n.includes('track')) return STATUS_CHECK;
  return String(name || '').trim();
}

function sectionOfTitle(title, plannedMap) {
  const key = norm(title);
  if (plannedMap.has(key)) return normalizeSection(plannedMap.get(key)) || APP;
  for (const [plannedTitle, section] of plannedMap.entries()) {
    if (plannedTitle && (key.includes(plannedTitle) || plannedTitle.includes(key))) {
      return normalizeSection(section) || APP;
    }
  }
  if (/watch|comment on the video/.test(key)) return WATCH;
  if (/contact|enquiry|inquiry/.test(key)) return CONTACT;
  if (/status|track/.test(key)) return STATUS_CHECK;
  return APP;
}

function extractOrderId(url, stage) {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    let orderId = '';
    if (stage === 'preview') {
      orderId = parsed.searchParams.get('o') || parsed.searchParams.get('order') || '';
    } else {
      const match = parsed.pathname.match(/\/(?:document-upload|visa-payment|payment)\/([^/?#]+)/i);
      orderId = match
        ? decodeURIComponent(match[1])
        : (parsed.searchParams.get('o') || parsed.searchParams.get('order') || '');
    }
    if (!orderId) return '';

    const base64 = orderId.replace(/-/g, '+').replace(/_/g, '/');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return orderId;
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const decoded = Buffer.from(padded, 'base64').toString('utf8');
    const roundTrip = Buffer.from(decoded, 'utf8').toString('base64').replace(/=+$/, '');
    return decoded && roundTrip === padded.replace(/=+$/, '') ? decoded : orderId;
  } catch (e) {
    return '';
  }
}

function stageUrls(exec, stage) {
  const urls = [];
  if (Array.isArray(exec.directUrlVerifications)) {
    for (const v of exec.directUrlVerifications) {
      const s = v.resolvedStagePage || v.stage || '';
      if (normalizeSection(s) === normalizeSection(stage) || s === stage) {
        const url = v.resolvedUrl || v.url;
        if (url && url !== 'N/A') urls.push(url);
      }
    }
  }
  return [...new Set(urls)];
}

// Payment routes, most specific first. A generic /payment/ page is often only the chooser
// the user clicked through, while /visa-payment/<order>/ is the page that was actually reached.
const PAYMENT_ROUTES = [
  /\/(?:visa-)?payment\/[^/?#]+/i,
  /\/payment-page/i,
  /\/(?:visa-)?payment(?:\/|[?#]|$)/i,
];
// A lookup page is never the payment page, even when the stage it ran in is called "payment".
// A generic /application/payment/ checkout is kept: only the lookup routes are dropped.
const LOOKUP_ROUTE = /\/(?:[a-z0-9-]*status|track-application|track|complete-partially)\b/i;

function findPaymentPageUrl(exec) {
  const candidates = [
    ...(Array.isArray(exec.capturedUrls)
      ? exec.capturedUrls.map((u) => normalizeUrl(typeof u === 'string' ? u : u && u.url))
      : []),
    ...(Array.isArray(exec.urlHistory) ? exec.urlHistory.map((entry) => normalizeUrl(entry && entry.url)) : []),
    // Resolved lookup URLs are kept as a last resort: a checkout opened in a new tab is only
    // recorded there, and the lookup-route filter below drops the pages that are not payments.
    ...(Array.isArray(exec.directUrlVerifications)
      ? exec.directUrlVerifications.map((v) => normalizeUrl(v && v.resolvedUrl))
      : []),
    normalizeUrl(exec.paymentUrl),
  ].filter((url) => typeof url === 'string' && /^https?:\/\//i.test(url));

  const pathOf = (url) => url.replace(/^https?:\/\/[^/]+/i, '').split(/[?#]/)[0];
  for (const route of PAYMENT_ROUTES) {
    // The last URL of a given rank is the most recent one: that is where the flow ended up.
    for (let i = candidates.length - 1; i >= 0; i--) {
      const path = pathOf(candidates[i]);
      if (LOOKUP_ROUTE.test(path)) continue;
      if (route.test(path)) return candidates[i];
    }
  }
  return '';
}

/** The lookup captures per stage, preferring a "-result" capture over its lookup form. */
function lookupShots(shots) {
  const pick = (stage, kind) => {
    const candidates = shots.filter((p) => {
      const base = String(p).split('/').pop().toLowerCase();
      if (!base.startsWith(`${stage}-`)) return false;
      const rest = base.slice(stage.length + 1);
      return kind === 'status' ? /(status|track)/.test(rest) : /(complete|partial)/.test(rest);
    });
    return candidates.find((p) => /result/.test(String(p).toLowerCase())) || candidates[0] || '';
  };
  return {
    previewStatusShot: pick('preview', 'status'),
    previewCompleteShot: pick('preview', 'complete'),
    docStatusShot: pick('document-upload', 'status'),
    docCompleteShot: pick('document-upload', 'complete'),
    paymentStatusShot: pick('payment', 'status'),
    paymentCompleteShot: pick('payment', 'complete'),
  };
}

function executionEvidence(exec, screenshotsEnabled = true) {
  const rawShots = (Array.isArray(exec.screenshots) ? exec.screenshots : [])
    .filter((s) => typeof s === 'string' && s && s !== 'N/A');
  if (exec.screenshotPath && exec.screenshotPath !== 'N/A') rawShots.push(exec.screenshotPath);
  const shots = screenshotsEnabled ? rawShots : [];

  // A payment-stage direct-URL verification usually points at the lookup page, so URLs are
  // ranked by how specific their payment route is and lookup routes are skipped.
  const paymentUrl = findPaymentPageUrl(exec);

  // The payment page capture, never a payment-stage lookup capture (those show the form, not
  // the checkout page) — hence the lookup/assertion names are excluded from the fallback.
  const paymentShot = shots.find((p) => /payment-page\.png$/i.test(p))
    || shots.find((p) => /payment/i.test(p) && !/status|assertion|partial/i.test(p))
    || '';
  const contactShot = screenshotsEnabled
    ? ((exec.contactUsScreenshot && exec.contactUsScreenshot !== 'N/A' ? exec.contactUsScreenshot : '')
      || shots.find((p) => /contact-us.*success/i.test(p))
      || shots.find((p) => /contact-us/i.test(p))
      || '')
    : '';
  const watchShot = shots.find((p) => /watch/i.test(p)) || '';

  const previewUrl = stageUrls(exec, 'preview')[0]
    || (exec.completePartiallyUrl && exec.completePartiallyUrl !== 'N/A' ? exec.completePartiallyUrl : '')
    || '';
  const docUrl = stageUrls(exec, 'document-upload')[0] || '';
  const previewOrderId = extractOrderId(previewUrl, 'preview')
    || extractOrderId(paymentUrl, 'document');

  return {
    paymentUrl,
    paymentShot,
    contactShot,
    watchShot,
    previewOrderId,
    previewOrderUrl: previewUrl,
    docOrderId: extractOrderId(docUrl, 'document'),
    docOrderUrl: docUrl,
    ...lookupShots(shots),
  };
}

function notRunReason(section, sessionOptions) {
  const enabled = Array.isArray(sessionOptions.enabledSections) ? sessionOptions.enabledSections : [];
  const disabled = Array.isArray(sessionOptions.disabledSections) ? sessionOptions.disabledSections : [];
  const target = norm(section);
  const matches = (list) => list.some((n) => {
    const v = norm(n);
    return v && (v === target || v.includes(target) || target.includes(v));
  });
  if (matches(disabled)) return 'disabled';
  if (enabled.length > 0 && !matches(enabled)) return 'not selected';
  return 'no block run';
}

function sectionStatus(section, executedBlocks, plannedBlocks, exec, sessionOptions) {
  const opts = sessionOptions || {};
  const effectiveOptions = {
    ...opts,
    enabledSections: Array.isArray(exec.enabledSections) ? exec.enabledSections : opts.enabledSections,
    disabledSections: Array.isArray(exec.disabledSections) ? exec.disabledSections : opts.disabledSections,
  };
  if (executedBlocks.length > 0) {
    const total = executedBlocks.length;
    const passed = executedBlocks.filter((b) => /^(PASS|RETRY_PASS)$/i.test(String(b.status || ''))).length;
    const failed = executedBlocks.filter((b) => /^FAIL/i.test(String(b.status || ''))).length;
    const skipped = executedBlocks.filter((b) => /SKIP/i.test(String(b.status || ''))).length;
    if (failed > 0) return `FAIL (${failed}/${total})`;
    if (skipped === total) return `SKIPPED (${total}/${total})`;
    return `PASS (${passed}/${total})`;
  }
  if (plannedBlocks.length > 0) {
    // Status-only Contact Us executions have no test block but still carry a result.
    if (section === CONTACT && /^(PASS|FAIL)$/i.test(String(exec.contactUsStatus || '').toUpperCase())) {
      return `${String(exec.contactUsStatus).toUpperCase()} (1/1)`;
    }
    return `NOT RUN — ${notRunReason(section, effectiveOptions)}`;
  }
  return 'N/A — not in spec';
}

function visualCells(exec, screenshotsEnabled = true) {
  if (!screenshotsEnabled) return { text: '', url: '' };
  const blocks = Array.isArray(exec.testBlocks) ? exec.testBlocks : [];
  let mismatches = 0;
  let errors = 0;
  let changed = 0;
  let total = 0;
  let totalRegions = 0;
  let firstDiff = '';
  for (const block of blocks) {
    const items = block && block.visual && Array.isArray(block.visual.items) ? block.visual.items : [];
    for (const item of items) {
      if (item.status === 'COMPARE_ERROR') errors += 1;
      if (item.status !== 'MISMATCH') continue;
      mismatches += 1;
      changed += Number(item.changedPixels) || 0;
      total += Number(item.totalPixels) || 0;
      if (Array.isArray(item.regions)) totalRegions += item.regions.length;
      if (!firstDiff && item.diffUrl) firstDiff = item.diffUrl;
    }
  }
  // Blank for matches and for slots with no baseline yet; a comparison that could not run is
  // its own state and must never look like a clean match.
  if (!mismatches) {
    return errors ? { text: `COMPARE_ERROR — ${errors} capture${errors === 1 ? '' : 's'}`, url: '' } : { text: '', url: '' };
  }
  const pct = total ? ((changed / total) * 100).toFixed(2) : '0.00';
  const regionsSuffix = totalRegions > 0 ? `, ${totalRegions} error section${totalRegions === 1 ? '' : 's'}` : '';
  const diffRel = firstDiff ? firstDiff.replace(/^\/reports\//, './') : '';
  return {
    text: `MISMATCH — ${mismatches} capture${mismatches === 1 ? '' : 's'}, ${pct}% px${regionsSuffix}`,
    // Diff images live under reports/visual-diffs, next to this workbook.
    url: /^\.\/[A-Za-z0-9._/-]+$/.test(diffRel) && !diffRel.includes('..') ? diffRel : '',
  };
}

function buildRows() {
  const data = store.getAllData();
  const sessions = (data.sessions || []).slice().sort((a, b) => (a.runNumber || 0) - (b.runNumber || 0));
  const planCache = new Map();
  const rows = [];

  for (const session of sessions) {
    const executions = (store.getExecutionsForSession(session.id) || [])
      .filter((e) => !isGhostExecution(e) && !isMissingSectionSkip(e, session.options || {}, planCache))
      .slice()
      .sort((a, b) => new Date(a.startTime || 0) - new Date(b.startTime || 0));

    for (const exec of executions) {
      const script = exec.testScript;
      if (!planCache.has(script)) {
        try {
          planCache.set(script, sectionDetector.getTestsForSpec(script) || []);
        } catch (e) {
          planCache.set(script, []);
        }
      }
      const planned = planCache.get(script);
      const plannedMap = new Map(planned.map((b) => [norm(b.title), b.section]));
      const executed = Array.isArray(exec.testBlocks) ? exec.testBlocks : [];
      const executedWithSection = executed.map((block) => ({
        block,
        section: sectionOfTitle(block.title, plannedMap),
      }));
      const plannedWithSection = planned.map((block) => ({
        block,
        section: normalizeSection(block.section) || sectionOfTitle(block.title, plannedMap),
      }));

      const sectionStatuses = {};
      for (const section of SECTIONS) {
        const executedBlocks = executedWithSection.filter((x) => x.section === section).map((x) => x.block);
        const plannedBlocks = plannedWithSection.filter((x) => x.section === section).map((x) => x.block);
        sectionStatuses[section] = sectionStatus(section, executedBlocks, plannedBlocks, exec, session.options || {});
      }

      const screenshotsEnabled = !(session.options && session.options.enableScreenshotCapture === false);
      const evidence = executionEvidence(exec, screenshotsEnabled);
      const visual = visualCells(exec, screenshotsEnabled);
      const attempts = exec.retries != null ? exec.retries + 1 : 1;
      // Compact intent summary: user-selected sections intersected with what this spec declares.
      const canonicalSections = ['Application Flow', 'Status Check', 'Contact Us', 'Watch Page'];
      const specSections = new Set(planned.map((b) => normalizeSection(b.section)).filter(Boolean));
      const sessionEnabledSections = session.options && session.options.enabledSections;
      const enabledSections = Array.isArray(exec.enabledSections)
        ? exec.enabledSections
        : (Array.isArray(sessionEnabledSections) && sessionEnabledSections.length > 0
          ? sessionEnabledSections
          : planned.map((b) => b.section).filter(Boolean));
      const enabledLower = new Set(enabledSections.map((n) => norm(n)));
      const sectionsRun = canonicalSections
        .filter((name) => enabledLower.has(norm(name)) && specSections.has(name))
        .join(', ') || '—';
      const dateStr = formatDateTime(exec.startTime || session.createdAt);
      const isLoggedIn = typeof exec.testOnLogin === 'boolean' ? exec.testOnLogin : !!(session.options && session.options.testOnLogin);
      const authModeLabel = exec.loginAuthMode || (session.options && session.options.loginAuthMode) || 'credentials';
      const isPopupCheck = typeof exec.popupCheckEnabled === 'boolean' ? exec.popupCheckEnabled : !!(session.options && session.options.popupCheckEnabled);
      const popupStatusLabel = exec.popupCheckStatus || 'SKIPPED';
      const popupResults = Array.isArray(exec.popupCheckResults) ? exec.popupCheckResults : [];
      const popupPromptShot = popupResults.map((r) => r && r.promptScreenshot).find((p) => p && p !== 'N/A') || '';
      const popupUnlockedShot = popupResults.map((r) => r && r.unlockedScreenshot).find((p) => p && p !== 'N/A') || '';
      const loginStatusLabel = exec.loginStatus || (isLoggedIn ? 'SKIPPED' : '');
      const envStr = `${exec.device || 'Desktop'} / ${exec.browser || 'Chromium'}${isLoggedIn ? ` [Logged In: ${authModeLabel}${loginStatusLabel ? ` · ${loginStatusLabel}` : ''}]` : ''}${isPopupCheck ? ` [Link Popup: ${popupStatusLabel}]` : ''}`;
      const isFailure = /^FAIL/i.test(String(exec.status || ''));
      const rawError = isFailure ? stripAnsi(exec.error || exec.failedStep || '') : '';
      const failedShot = isFailure
        ? ((Array.isArray(exec.screenshots) ? exec.screenshots : []).find((s) => /-failed\.png$/i.test(String(s)))
          || (/-failed\.png$/i.test(String(exec.screenshotPath || '')) ? exec.screenshotPath : ''))
        : '';

      rows.push({
        run: session.runNumber != null ? session.runNumber : '—',
        date: dateStr,
        dateKey: formatDateKey(session.createdAt || exec.startTime),
        script: safeCellText(script || '—'),
        env: safeCellText(envStr),
        sectionsRun: safeCellText(sectionsRun),
        duration: exec.duration != null ? exec.duration : '—',
        attempts,
        error: isFailure ? (safeCellText(condenseError(rawError)) || '—') : '—',
        errorFull: rawError.replace(/\s+/g, ' ').trim(),
        appStatus: sectionStatuses[APP],
        statusCheckStatus: sectionStatuses[STATUS_CHECK],
        paymentUrl: urlCell(evidence.paymentUrl),
        paymentShot: shotCell(evidence.paymentShot),
        previewOrder: idCell(evidence.previewOrderId, evidence.previewOrderUrl),
        docOrder: idCell(evidence.docOrderId, evidence.docOrderUrl),
        contactStatus: sectionStatuses[CONTACT],
        contactShot: shotCell(evidence.contactShot),
        watchStatus: sectionStatuses[WATCH],
        watchShot: shotCell(evidence.watchShot),
        popupStatus: isPopupCheck ? safeCellText(popupStatusLabel) : '—',
        popupPromptShot: shotCell(popupPromptShot),
        popupUnlockedShot: shotCell(popupUnlockedShot),
        previewStatusShot: shotCell(evidence.previewStatusShot),
        previewCompleteShot: shotCell(evidence.previewCompleteShot),
        docStatusShot: shotCell(evidence.docStatusShot),
        docCompleteShot: shotCell(evidence.docCompleteShot),
        paymentStatusShot: shotCell(evidence.paymentStatusShot),
        paymentCompleteShot: shotCell(evidence.paymentCompleteShot),
        visualDiff: safeCellText(visual.text),
        visualDiffShot: visual.url ? { text: 'View diff', hyperlink: visual.url, tooltip: visual.url } : '',
        failureShot: shotCell(failedShot || ''),
        failureUrl: urlCell(exec.failureUrl && exec.failureUrl !== 'N/A' ? exec.failureUrl : ''),
        failureDom: shotCell(exec.failureDomPath && exec.failureDomPath !== 'N/A' ? exec.failureDomPath : ''),
      });
    }
  }
  return rows;
}

function isGhostExecution(exec) {
  const blocks = Array.isArray(exec.testBlocks) ? exec.testBlocks.length : 0;
  const pass = Number(exec.passCount) || 0;
  const fail = Number(exec.failCount) || 0;
  const status = String(exec.status || '').toUpperCase();
  return (status === 'PASS' || status === 'RETRY_PASS') && blocks === 0 && pass === 0 && fail === 0;
}

function isMissingSectionSkip(exec, sessionOptions = {}, planCache = null) {
  if (String(exec && exec.status || '').toUpperCase() !== 'SKIPPED') return false;
  const reason = String(exec.sectionSkipReason || exec.error || '');
  if (/no\s+.+\s+test block in this spec|nothing to run/i.test(reason)) return true;
  const enabled = Array.isArray(exec.enabledSections) && exec.enabledSections.length
    ? exec.enabledSections
    : (Array.isArray(sessionOptions.enabledSections) ? sessionOptions.enabledSections : []);
  if (!enabled.length) return false;
  let planned = planCache && planCache.get(exec.testScript);
  if (!planned) {
    try { planned = sectionDetector.getTestsForSpec(exec.testScript) || []; }
    catch { planned = []; }
    if (planCache) planCache.set(exec.testScript, planned);
  }
  if (planned.length === 0) return true;
  const enabledLower = new Set(enabled.map((s) => norm(s)));
  return !planned.some((b) => enabledLower.has(norm(b.section)));
}

function paint(cell, argb) {
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb } };
}

function styleTitleBar(worksheet, titleText, meta) {
  worksheet.mergeCells('A1:AF1');
  const title = worksheet.getCell('A1');
  title.value = titleText;
  title.font = { name: 'Segoe UI', size: 16, bold: true, color: { argb: THEME.white } };
  title.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  title.fill = {
    type: 'gradient',
    gradient: 'angle',
    degree: 0,
    stops: [
      { position: 0, color: { argb: THEME.titleFrom } },
      { position: 1, color: { argb: THEME.titleTo } },
    ],
  };
  worksheet.getRow(1).height = 42;

  worksheet.mergeCells('A2:AF2');
  const subtitle = worksheet.getCell('A2');
  subtitle.value = meta;
  subtitle.font = { name: 'Segoe UI', size: 10, color: { argb: 'FF475569' } };
  subtitle.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  paint(subtitle, 'FFF1F5F9');
  worksheet.getRow(2).height = 24;
}

function styleKpis(worksheet, cards) {
  // Card widths are chosen so the merged blocks are roughly equal on screen.
  const ranges = ['A3:E3', 'F3:J3', 'K3:N3', 'O3:R3', 'S3:W3'];
  cards.forEach((card, index) => {
    const range = ranges[index];
    if (!range) return;
    worksheet.mergeCells(range);
    const cell = worksheet.getCell(range.split(':')[0]);
    cell.value = {
      richText: [
        { text: card.label + '\n', font: { name: 'Segoe UI', size: 8, bold: true, color: { argb: THEME.muted } } },
        { text: String(card.value), font: { name: 'Segoe UI', size: 18, bold: true, color: { argb: card.color } } },
      ],
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    paint(cell, card.fill);
    cell.border = { bottom: { style: 'medium', color: { argb: card.color } } };
  });
  worksheet.getRow(3).height = 52;
}

function styleHeader(row) {
  row.height = 34;
  row.eachCell((cell) => {
    cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: THEME.white } };
    paint(cell, THEME.header);
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = { bottom: { style: 'medium', color: { argb: THEME.headerAccent } } };
  });
}

function textOf(value) {
  if (value == null) return '';
  if (typeof value === 'object') {
    if (value.richText) return value.richText.map((t) => t.text).join('');
    if (value.text != null) return String(value.text);
    return '';
  }
  return String(value);
}

function wrappedLines(value, width) {
  const text = textOf(value);
  if (!text) return 1;
  const perLine = Math.max(4, Math.floor(width * 1.05));
  return text
    .split('\n')
    .reduce((total, part) => total + Math.max(1, Math.ceil(part.length / perLine)), 0);
}

function styleRow(row, values, index) {
  const band = index % 2 === 1 ? THEME.zebra : THEME.white;
  const statusCols = [9, 10, 15, 17, 19];
  let lines = 1;

  row.eachCell({ includeEmpty: true }, (cell, col) => {
    if (typeof cell.value === 'object' && cell.value && cell.value.hyperlink) {
      cell.font = { name: 'Segoe UI', size: 9.5, color: { argb: THEME.link }, underline: true };
    } else {
      cell.font = { name: 'Segoe UI', size: 9.5, color: { argb: THEME.text } };
    }
    cell.alignment = {
      vertical: 'middle',
      horizontal: [1, 6, 7].includes(col) ? 'center' : 'left',
      wrapText: WRAP_COLS.includes(col),
    };
    cell.border = { bottom: { style: 'hair', color: { argb: THEME.line } } };
    if (!statusCols.includes(col)) paint(cell, band);
    if (WRAP_COLS.includes(col)) {
      lines = Math.max(lines, wrappedLines(cell.value, COLUMNS[col - 1].width));
    }
  });

  // Row height follows the tallest wrapped cell so text never overlaps the next row.
  row.height = 12 * lines + 8;

  if (values && values.errorFull) {
    row.getCell(8).note = { texts: [{ text: values.errorFull.slice(0, 2000) }] };
  }

  const durationCell = row.getCell(6);
  if (typeof durationCell.value === 'number') durationCell.numFmt = '0.0';
  if (typeof row.getCell(1).value === 'number') row.getCell(1).numFmt = '0';
  if (typeof row.getCell(7).value === 'number') row.getCell(7).numFmt = '0';

  const statuses = [
    { col: 9, value: values.appStatus },
    { col: 10, value: values.statusCheckStatus },
    { col: 15, value: values.contactStatus },
    { col: 17, value: values.watchStatus },
    { col: 19, value: values.popupStatus },
  ];
  for (const { col, value } of statuses) {
    if (!value) continue;
    const key = baseStatus(value);
    const style = STATUS_STYLE[key];
    if (!style) continue;
    const cell = row.getCell(col);
    paint(cell, style.fill);
    cell.font = { name: 'Segoe UI', size: 9.5, bold: key !== 'N/A', color: { argb: style.font } };
    cell.border = {
      left: { style: 'thick', color: { argb: style.accent } },
      bottom: { style: 'hair', color: { argb: THEME.line } },
    };
  }
}

function styleFooter(worksheet, text) {
  const row = worksheet.addRow([]);
  worksheet.mergeCells(`A${row.number}:AF${row.number}`);
  const cell = worksheet.getCell(`A${row.number}`);
  cell.value = text;
  cell.font = { name: 'Segoe UI', size: 8.5, italic: true, color: { argb: 'FF94A3B8' } };
  cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  cell.border = { top: { style: 'thin', color: { argb: THEME.line } } };
  row.height = 24;
}

let activeExcelPromise = null;
let rerunExcelRequested = false;

async function writeExcelReportOnce() {
  try {
    const dir = path.dirname(EXCEL_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    const rows = buildRows();
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Visa Automation Framework';
    workbook.created = new Date();

    const grouped = new Map();
    for (const row of rows) {
      const key = row.dateKey || formatDateKey(new Date());
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(row);
    }
    if (grouped.size === 0) {
      grouped.set(formatDateKey(new Date()), []);
    }
    const dates = [...grouped.keys()].sort().reverse(); // newest day first (leftmost)
    const generated = formatDateTime(new Date());

    dates.forEach((dateKey, dateIndex) => {
      const dateRows = grouped.get(dateKey) || [];
      const sheetName = dateKey.split('-').reverse().join('-'); // YYYY-MM-DD -> DD-MM-YYYY

      const worksheet = workbook.addWorksheet(sheetName, {
        views: [{ state: 'frozen', xSplit: 0, ySplit: 5, zoomScale: 90 }],
      });
      worksheet.columns = COLUMNS.map((c) => ({ key: c.key, width: c.width }));
      worksheet.properties.tabColor = { argb: dateIndex === 0 ? 'FF4F46E5' : 'FF94A3B8' };

      const sectionValues = dateRows.flatMap((r) => [r.appStatus, r.statusCheckStatus, r.contactStatus, r.watchStatus]);
      const passSections = sectionValues.filter((v) => /^PASS/i.test(String(v))).length;
      const failSections = sectionValues.filter((v) => /^FAIL/i.test(String(v))).length;
      const notRunSections = sectionValues.filter((v) => /^NOT RUN/i.test(String(v))).length;
      const runCount = new Set(dateRows.map((r) => String(r.run))).size;

      styleTitleBar(
        worksheet,
        `VISA AUTOMATION   ·   TEST EXECUTION REPORT   ·   ${sheetName}`,
        `Generated ${generated}   ·   ${runCount} runs   ·   ${dateRows.length} executions   ·   ${passSections} passing section results`,
      );
      styleKpis(worksheet, [
        { label: 'EXECUTIONS', value: dateRows.length, color: 'FF0F172A', fill: 'FFF1F5F9' },
        { label: 'RUNS', value: runCount, color: 'FF0F172A', fill: 'FFF1F5F9' },
        { label: 'PASSING SECTIONS', value: passSections, color: 'FF15803D', fill: 'FFE8F7EE' },
        { label: 'FAILING SECTIONS', value: failSections, color: 'FFB91C1C', fill: 'FFFDECEC' },
        { label: 'NOT RUN', value: notRunSections, color: 'FFB45309', fill: 'FFFEF6E7' },
      ]);

      const spacer = worksheet.addRow([]);
      spacer.height = 8;

      const headerRow = worksheet.addRow(COLUMNS.map((c) => c.header));
      styleHeader(headerRow);
      headerRow.height = 40;

      dateRows.forEach((values, index) => {
        styleRow(worksheet.addRow(values), values, index);
      });
      if (dateRows.length === 0) {
        const empty = worksheet.addRow({ script: 'No test history yet', error: 'Run a test suite to populate this report.' });
        styleRow(empty, {}, 0);
      }

      const lastDataRow = worksheet.rowCount;
      worksheet.autoFilter = { from: `A${headerRow.number}`, to: `AF${lastDataRow}` };

      styleFooter(
        worksheet,
        `Visa Automation Framework   ·   ${sheetName}   ·   ${dateRows.length} executions   ·   generated ${generated}   ·   statuses: PASS / FAIL / SKIPPED / NOT RUN / N/A`,
      );

      worksheet.pageSetup = {
        orientation: 'landscape',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        margins: { left: 0.3, right: 0.3, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
      };
      worksheet.headerFooter = {
        oddFooter: '&LGenerated by Visa Automation Framework&RPage &P of &N',
      };
    });

    const tmpPath = `${EXCEL_PATH}.tmp`;
    try {
      await workbook.xlsx.writeFile(tmpPath);
      fs.renameSync(tmpPath, EXCEL_PATH);
    } catch (writeErr) {
      console.warn('[excelReportGenerator] Unable to write reports/test-reports.xlsx (file may be open or locked):', writeErr.message);
    } finally {
      try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
    }
    return EXCEL_PATH;
  } catch (err) {
    console.error('[excelReportGenerator] Unexpected error generating Excel report:', err.message);
    throw err;
  }
}

async function updateExcelReportDisk() {
  if (activeExcelPromise) {
    rerunExcelRequested = true;
    return activeExcelPromise;
  }
  activeExcelPromise = (async () => {
    try {
      let result;
      do {
        rerunExcelRequested = false;
        result = await writeExcelReportOnce();
      } while (rerunExcelRequested);
      return result;
    } finally {
      activeExcelPromise = null;
    }
  })();
  return activeExcelPromise;
}

module.exports = {
  updateExcelReportDisk,
  EXCEL_PATH,
};
