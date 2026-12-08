/**
 * reportViewerService.js
 *
 * One place that turns the stored session history into a report a human can actually read:
 *
 *   getHub()                 compact numbers + the latest sessions, for the dashboard tiles
 *   buildSessionModel(id)    the same data as plain JSON (handy for debugging / API use)
 *   renderSessionHtml(id)    a standalone, self-contained HTML page for one session
 *
 * Design notes
 *  - Nothing here mutates the store: it is a pure read of sessionStore + the screenshots folder.
 *  - The dashboard never renders the whole report inline any more; it links to these pages in a
 *    new tab, so a long run cannot push the rest of the dashboard off-screen.
 *  - Screenshots are discovered from disk (screenshots/<sessionTimestamp>/<portal>/*.png) as well
 *    as from the execution record, so every capture a run wrote is listed with a name, a stage
 *    label and a link that opens the full image in a new tab.
 */
const fs = require('fs');
const path = require('path');
const store = require('./sessionStore');
const sectionDetector = require('./sectionDetector');

// scanAllSections() re-parses every spec on each call (expensive); cache for the life of
// the process since specs only change on a server restart.
let _scanCache = null;
function scanAllSectionsCached() {
  if (!_scanCache) {
    try { _scanCache = sectionDetector.scanAllSections(); }
    catch (e) { _scanCache = { specMap: {} }; }
  }
  return _scanCache;
}
const sectionStatusResolver = require('./sectionStatusResolver');

const SHOTS_ROOT = path.join(process.cwd(), 'screenshots');

// ── small utilities ────────────────────────────────────────────────
const esc = (v) =>
  String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const stripAnsi = (v) => String(v || '').replace(/\u001b\[[0-9;]*m/g, '');
const num = (v) => (typeof v === 'number' && isFinite(v) ? v : Number(v) || 0);

/** "Kyrgyzstan-evisa.spec.ts" -> "Kyrgyzstan Evisa", for the table's script column. */
function prettyScript(file) {
  return String(file || '')
    .replace(/\.spec\.ts$/, '')
    .split(/[-_]/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

const fmtDate = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
};
/** Playwright durations are seconds (18.3) in the store, but be tolerant of ms too. */
function toMs(v) {
  const n = num(v);
  if (!n) return 0;
  return n < 600 ? Math.round(n * 1000) : Math.round(n);
}

const fmtDuration = (ms) => {
  const s = Math.max(0, Math.round(num(ms) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${String(s % 60).padStart(2, '0')}s`;
};

/** Turn a capture filename into a readable stage label. */
function stageLabel(file, fallback) {
  const base = path.basename(file || '').replace(/\.(png|jpe?g|webp)$/i, '');
  const lower = base.toLowerCase();
  const rules = [
    // Lookup evidence is named <stage>-<lookup>-form/-result; the lookup is the story there,
    // not the stage word in front of it.
    [/visa-status|application-status|status-lookup/, 'Status lookup'],
    [/complete-?partially|complete-ongoing|partial-lookup/, 'Partial application lookup'],
    [/registration|register/, 'Registration page'],
    [/application-detail|applicant-detail|applicant/, 'Applicant details'],
    [/doc-page|document-upload|upload-page/, 'Document upload page'],
    [/payment-page|payment/, 'Payment page'],
    [/preview-failed/, 'Preview rejected'],
    [/preview/, 'Preview page'],
    [/contact-?us/, 'Contact Us'],
    [/watch-?page|comment/, 'Watch page comment'],
    [/captured-?url/, 'Captured URL page'],
    [/failed|failure/, 'Failure capture'],
    [/final|success|passed/, 'Success capture'],
  ];
  for (const [re, label] of rules) if (re.test(lower)) return label;
  if (fallback) return fallback;
  const tail = base.split('-').slice(-2).join(' ');
  return tail ? tail.replace(/\b\w/g, (c) => c.toUpperCase()) : 'Capture';
}

/** How a capture relates to the run, when the filename does not say. */
function captureRole(file) {
  const lower = String(file || '').toLowerCase();
  if (lower.includes('contact')) return 'Contact Us';
  if (lower.includes('visa-status') || lower.includes('complete-partially')) return 'Lookup';
  if (lower.includes('failed')) return 'Failure';
  return 'Capture';
}

function fileSizeLabel(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const STATUS_TONE = {
  PASS: 'ok', COMPLETED: 'ok',
  FAIL: 'bad', ERROR: 'bad',
  PARTIAL: 'warn', RUNNING: 'warn', PENDING: 'warn', STOPPED: 'muted', CANCELLED: 'muted', SKIP: 'muted',
};
const tone = (status) => STATUS_TONE[String(status || '').toUpperCase()] || 'muted';

// ── data collection ────────────────────────────────────────────────

/**
 * The page each capture was taken on, keyed by image file name.
 *
 * The capture helper writes screenshots/<ts>/<portal>/captures.json (name -> URL); runs from
 * before that sidecar fall back to the URL recorded in the DOM snapshot's header comment, so
 * older sessions still show the real page instead of the lookup form next to their shots.
 */
const captureUrlCache = new Map();
const CAPTURE_CACHE_LIMIT = 200;

/** mtime of a path, or '' when it does not exist (never throws). */
function mtimeStamp(target) {
  try {
    return String(fs.statSync(target).mtimeMs);
  } catch {
    return '';
  }
}

function captureUrlsFor(sessionTimestamp, portal) {
  const dir = sessionTimestamp && portal ? path.join(SHOTS_ROOT, String(sessionTimestamp), portal) : '';
  // Key on the files this function actually reads, not just the directory: rewriting
  // captures.json in place leaves the parent directory's mtime untouched, so a re-run used
  // to keep serving the previous run's URL map.
  const stamp = dir
    ? [mtimeStamp(dir), mtimeStamp(path.join(dir, 'captures.json')), mtimeStamp(path.join(dir, 'dom'))].join(':')
    : '';
  const key = `${dir}|${stamp}`;
  if (captureUrlCache.has(key)) return captureUrlCache.get(key);
  if (captureUrlCache.size > CAPTURE_CACHE_LIMIT) captureUrlCache.clear();

  const map = new Map();
  if (dir && fs.existsSync(dir)) {
    const sidecar = path.join(dir, 'captures.json');
    if (fs.existsSync(sidecar)) {
      try {
        const data = JSON.parse(fs.readFileSync(sidecar, 'utf8'));
        for (const [name, url] of Object.entries(data || {})) {
          if (typeof url === 'string' && /^https?:\/\//i.test(url)) map.set(name, url);
        }
      } catch {
        /* fall through to the DOM headers */
      }
    }
    const domDir = path.join(dir, 'dom');
    if (fs.existsSync(domDir)) {
      let entries = [];
      try {
        entries = fs.readdirSync(domDir);
      } catch {
        entries = [];
      }
      for (const file of entries) {
        if (!/\.html$/i.test(file)) continue;
        const png = file.replace(/\.html$/i, '').replace(/-png$/i, '') + '.png';
        if (map.has(png)) continue;
        try {
          const head = fs.readFileSync(path.join(domDir, file), 'utf8').slice(0, 400);
          const m = head.match(/<!--\s*url:\s*(\S+)\s*-->/i);
          if (m) map.set(png, m[1]);
        } catch {
          /* skip unreadable snapshot */
        }
      }
    }
  }
  captureUrlCache.set(key, map);
  return map;
}

/** Every image under screenshots/<sessionTimestamp>/<portal>/, keyed by portal key. */
function diskCaptures(sessionTimestamp) {
  const out = [];
  if (!sessionTimestamp) return out;
  const dir = path.join(SHOTS_ROOT, String(sessionTimestamp));
  if (!fs.existsSync(dir)) return out;
  const walk = (abs, portal) => {
    let entries = [];
    try {
      entries = fs.readdirSync(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(abs, entry.name);
      if (entry.isDirectory()) {
        walk(full, portal || entry.name);
        continue;
      }
      if (!/\.(png|jpe?g|webp)$/i.test(entry.name)) continue;
      let size = 0;
      try {
        size = fs.statSync(full).size;
      } catch {
        /* keep 0 */
      }
      const rel = path.relative(process.cwd(), full).split(path.sep).join('/');
      out.push({
        name: entry.name,
        portal: portal || entry.name,
        url: '/' + rel,
        bytes: size,
        sizeLabel: fileSizeLabel(size),
        label: stageLabel(entry.name),
        role: captureRole(entry.name),
      });
    }
  };
  walk(dir, '');
  return out;
}

function collectUrls(exec) {
  const seen = new Map();
  const add = (url, label, at) => {
    if (!url || !/^https?:\/\//i.test(String(url))) return;
    const key = String(url);
    const prev = seen.get(key);
    if (prev) {
      if (label && !prev.labels.includes(label)) prev.labels.push(label);
      return;
    }
    seen.set(key, { url: key, labels: label ? [label] : [], at: at || '' });
  };
  add(exec.paymentUrl, 'Payment page', '');
  add(exec.visaStatusUrl, 'Status lookup', '');
  add(exec.completePartiallyUrl, 'Partial application lookup', '');
  for (const u of Array.isArray(exec.capturedUrls) ? exec.capturedUrls : []) add(u, 'Captured', '');
  for (const h of Array.isArray(exec.urlHistory) ? exec.urlHistory : []) add(h.url, h.label, h.timestamp);
  return [...seen.values()];
}

function collectShots(exec, diskShots) {
  const portal = String(exec.testScript || '').replace(/\.spec\.ts$/, '');
  const mine = diskShots.filter((s) => s.portal === portal);
  const shots = mine.map((s) => ({ ...s, source: 'run folder' }));
  const push = (urlPath, label) => {
    // Only real image paths: some records carry placeholders like "N/A" here.
    if (!urlPath || typeof urlPath !== 'string') return;
    if (!/^\//.test(urlPath) || !/\.(png|jpe?g|webp)$/i.test(urlPath)) return;
    const exists = shots.some((s) => s.url === urlPath);
    if (exists) return;
    shots.push({
      name: path.basename(urlPath),
      portal,
      url: urlPath,
      bytes: 0,
      sizeLabel: '',
      label,
      role: captureRole(urlPath),
      source: 'execution record',
    });
  };
  // Fallback: use the execution record's own screenshot list when the disk scan missed them.
  if (Array.isArray(exec.screenshots)) {
    for (const shot of exec.screenshots) {
      push(typeof shot === 'string' ? shot : (shot && shot.url), 'Execution record');
    }
  }
  push(exec.screenshotPath, 'Failure capture');
  push(exec.contactUsScreenshot, 'Contact Us');
  push(exec.visaStatusScreenshot, 'Status lookup');
  push(exec.completePartiallyScreenshot, 'Partial application lookup');
  return shots;
}

function statusAssertionSlug(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function addStatusAssertionLabels(exec, shots) {
  if (!shots.some((shot) => /-assertion-[a-z0-9-]+(?:\.[a-z0-9]+)?$/i.test(String(shot.name || '')))) {
    return shots;
  }

  const specKey = path.basename(String(exec.testScript || '')).replace(/\.spec\.ts$/i, '').toLowerCase();
  const portalKey = specKey === 'bahrain-visa' ? 'bahrain-visas' : specKey;
  let entries = [];
  try {
    const configPath = path.join(process.cwd(), 'tests', 'status-verifications.json');
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    const portal = config.portals && config.portals[portalKey];
    entries = portal && Array.isArray(portal.entries) ? portal.entries : [];
  } catch (err) {
    console.error('[reportViewerService] Could not load status assertions:', err.message);
  }

  return shots.map((shot) => {
    const name = String(shot.name || '');
    const assertionMatch = name.match(/-assertion-([a-z0-9]+(?:-[a-z0-9]+)*)(?:\.[a-z0-9]+)?$/i);
    const identity = name.match(/^status-([a-z0-9]+)-([^-]+)-/i);
    if (!assertionMatch || !identity) return shot;

    const entry = entries.find((candidate) =>
      String(candidate.orderId || '').toLowerCase() === identity[1].toLowerCase() &&
      String(candidate.passportNumber || '') === identity[2]
    );
    const expected = entry && Array.isArray(entry.expectedStatus)
      ? entry.expectedStatus
      : entry && typeof entry.expectedStatus === 'string'
        ? [entry.expectedStatus]
        : [];
    const assertion = expected.find((value) => statusAssertionSlug(value) === assertionMatch[1]) ||
      assertionMatch[1].split('-').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');

    return { ...shot, statusAssertion: assertion };
  });
}

/** Every test() declared in the spec, so the report shows what ran and what did not. */
function plannedTestsFor(specFile) {
  try {
    const map = scanAllSectionsCached().specMap || {};
    return (map[specFile] || []).map((b) => ({ title: b.title, section: b.section }));
  } catch {
    return [];
  }
}

function sectionsRunFor(exec, enabledSections) {
  const canonical = ['Application Flow', 'Status Check', 'Contact Us', 'Watch Page'];
  const specSections = new Set(
    plannedTestsFor(exec.testScript).map((test) => String(test.section || '').toLowerCase()).filter(Boolean)
  );
  const enabled = new Set(
    (Array.isArray(enabledSections) ? enabledSections : []).map((section) => String(section).toLowerCase())
  );
  return canonical.filter((name) => enabled.has(name.toLowerCase()) && specSections.has(name.toLowerCase()));
}

function sectionOf(title) {
  const t = String(title || '');
  if (/watch page|comment on the video/i.test(t)) return 'Watch Page';
  if (/contact|inquiry/i.test(t)) return 'Contact Us';
  return 'Application Flow';
}

function buildExecutionModel(exec, diskShots, sessionTimestamp, runOptions = {}) {
  // Prefer the spec's own detected section (Application Flow / Status Check / Contact Us …)
  // so a Status Check block is not relabelled as Application Flow by the title heuristic.
  const plannedSections = new Map(
    plannedTestsFor(exec.testScript).map((p) => [p.title, p.section])
  );
  const blocks = (Array.isArray(exec.testBlocks) ? exec.testBlocks : []).map((b) => ({
    title: b.title || exec.testName || 'test',
    section: plannedSections.get(b.title) || sectionOf(b.title),
    status: b.status || exec.status,
    durationMs: toMs(b.duration),
    error: stripAnsi(b.error || ''),
    failedStep: b.failedStep || '',
    screenshot: b.screenshotPath || '',
    // The block's own images, so each test in the file gets its own flow (the application
    // test never shows the Contact Us confirmation and vice versa).
    screenshots: (Array.isArray(b.screenshots) ? b.screenshots : []).map((p) => path.basename(String(p))),
    // Visual verdicts are evidence only; they never change b.status above.
    visual: b.visual || null,
  }));
  const passCount = num(exec.passCount) || blocks.filter((b) => String(b.status).toUpperCase() === 'PASS').length;
  const failCount = num(exec.failCount) || blocks.filter((b) => String(b.status).toUpperCase() === 'FAIL').length;
  const skipCount = num(exec.skipCount) || blocks.filter((b) => /SKIP/i.test(String(b.status))).length;
  // Visual verdicts live on the block; surface them on the shot the report renders so a
  // mismatch can link to its baseline, the actual image and the diff.
  const labelledShots = addStatusAssertionLabels(exec, collectShots(exec, diskShots));
  const visualByShot = new Map();
  for (const block of blocks) {
    const items = block.visual && Array.isArray(block.visual.items) ? block.visual.items : [];
    for (const item of items) visualByShot.set(String(item.name || ''), item);
  }
  const shots = labelledShots.map((shot) => {
    const visual = visualByShot.get(String(shot.name || ''));
    return visual ? { ...shot, visual } : shot;
  });
  return {
    id: exec.id,
    testScript: exec.testScript,
    testName: exec.testName,
    project: exec.project || '',
    browser: exec.browser || '',
    device: exec.device || '',
    deviceType: exec.deviceType || '',
    viewport: exec.viewport || '',
    status: exec.status,
    retries: num(exec.retries),
    attempts: num(exec.retries) + 1,
    durationMs: toMs(exec.duration),
    startTime: exec.startTime,
    endTime: exec.endTime,
    contactUsEnabled: !!exec.contactUsEnabled,
    contactUsStatus: exec.contactUsStatus || '',
    contactUsReason: stripAnsi(exec.contactUsReason || ''),
    error: stripAnsi(exec.error || ''),
    failedStep: exec.failedStep || '',
    orderId: orderIdFromExec(exec),
    // Page each capture was taken on, and the page each lookup actually landed on.
    captureUrls: captureUrlsFor(sessionTimestamp, String(exec.testScript || '').replace(/\.spec\.ts$/, '')),
    verifications: (Array.isArray(exec.directUrlVerifications) ? exec.directUrlVerifications : []).map((v) => ({
      stage: v.stage || '',
      slug: v.slug || '',
      resolvedUrl: v.resolvedUrl || '',
      screenshot: v.screenshot ? path.basename(String(v.screenshot)) : '',
    })),
    blocks,
    passCount,
    failCount,
    skipCount,
    urls: collectUrls(exec),
    shots,
    planned: plannedTestsFor(exec.testScript),
    // Shared resolver: N/A vs Not run vs PASS/FAIL, never a fake Application Flow pass.
    sectionStatuses: (() => {
      const resolved = sectionStatusResolver.resolveExecutionSections(exec, runOptions);
      return sectionStatusResolver.orderedSections(resolved, { includeNA: true }).map((s) => ({
        section: s.section,
        status: s.status,
        detail: s.detail,
        label: sectionStatusResolver.labelFor(s),
      }));
    })(),
    // Compact summary of which sections this run was configured to execute (user selection
    // intersected with the sections the spec actually declares). Per-section results live in
    // sectionStatuses above; this field is the "intent" view for the report column.
    sectionsRun: sectionsRunFor(
      exec,
      Array.isArray(runOptions.enabledSections) ? runOptions.enabledSections : exec.enabledSections
    ),
  };
}

// A spec that ran 0 tests but was recorded as PASS is a ghost: Playwright passes an empty
// suite when every one of its test() blocks was grepInverted away. Such rows are noise in
// the report (e.g. Albania/Botswana/Philippines under a Contact-Us-only run) and are hidden.
function isGhostExecution(exec) {
  const blocks = Array.isArray(exec.testBlocks) ? exec.testBlocks.length : 0;
  const pass = num(exec.passCount);
  const fail = num(exec.failCount);
  const status = String(exec.status || '').toUpperCase();
  return (status === 'PASS' || status === 'RETRY_PASS') && blocks === 0 && pass === 0 && fail === 0;
}

function buildSessionModel(sessionId) {
  const sessions = store.getAllSessions();
  const session = sessions.find((s) => s.id === sessionId);
  if (!session) return null;
  const ts = session.options && session.options.sessionTimestamp;
  const diskShots = diskShotsCached(ts);
  const enabledSections = (session.options && Array.isArray(session.options.enabledSections)) ? session.options.enabledSections : [];
  const disabledSections = (session.options && Array.isArray(session.options.disabledSections)) ? session.options.disabledSections : [];
  // Hide ghost specs from the recorded run config as well, so a Contact-Us-only session
  // does not advertise Albania/Botswana/Philippines among its selected files.
  let filteredOptions = session.options || {};
  if (Array.isArray(filteredOptions.testFiles)) {
    const specMap = scanAllSectionsCached().specMap || {};
    const enabledLower = enabledSections.map((s) => String(s).toLowerCase());
    const disabledLower = disabledSections.map((s) => String(s).toLowerCase());
    const hasNoRunnableBlock = (file) => {
      const sections = Array.from(new Set((specMap[file] || []).map((b) => b.section).filter(Boolean)));
      if (sections.length === 0) return false;
      return !sections.some((sec) => {
        const lower = String(sec).toLowerCase();
        return enabledLower.length ? enabledLower.includes(lower) : !disabledLower.includes(lower);
      });
    };
    filteredOptions = {
      ...filteredOptions,
      testFiles: filteredOptions.testFiles.filter((f) => !hasNoRunnableBlock(f)),
    };
  }
  const executions = store
    .getExecutionsForSession(sessionId)
    .filter((e) => !isGhostExecution(e))
    .map((e) => buildExecutionModel(e, diskShots, ts, session.options || {}));
  const totals = executions.reduce(
    (acc, e) => {
      acc.executions += 1;
      acc.pass += e.passCount;
      acc.fail += e.failCount;
      acc.skip += e.skipCount;
      acc.screenshots += e.shots.length;
      acc.urls += e.urls.length;
      acc.durationMs += e.durationMs;
      return acc;
    },
    { executions: 0, pass: 0, fail: 0, skip: 0, screenshots: 0, urls: 0, durationMs: 0 }
  );
  const allShots = [];
  const seen = new Set();
  for (const e of executions) {
    for (const s of e.shots) {
      if (seen.has(s.url)) continue;
      seen.add(s.url);
      allShots.push({ ...s, testScript: e.testScript });
    }
  }
  return {
    id: session.id,
    runNumber: session.runNumber,
    status: session.status,
    createdAt: session.createdAt,
    completedAt: session.completedAt,
    options: filteredOptions,
    sessionTimestamp: ts || '',
    executions,
    totals: { ...totals, screenshots: allShots.length },
    screenshots: allShots,
  };
}

/**
 * One execution, in full: the row the dashboard expands. Same shape the HTML page uses,
 * so a row expanded inline and the printable report can never disagree.
 */
function getExecution(sessionId, executionId) {
  const model = buildSessionModel(sessionId);
  if (!model) return null;
  return model.executions.find((e) => e.id === executionId) || null;
}

// ── hub (dashboard tiles) ──────────────────────────────────────────
/** Always re-scan the disk so screenshots created later in the run are not missed. */
function diskShotsCached(ts) {
  if (!ts) return [];
  return diskCaptures(ts);
}

/**
 * The screenshot of the page that actually ran: the payment page for a full application flow,
 * or the Contact Us / Watch Page capture when only that section was executed.
 */
function previewShotFor(exec) {
  const shots = [];
  const push = (shot) => {
    if (!shot || shot === 'N/A') return;
    const value = String(shot);
    if (!shots.includes(value)) shots.push(value);
  };
  if (Array.isArray(exec.screenshots)) exec.screenshots.forEach(push);
  for (const block of (Array.isArray(exec.testBlocks) ? exec.testBlocks : [])) {
    if (Array.isArray(block.screenshots)) block.screenshots.forEach(push);
    push(block.screenshotPath);
  }
  push(exec.contactUsScreenshot);
  push(exec.screenshotPath);

  // A Status Check run is read-only lookups: its captures are report evidence, not a page
  // shot for the table, so the screenshot cell stays empty for these sessions. A status-only
  // run that failed before it could capture anything has no shots to inspect, so the section
  // the run was started for is the signal there.
  const sections = Array.isArray(exec.enabledSections) ? exec.enabledSections.map(String) : [];
  const statusSectionsOnly =
    sections.length > 0 && sections.every((section) => /status/i.test(section));
  const statusOnly =
    statusSectionsOnly ||
    (shots.some((shot) => /status[-_]/i.test(String(shot))) &&
      shots.every((shot) => /status[-_]|final-landing/i.test(String(shot))));
  if (statusOnly) return { path: '', kind: '', statusOnly: true };

  const kinds = [
    ['Payment Page', /payment/i],
    ['Contact Us', /contact/i],
    ['Watch Page', /watch|comment/i],
  ];
  for (const [kind, test] of kinds) {
    const hit = shots.find((shot) => test.test(shot));
    if (hit) return { path: hit, kind };
  }
  return shots.length ? { path: shots[shots.length - 1], kind: 'Screenshot' } : { path: '', kind: '' };
}

function localDateKey(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function getHub(options = {}) {
  const filterDate = String(options.date || '').trim();
  const allSessions = store.getAllSessions();
  const sessions = filterDate
    ? allSessions.filter((s) => localDateKey(s.createdAt || s.completedAt) === filterDate)
    : allSessions;
  let executions = 0;
  let pass = 0;
  let fail = 0;
  let screenshots = 0;
  let urls = 0;
  const recent = [];

  for (const session of sessions) {
    const allExecs = store.getExecutionsForSession(session.id);
    const execs = allExecs.filter((e) => !isGhostExecution(e));
    executions += execs.length;
    const ts = session.options && session.options.sessionTimestamp;
    const diskShots = diskShotsCached(ts).length;
    let sPass = 0;
    let sFail = 0;
    const scripts = [];
    for (const e of execs) {
      sPass += num(e.passCount);
      sFail += num(e.failCount);
      const execUrls = collectUrls(e);
      urls += execUrls.length;
      const portal = String(e.testScript || '').replace(/\.spec\.ts$/, '');
      const shot = previewShotFor(e);
      scripts.push({
        executionId: e.id,
        shot: shot.path,
        shotKind: shot.kind,
        statusOnly: shot.statusOnly === true,
        script: e.testScript,
        title: prettyScript(e.testScript),
        status: e.status,
        attempts: num(e.retries) + 1,
        durationMs: toMs(e.duration),
        urls: execUrls.length,
        screenshots: diskShotsCached(ts).filter((s) => s.portal === portal).length,
        tests: Array.isArray(e.testBlocks) ? e.testBlocks.length : 0,
        pass: num(e.passCount),
        fail: num(e.failCount),
        error: !!e.error,
        paymentUrl: (() => {
          const all = collectUrls(e);
          // Only URLs that really are payment pages: labels can be wrong (a Contact Us page
          // sometimes carries a "Payment page" label), so trust the path, not the label.
          const pay = all.filter((u) => /payment/i.test(u.url));
          const best = pay.find((u) => /visa-payment|payment-page/i.test(u.url)) || pay[0];
          return best ? best.url.replace(/&amp;/g, '&') : '';
        })(),
        contactUs: e.contactUsEnabled || e.contactUsStatus || '',
        browser: e.browser || '',
        device: e.device || e.deviceType || '',
        project: e.project || '',
        startTime: e.startTime || '',
        endTime: e.endTime || '',
        testName: e.testName || '',
        sectionsRun: sectionsRunFor(
          e,
          Array.isArray(e.enabledSections) ? e.enabledSections : session.options && session.options.enabledSections
        ),
      });
    }
    pass += sPass;
    fail += sFail;
    screenshots += diskShots;
    recent.push({
      id: session.id,
      runNumber: session.runNumber,
      status: session.status,
      createdAt: session.createdAt,
      completedAt: session.completedAt,
      tests: execs.length,
      pass: sPass,
      fail: sFail,
      screenshots: diskShots,
      scripts,
    });
  }

  recent.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  const reportPath = path.join(process.cwd(), 'reports', 'execution-report.html');
  const excelPath = path.join(process.cwd(), 'reports', 'test-reports.xlsx');

  return {
    totals: {
      sessions: sessions.length,
      executions,
      pass,
      fail,
      screenshots,
      urls,
      latestSessionId: recent[0] ? recent[0].id : null,
    },
    recent: recent.slice(0, 12),
    filterDate: filterDate || null,
    availableDates: [...new Set(allSessions.map((s) => localDateKey(s.createdAt)).filter(Boolean))].sort().reverse(),
    reportExists: fs.existsSync(reportPath),
    excelExists: fs.existsSync(excelPath),
    reportUpdatedAt: fs.existsSync(reportPath) ? fs.statSync(reportPath).mtime.toISOString() : null,
  };
}

// ── HTML ───────────────────────────────────────────────────────────
const CSS = `
:root{
  --bg:#f5f7fb; --panel:#ffffff; --ink:#0f172a; --muted:#64748b; --line:#e2e8f0;
  --brand:#2563eb; --brand-2:#1d4ed8; --ok:#059669; --ok-bg:#ecfdf5;
  --bad:#dc2626; --bad-bg:#fef2f2; --warn:#b45309; --warn-bg:#fffbeb; --muted-bg:#f1f5f9;
  --shadow:0 1px 2px rgba(15,23,42,.06),0 8px 24px -12px rgba(15,23,42,.18);
  --radius:14px;
}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);
  font:15px/1.55 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Inter,Arial,sans-serif}
a{color:var(--brand);text-decoration:none}
a:hover{text-decoration:underline}
.wrap{max-width:1180px;margin:0 auto;padding:26px 20px 70px}
.top{display:flex;flex-wrap:wrap;gap:14px;align-items:center;justify-content:space-between;margin-bottom:22px}
.title{display:flex;gap:12px;align-items:center;font-size:23px;font-weight:800;letter-spacing:-.02em}
.title .dot{width:12px;height:12px;border-radius:50%;background:var(--brand);box-shadow:0 0 0 5px rgba(37,99,235,.14)}
.sub{color:var(--muted);font-size:13px;margin-top:2px}
.btn{display:inline-flex;gap:8px;align-items:center;border:1px solid var(--line);background:#fff;
  color:var(--ink);padding:9px 14px;border-radius:10px;font-weight:600;font-size:13.5px;cursor:pointer}
.btn:hover{border-color:#cbd5e1;background:#f8fafc;text-decoration:none}
.btn.primary{background:var(--brand);border-color:var(--brand);color:#fff}
.btn.primary:hover{background:var(--brand-2)}
.grid{display:grid;gap:14px}
.tiles{grid-template-columns:repeat(auto-fit,minmax(160px,1fr));margin-bottom:20px}
.tile{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);padding:15px 16px;box-shadow:var(--shadow)}
.tile .k{font-size:11.5px;letter-spacing:.07em;text-transform:uppercase;color:var(--muted);font-weight:700}
.tile .v{font-size:27px;font-weight:800;margin-top:5px;letter-spacing:-.02em}
.tile .n{font-size:12px;color:var(--muted);margin-top:2px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow);
  margin-bottom:18px;overflow:hidden}
.card>.hd{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;
  padding:14px 18px;border-bottom:1px solid var(--line);background:linear-gradient(180deg,#fbfdff,#f8fafc)}
.card>.hd h2{margin:0;font-size:15.5px;font-weight:800;letter-spacing:-.01em}
.card>.hd .where{color:var(--muted);font-size:12.5px}
.card>.bd{padding:16px 18px}
.card.exec>summary{list-style:none;cursor:pointer}
.card.exec>summary::-webkit-details-marker{display:none}
.card.exec>summary::after{content:"▾";display:inline-block;margin-left:4px;color:#94a3b8;font-size:15px;
  line-height:1;transition:transform .15s}
.card.exec[open]>summary::after{transform:rotate(180deg)}
.card.exec>.bd{padding:16px 18px}
.pill{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:700;padding:4px 10px;border-radius:999px;border:1px solid transparent}
.pill.ok{background:var(--ok-bg);color:var(--ok);border-color:#a7f3d0}
.pill.bad{background:var(--bad-bg);color:var(--bad);border-color:#fecaca}
.pill.warn{background:var(--warn-bg);color:var(--warn);border-color:#fde68a}
.pill.muted{background:var(--muted-bg);color:#475569;border-color:#e2e8f0}
.kv{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px 18px}
.kv .row{min-width:0}
.kv .k{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);font-weight:700}
.kv .v{font-size:13.5px;font-weight:600;overflow-wrap:anywhere}
table{width:100%;border-collapse:collapse;font-size:13.5px}
th{ text-align:left;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);
  padding:9px 12px;border-bottom:1px solid var(--line);background:#f8fafc;white-space:nowrap}
td{padding:10px 12px;border-bottom:1px solid #eef2f7;vertical-align:top}
tr:last-child td{border-bottom:0}
details.err{margin-top:10px;border:1px solid #fecaca;background:var(--bad-bg);border-radius:10px;padding:10px 12px}
details.err summary{cursor:pointer;font-weight:700;color:#991b1b;font-size:13px}
details.err pre{margin:10px 0 0;white-space:pre-wrap;overflow-wrap:anywhere;font:12.5px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;color:#7f1d1d}
.nav{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px}
.nav a{background:#fff;border:1px solid var(--line);border-radius:999px;padding:6px 12px;font-size:12.5px;font-weight:600}
.muted{color:var(--muted)}
.empty{padding:26px;text-align:center;color:var(--muted);font-size:13.5px}
.foot{color:var(--muted);font-size:12px;text-align:center;margin-top:26px}
.summary .bd{padding:12px 18px}
.statline{display:flex;flex-wrap:wrap;gap:14px;align-items:center;font-size:13.5px;color:#334155}
.statline b{font-weight:800;color:var(--ink)}
.dotsep{width:4px;height:4px;border-radius:50%;background:#cbd5e1}
.cfg{color:var(--muted);font-size:12.5px;margin-top:6px}
.kv.compact{grid-template-columns:repeat(auto-fit,minmax(170px,1fr));margin-bottom:4px}
h3.sec{font-size:12px;text-transform:uppercase;letter-spacing:.07em;color:#64748b;margin:20px 0 10px}
.step{border:1px solid var(--line);border-radius:12px;margin-bottom:10px;overflow:hidden}
.step-head{display:flex;align-items:center;gap:9px;padding:9px 12px;background:#f8fafc;border-bottom:1px solid #eef2f7;flex-wrap:wrap}
.step-num{width:20px;height:20px;border-radius:50%;background:var(--brand);color:#fff;font-size:11px;font-weight:800;
  display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto}
.step-name{font-weight:700;font-size:13.5px;color:#0f172a}
.step-body{padding:12px;display:flex;gap:14px;align-items:flex-start}
.step-body .thumb{display:block;flex:0 0 300px;max-width:44%;border:1px solid var(--line);
  border-radius:10px;overflow:hidden;background:#f1f5f9}
.step-body .thumb img{width:100%;display:block}
.step-meta{display:flex;flex-direction:column;gap:4px;min-width:0;font-size:12.5px}
.step-meta .name{font-weight:700;overflow-wrap:anywhere}
.step-meta .file{color:var(--muted);overflow-wrap:anywhere}
.order-id{display:inline-block;margin-left:10px;font-size:12px;font-weight:700;color:#1d4ed8;
  background:#eff6ff;border:1px solid #c7d7fe;border-radius:999px;padding:2px 9px;vertical-align:middle}
.status-assertion{display:inline-block;margin-left:6px;font-size:12px;font-weight:700;color:#047857;
  background:#ecfdf5;border:1px solid #a7f3d0;border-radius:999px;padding:2px 9px;vertical-align:middle}
.visual-diff{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:2px;font-size:12px;
  font-weight:700;color:#b45309;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;
  padding:4px 9px}
.visual-diff a{color:#b45309;text-decoration:underline}
.visual-warn{margin-top:2px;font-size:12px;font-weight:600;color:#64748b;background:#f1f5f9;
  border:1px solid #e2e8f0;border-radius:8px;padding:3px 9px}
.step-urls{display:flex;flex-wrap:wrap;gap:6px;font-size:11.5px}
.step-urls a{max-width:100%;overflow-wrap:anywhere;background:#f8fafc;border:1px solid var(--line);
  border-radius:7px;padding:2px 7px;color:#334155}
.block-title{font-size:13px;font-weight:800;color:#0f172a;margin:16px 0 8px}
.block-title:first-of-type{margin-top:4px}
.step-note{font-size:12px;color:#94a3b8;font-weight:500}

@media print{body{background:#fff}.btn,.nav{display:none}.card{break-inside:avoid;box-shadow:none}.step{break-inside:avoid}}
`;

function statusPill(status) {
  return `<span class="pill ${tone(status)}">${esc(status || 'UNKNOWN')}</span>`;
}

// ── Capture flow (guide §3.5) ──────────────────────────────────────
// The report shows screenshots in the order the run takes them: one numbered point per shot.
// Nothing else is listed — no arrival shots, no lookup forms, no failure duplicates, no
// "other evidence" bucket — so a gap in the numbering is the only thing that needs reading.
const CAPTURE_POINTS = [
  // Legacy capture names (older specs wrote 'registration-page', 'applicant-detail',
  // 'doc-page', ...) are accepted alongside the numbered standard so a historical run's
  // evidence still lands on the right step.
  { n: 1, title: 'Application form', note: 'filled, before Register', names: [/^01[-_]?registration[-_]filled$/, /^registration[-_]?page$/, /^registration$/] },
  { n: 2, title: 'Application details', note: 'filled, before Submit & Preview', names: [/^02[-_]?application[-_]detail[-_]filled$/, /^applicant[-_]details?$/] },
  { n: 3, title: 'Preview page', note: 'the Order ID', names: [/^03[-_]?preview[-_]page$/, /^preview$/] },
  { n: 4, title: 'Application Status', note: 'landed page after the preview lookups', names: [/^preview[-_].*(status|track)/i] },
  { n: 5, title: 'Complete partially', note: 'landed page after the preview lookups', names: [/^preview[-_].*(complete|partial)/i] },
  { n: 6, title: 'Main application', note: 'filled, before Document Upload', names: [/^(0?[45])[-_]main[-_]application([-_]filled)?$/, /^main[-_]application$/] },
  { n: 7, title: 'Document upload', note: 'every document uploaded', names: [/^0?[67][-_]document[-_]upload(ed)?$/, /^documents?$/, /^doc[-_]page$/, /^document[-_]page$/] },
  { n: 8, title: 'Application Status', note: 'landed page after the uploads', names: [/^document[-_]upload[-_].*(status|track)/i] },
  { n: 9, title: 'Complete partially', note: 'landed page after the uploads', names: [/^document[-_]upload[-_].*(complete|partial)/i] },
  { n: 10, title: 'Payment page', note: 'after it finished loading', names: [/^0?[19][-_]payment[-_]page$/, /^payment[-_]?page$/] },
  { n: 11, title: 'Application Status', note: 'landed page after the payment step', names: [/^payment[-_].*(status|track)/i] },
  { n: 12, title: 'Complete partially', note: 'landed page after the payment step', names: [/^payment[-_]*(complete|partial)/i] },
  { n: 13, title: 'Contact Us', note: 'the confirmation the page showed', names: [/^contact[-_]us/] },
  // Read-only status verification captures: one shot per order id / passport lookup,
  // so this point accepts more than one image.
  { n: 14, title: 'Status verification', note: 'lookup result', names: [/^status[-_]/], multiple: true },
];

/** The shots that belong to the flow, deduplicated and in capture order. */
function captureFlow(exec) {
  const byPoint = new Map();
  const repeated = [];
  // Older runs captured both the lookup form and the page it landed on. The report step is
  // the landed page, so a "-result" shot always wins over the same point's "-form" shot.
  const isResultShot = (name) => /(^|[-_])result([-_]|$)/i.test(String(name));
  for (const shot of exec.shots || []) {
    const base = String(shot.name || '')
      .replace(/\.(png|jpe?g|webp)$/i, '')
      .toLowerCase();
    const point = CAPTURE_POINTS.find((p) => p.names.some((re) => re.test(base)));
    if (!point) continue;
    if (point.multiple) {
      repeated.push({ ...point, shot });
      continue;
    }
    const existing = byPoint.get(point.n);
    if (!existing) {
      byPoint.set(point.n, { ...point, shot });
      continue;
    }
    if (isResultShot(shot.name) && !isResultShot(existing.shot.name)) {
      byPoint.set(point.n, { ...point, shot });
    }
  }
  const steps = [...byPoint.values(), ...repeated].sort((a, b) => a.n - b.n);
  // The Contact Us confirmation belongs to its own test card; an application card that
  // already has flow screenshots does not repeat it. Status verification (n:14) is kept.
  return steps.some((s) => s.n <= 12) ? steps.filter((s) => s.n !== 13) : steps;
}

/** The portal's order ID, read back from a stage URL (`?a=edit&o=…` or `/document-upload/<b64>/`). */
function orderIdFromExec(exec) {
  const candidates = [];
  const push = (v) => {
    if (typeof v === 'string' && /^https?:\/\//i.test(v)) candidates.push(v);
  };
  push(exec.failureUrl);
  push(exec.paymentUrl);
  (Array.isArray(exec.capturedUrls) ? exec.capturedUrls : []).forEach((u) =>
    push(typeof u === 'string' ? u : u && u.url)
  );
  (Array.isArray(exec.urlHistory) ? exec.urlHistory : []).forEach((h) => push(h && h.url));
  (Array.isArray(exec.directUrlVerifications) ? exec.directUrlVerifications : []).forEach((v) =>
    push(v && v.resolvedUrl)
  );
  for (const url of candidates) {
    const m = String(url).match(
      /[?&]o=([A-Za-z0-9+/=_-]{6,})|(?:document-upload2?|visa-payment|payment)\/([A-Za-z0-9+/=_-]{6,})\//i
    );
    const token = m && (m[1] || m[2]);
    if (!token) continue;
    try {
      const plain = Buffer.from(token.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
      if (/^[A-Za-z0-9-]{6,40}$/.test(plain)) return plain;
    } catch {
      /* not base64 — fall through */
    }
    if (/^[A-Za-z0-9]{6,40}$/.test(token)) return token;
  }
  return '';
}

/**
 * Which capture point a recorded URL belongs to. A lookup URL is used at every stage it was
 * checked at, so it can belong to more than one point (that is what its labels say).
 */
function urlPointsFor(u) {
  const url = String(u.url || '').toLowerCase();
  const labels = String((u.labels || []).join(' ') || '').toLowerCase();
  if (/contact/.test(url)) return [13];
  if (/application-status|visa-status|track-application/.test(url)) {
    const out = [4];
    if (/document/.test(labels)) out.push(8);
    if (/payment/.test(labels)) out.push(11);
    return out;
  }
  if (/complete-application|complete-ongoing|complete-partially/.test(url)) {
    const out = [5];
    if (/document/.test(labels)) out.push(9);
    if (/payment/.test(labels)) out.push(12);
    return out;
  }
  if (/visa-payment|payment/.test(url)) return [10];
  if (/document-upload/.test(url)) return [7];
  if (/\?a=edit|preview|verify-details/.test(url)) return [3];
  if (/\/application\/|\/apply/.test(url)) return [1];
  return [];
}

/** point number -> the URLs captured for it, limited to the points this flow actually shows. */
function urlsByPoint(exec, points) {
  const map = new Map();
  for (const u of exec.urls || []) {
    for (const n of urlPointsFor(u)) {
      if (!points.has(n)) continue;
      if (!map.has(n)) map.set(n, []);
      if (!map.get(n).some((x) => x.url === u.url)) map.get(n).push(u);
    }
  }
  return map;
}

/** One flow per test block in the spec, in capture order. */
function flowSections(exec) {
  const byName = new Map((exec.shots || []).map((s) => [s.name, s]));
  const used = new Set();
  const sections = [];
  for (const block of exec.blocks || []) {
    const names = block.screenshots && block.screenshots.length
      ? block.screenshots
      : [block.screenshot].filter(Boolean).map((p) => path.basename(String(p)));
    const shots = names.map((n) => byName.get(n)).filter(Boolean);
    const steps = shots.length ? captureFlow({ shots }) : [];
    if (!steps.length) continue;
    steps.forEach((s) => used.add(s.shot.name));
    sections.push({ title: block.title, steps: withUrls(exec, steps) });
  }
  // Captures no block claimed (older records) still get listed once, under the script name.
  const rest = (exec.shots || []).filter((s) => !used.has(s.name));
  const restSteps = rest.length ? captureFlow({ shots: rest }) : [];
  if (restSteps.length) sections.push({ title: '', steps: withUrls(exec, restSteps) });
  return sections;
}

function withUrls(exec, steps) {
  const journey = urlsByPoint(exec, new Set(steps.map((s) => s.n)));
  const captured = exec.captureUrls instanceof Map ? exec.captureUrls : new Map();
  const landedByShot = new Map(
    (exec.verifications || [])
      .filter((v) => v.screenshot && v.resolvedUrl)
      .map((v) => [v.screenshot, v.resolvedUrl])
  );
  return steps.map((s) => {
    const name = String(s.shot.name || '');
    // The URL of the capture itself is the honest one: it is the page the image shows.
    const exact = captured.get(name);
    if (exact) return { ...s, urls: [{ url: exact }] };
    if (/-result\.png$/i.test(name)) {
      // A lookup's evidence is the page it landed on, never the lookup form it was typed into.
      const landed = landedByShot.get(name);
      return { ...s, urls: landed ? [{ url: landed }] : [] };
    }
    return { ...s, urls: journey.get(s.n) || [] };
  });
}

/** Amber detail, rendered only when a reviewed baseline says the page changed. */
function visualDiffHtml(visual) {
  // A comparison problem is its own state: visible, but never dressed up as a difference.
  if (visual && visual.status === 'COMPARE_ERROR') {
    const reason = visual.reason || (Array.isArray(visual.items) && visual.items.find((i) => i.reason) || {}).reason || '';
    return `<div class="visual-warn">Visual comparison unavailable${reason ? ` — ${esc(reason)}` : ''}</div>`;
  }
  if (!visual || visual.status !== 'MISMATCH') return '';
  const pct = ((Number(visual.ratio) || 0) * 100).toFixed(2);
  const px = Number(visual.changedPixels || 0).toLocaleString('en-US');
  const links = [
    visual.baselineUrl ? `<a href="${esc(visual.baselineUrl)}" target="_blank" rel="noopener">baseline</a>` : '',
    visual.actualUrl ? `<a href="${esc(visual.actualUrl)}" target="_blank" rel="noopener">actual</a>` : '',
    visual.diffUrl ? `<a href="${esc(visual.diffUrl)}" target="_blank" rel="noopener">diff</a>` : '',
  ].filter(Boolean).join(' · ');
  return `<div class="visual-diff"><span>Visual difference — ${esc(px)} px (${esc(pct)}%)${
    visual.reason ? ` · ${esc(visual.reason)}` : ''
  }</span>${links ? `<span>${links}</span>` : ''}</div>`;
}

function flowStepHtml(step) {
  const shot = step.shot;
  const shotName = String(shot.name || '');
  const nameParts = shotName.split(/[-_]/);
  const orderId = /^status[-_]/i.test(shotName) && nameParts.length > 1 ? nameParts[1] : '';
  return `<div class="step">
    <div class="step-head">
      <span class="step-num">${step.n}</span>
      <span class="step-name">${esc(step.title)}</span>
      <span class="step-note">${esc(step.note)}</span>
    </div>
    <div class="step-body">
      <a class="thumb" href="${esc(shot.url)}" target="_blank" rel="noopener" title="Open the full image in a new tab">
        <img src="${esc(shot.url)}" alt="${esc(step.title)} — ${esc(step.note)}" loading="lazy" />
      </a>
      <div class="step-meta">
        <div class="name">${esc(shot.name)}${orderId ? ` <span class="order-id">${esc(orderId)}</span>` : ''}${shot.statusAssertion ? ` <span class="status-assertion">Asserted: ${esc(shot.statusAssertion)}</span>` : ''}</div>
        ${visualDiffHtml(shot.visual)}
        <div class="file">${esc(shot.portal || '')}${shot.sizeLabel ? ' · ' + esc(shot.sizeLabel) : ''}</div>
        <div><a href="${esc(shot.url)}" target="_blank" rel="noopener">Open image ↗</a></div>
        ${
          step.urls && step.urls.length
            ? `<div class="step-urls">${step.urls
                .map((u) => {
                  const short = String(u.url).replace(/^https?:\/\//, '').replace(/\/$/, '');
                  return `<a href="${esc(u.url)}" target="_blank" rel="noopener" title="${esc(u.url)}">${esc(short)}</a>`;
                })
                .join('')}</div>`
            : ''
        }
      </div>
    </div>
  </div>`;
}

/** One merged test table: what ran, then anything declared but never reached. */
function testRows(exec) {
  const ran = exec.blocks.map(
    (b) => `<tr>
      <td><strong>${esc(b.title)}</strong></td>
      <td>${esc(b.section)}</td>
      <td>${statusPill(b.status)}${
        b.visual && b.visual.status === 'MISMATCH'
          ? ' <span class="pill warn" title="Visual difference — the functional result is unchanged">visual diff</span>'
          : b.visual && b.visual.status === 'COMPARE_ERROR'
            ? ' <span class="pill muted" title="Visual comparison could not run — this is not a match">visual n/a</span>'
            : ''
      }</td>
      <td>${b.durationMs ? fmtDuration(b.durationMs) : '—'}</td>
      <td>${esc(b.failedStep || '—')}</td>
    </tr>`
  );
  const notRun = (exec.planned || [])
    .filter((p) => !exec.blocks.some((b) => b.title === p.title))
    .map(
      (p) => `<tr>
      <td><strong>${esc(p.title)}</strong></td>
      <td>${esc(p.section)}</td>
      <td><span class="pill muted">not run</span></td>
      <td>—</td>
      <td>—</td>
    </tr>`
    );
  const rows = [...ran, ...notRun].join('');
  return `<table>
    <thead><tr><th>Test</th><th>Section</th><th>Status</th><th>Duration</th><th>Failed step</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="5" class="muted">No test blocks recorded.</td></tr>'}</tbody>
  </table>`;
}

function executionCard(exec, index) {
  const sections = flowSections(exec);
  return `<details class="card exec" id="exec-${esc(exec.id)}">
    <summary class="hd">
      <div>
        <h2>${index + 1}. ${esc(exec.testScript)}${
          exec.orderId ? `<span class="order-id">Order ID ${esc(exec.orderId)}</span>` : ''
        }</h2>
        <div class="where">${esc(exec.testName || 'test')} · ${
          exec.durationMs ? fmtDuration(exec.durationMs) : '—'
        } · attempt ${exec.attempts}</div>
      </div>
      <div style="display:flex;gap:8px;align-items:center">
        <span class="pill ok">${exec.passCount} pass</span>
        ${exec.failCount ? `<span class="pill bad">${exec.failCount} fail</span>` : ''}
        ${exec.skipCount ? `<span class="pill muted">${exec.skipCount} skip</span>` : ''}
      </div>
    </summary>
    <div class="bd">
      <div class="kv compact">
        <div class="row"><div class="k">Started</div><div class="v">${esc(fmtDate(exec.startTime))}</div></div>
        <div class="row"><div class="k">Finished</div><div class="v">${esc(fmtDate(exec.endTime))}</div></div>
        <div class="row"><div class="k">Browser / device</div><div class="v">${esc(exec.browser || '—')} / ${esc(exec.device || '—')}${
          exec.viewport && exec.viewport !== 'N/A' ? ' · ' + esc(exec.viewport) : ''
        }</div></div>
        <div class="row"><div class="k">Sections run</div><div class="v">${esc((Array.isArray(exec.sectionsRun) && exec.sectionsRun.length ? exec.sectionsRun.join(', ') : '—'))}</div></div>
      </div>

      ${exec.error ? `<details class="err" open><summary>Failure — ${esc(exec.failedStep || 'error')}</summary><pre>${esc(exec.error)}</pre></details>` : ''}

      ${
        Array.isArray(exec.sectionStatuses) && exec.sectionStatuses.length
          ? `<h3 class="sec">Section status</h3>
             <div style="display:flex;gap:6px;flex-wrap:wrap;margin:6px 0 12px">${exec.sectionStatuses
               .map((s) => `<span class="pill ${tone(s.status)}" title="${esc(s.detail)}">${esc(s.section)}: ${esc(s.label)}</span>`)
               .join('')}</div>`
          : ''
      }

      <h3 class="sec">Screenshots — in the order they were taken</h3>
      ${
        sections.length
          ? sections
              .map(
                (sec) =>
                  (sec.title ? `<div class="block-title">${esc(sec.title)}</div>` : '') +
                  sec.steps.map(flowStepHtml).join('')
              )
              .join('')
          : '<div class="empty">No screenshots were captured for this execution.</div>'
      }

      <h3 class="sec">Tests in this script (${exec.planned.length || exec.blocks.length})</h3>
      ${testRows(exec)}
    </div>
  </details>`;
}

function renderSessionHtml(sessionId) {
  const model = buildSessionModel(sessionId);
  if (!model) return null;

  const opts = model.options || {};
  const testFiles = Array.isArray(opts.testFiles) ? opts.testFiles : [];

  // Count only the screenshots the report actually shows, so the total matches the flows below.
  const flowShots = (() => {
    const seen = new Set();
    for (const e of model.executions || []) {
      for (const sec of flowSections(e)) for (const st of sec.steps) seen.add(st.shot.url);
    }
    return seen.size;
  })();

  const configLine = [
    testFiles.length ? testFiles.join(', ') : '',
    `${opts.retries != null ? opts.retries : '—'} retr${Number(opts.retries) === 1 ? 'y' : 'ies'}`,
    `${opts.batchSize != null ? opts.batchSize : '—'} at a time`,
    opts.headless ? 'headless' : 'headed',
    opts.enableScreenshotCapture ? 'screenshots on' : 'screenshots off',
  ]
    .filter(Boolean)
    .join(' · ');

  const body = `
  <div class="wrap">
    <div class="top">
      <div>
        <div class="title"><span class="dot"></span> Execution session #${esc(model.runNumber != null ? model.runNumber : '—')}</div>
        <div class="sub">${esc(model.id)} · ${esc(fmtDate(model.createdAt))}${
          model.completedAt ? ' → ' + esc(fmtDate(model.completedAt)) : ''
        }</div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${statusPill(model.status)}
        <a class="btn" href="/">Back to dashboard</a>
        <button class="btn primary" onclick="window.print()">Print / Save PDF</button>
      </div>
    </div>

    <div class="card summary">
      <div class="bd">
        <div class="statline">
          <span><b>${model.totals.executions}</b> execution${model.totals.executions === 1 ? '' : 's'}</span>
          <span class="dotsep"></span>
          <span style="color:var(--ok)"><b>${model.totals.pass}</b> passed</span>
          <span style="color:var(--bad)"><b>${model.totals.fail}</b> failed</span>
          <span class="dotsep"></span>
          <span><b>${flowShots}</b> screenshots</span>
          <span class="dotsep"></span>
          <span><b>${model.totals.durationMs ? fmtDuration(model.totals.durationMs) : '—'}</b> run time</span>
        </div>
        <div class="cfg">${esc(configLine || 'no run options were recorded')}${
          model.sessionTimestamp ? ` · screenshots/${esc(model.sessionTimestamp)}` : ''
        }</div>
      </div>
    </div>

    ${model.executions.length ? model.executions.map(executionCard).join('') : '<div class="card"><div class="empty">This session has no executions.</div></div>'}

    <div class="foot">Generated from the session store and the screenshots folder · Freebuff Visa Automation</div>
  </div>`;

  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Session #${esc(model.runNumber != null ? model.runNumber : model.id)} — test report</title>
<style>${CSS}</style>
</head><body>${body}
<script>
  (function () {
    const execCards = () => Array.from(document.querySelectorAll('details.exec'));
    // Cards are independent: opening one must not collapse the others. The old accordion
    // removed the height of every section above the clicked card, which made the page look
    // like it had scrolled to the top.
    // Deep link: /reports/session/<id>#exec-<executionId> opens that card and brings it into
    // view, leaving any cards the reader already opened untouched.
    function openFromHash() {
      const id = (location.hash || '').replace(/^#/, '');
      if (!id) return;
      const target = document.getElementById(id);
      if (!target || !target.classList.contains('exec')) return;
      target.open = true;
      requestAnimationFrame(() => target.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
    addEventListener('hashchange', openFromHash);
    if (location.hash) openFromHash();
    // Printing is a full report: open every collapsed spec card first.
    addEventListener('beforeprint', () => execCards().forEach((d) => { d.open = true; }));
  })();
</script>
</body></html>`;
}

module.exports = {
  getHub,
  getExecution,
  prettyScript,
  buildSessionModel,
  renderSessionHtml,
  stageLabel,
  buildExecutionModel,
  diskCaptures,
};
