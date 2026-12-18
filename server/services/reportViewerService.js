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

let _scanCache = null;
let _scanSignature = '';
function currentSpecsSignature() {
  try {
    const testDir = path.resolve(process.cwd(), process.env.TEST_DIR || './tests/spec');
    if (!fs.existsSync(testDir)) return 'missing';
    const files = fs.readdirSync(testDir)
      .filter((f) => f.endsWith('.spec.ts') || f.endsWith('.spec.js'))
      .sort();
    return files.map((f) => {
      try {
        return `${f}:${Math.trunc(fs.statSync(path.join(testDir, f)).mtimeMs)}`;
      } catch {
        return `${f}:0`;
      }
    }).join('|');
  } catch {
    return '';
  }
}
function invalidateScanCache() {
  _scanCache = null;
  _scanSignature = '';
}
function scanAllSectionsCached() {
  const sig = currentSpecsSignature();
  if (!_scanCache || sig !== _scanSignature) {
    try {
      _scanCache = sectionDetector.scanAllSections();
      _scanSignature = sig;
    } catch (e) {
      _scanCache = { specMap: {} };
    }
  }
  return _scanCache;
}
const sectionStatusResolver = require('./sectionStatusResolver');
const { BASELINE_ROOT, baselineIdentity } = require('./visualBaselineService');

const SHOTS_ROOT = path.join(process.cwd(), 'screenshots');

function baselineSlug(value, max = 60) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, max);
}

function encodeRelUrl(prefix, rel) {
  return prefix + '/' + String(rel).split('/').map((seg) => encodeURIComponent(seg)).join('/');
}

function safeBaselineFileInfo(rel) {
  const clean = String(rel || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean || clean.includes('\0') || clean.includes('..') || !/\.png$/i.test(clean)) return null;
  if (clean.split('/').some((seg) => seg === '' || seg === '.' || seg === '..')) return null;
  const rootResolved = path.resolve(BASELINE_ROOT);
  if (!fs.existsSync(rootResolved)) return null;
  const candidate = path.resolve(rootResolved, clean);
  if (!candidate.startsWith(rootResolved + path.sep) || !fs.existsSync(candidate)) return null;
  try {
    const stat = fs.lstatSync(candidate);
    if (stat.isSymbolicLink() || !stat.isFile()) return null;
    const rootReal = fs.realpathSync(rootResolved);
    const fileReal = fs.realpathSync(candidate);
    if (!fileReal.startsWith(rootReal + path.sep)) return null;
    const parts = clean.split('/');
    return {
      rel: clean,
      url: encodeRelUrl('/visual-baselines', clean),
      platform: parts[0] || '',
      project: parts[1] || '',
      viewport: parts[2] || '',
    };
  } catch {
    return null;
  }
}

function baselinePlatformDirs() {
  try {
    if (!fs.existsSync(BASELINE_ROOT)) return [process.platform];
    const dirs = fs.readdirSync(BASELINE_ROOT, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.') && !d.name.startsWith('_'))
      .map((d) => d.name);
    return [...new Set([process.platform, ...dirs])];
  } catch {
    return [process.platform];
  }
}

function resolveBaselinePreview(shot, visual, exec, blocks) {
  // 1. Prefer the exact baseline recorded on the visual verdict if the PNG exists on disk.
  if (visual) {
    if (visual.baselineRel) {
      const hit = safeBaselineFileInfo(visual.baselineRel);
      if (hit) return { ...hit, exact: true };
    }
    const rawUrl = String(visual.baselineUrl || '').replace(/\\/g, '/').trim();
    if (rawUrl.startsWith('/visual-baselines/')) {
      const decoded = rawUrl.slice('/visual-baselines/'.length)
        .split('/')
        .map((s) => { try { return decodeURIComponent(s); } catch { return s; } })
        .join('/');
      const hit = safeBaselineFileInfo(decoded);
      if (hit) return { ...hit, exact: true };
    }
  }

  // 2. Fall back to matching a saved reference PNG in visual-baselines/ for this script & capture slot.
  const shotName = String((shot && shot.name) || '').trim();
  if (!shotName || !/\.png$/i.test(shotName)) return null;
  const baseSpecKey = baselineSlug(path.basename(String((exec && exec.testScript) || '')).replace(/\.spec\.ts$/i, '')) || '';
  if (!baseSpecKey) return null;
  const specKey = exec && exec.testOnLogin ? `${baseSpecKey}--logged-in` : baseSpecKey;

  const deviceBrowser = exec && (exec.device || exec.deviceType) && exec.browser
    ? `${exec.device || exec.deviceType}-${exec.browser}`
    : '';
  const projects = [...new Set([
    String((exec && exec.project) || '').trim(),
    deviceBrowser.trim(),
    'Desktop-Chromium',
  ].filter(Boolean))];

  const rawVp = String((exec && exec.viewport) || '').trim();
  const viewports = [...new Set([
    /^\d+x\d+$/i.test(rawVp) ? rawVp.toLowerCase() : '',
    'default',
  ].filter(Boolean))];

  const blockSlugs = [...new Set(
    (Array.isArray(blocks) ? blocks : [])
      .map((b) => (b && b.visual && b.visual.blockSlug) || baselineSlug(b && b.title))
      .filter(Boolean)
  )];
  if (!blockSlugs.length) blockSlugs.push('block');

  const platforms = baselinePlatformDirs();
  for (const platform of platforms) {
    for (const project of projects) {
      for (const viewport of viewports) {
        for (const blockSlug of blockSlugs) {
          const id = baselineIdentity({ name: shotName, specKey, blockSlug, project, platform, viewport });
          const hit = safeBaselineFileInfo(id.rel);
          if (hit) {
            return {
              ...hit,
              exact: platform === process.platform && !!(visual && (visual.status === 'MATCH' || visual.status === 'MISMATCH')),
            };
          }
        }
      }
    }
  }
  return null;
}

function safeShotFileExists(shotUrl, src) {
  const raw = String(shotUrl || '').replace(/\\/g, '/').trim();
  if (!raw || raw.includes('\0') || raw.includes('..')) return false;
  const prefix = (src && src.shotsUrlPrefix ? src.shotsUrlPrefix : '/screenshots').replace(/\/+$/, '') + '/';
  let rel = '';
  if (raw.startsWith(prefix)) rel = raw.slice(prefix.length);
  else if (raw.startsWith('/screenshots/')) rel = raw.slice('/screenshots/'.length);
  else return false;

  const decoded = rel.split('/').map((seg) => {
    try { return decodeURIComponent(seg); } catch { return seg; }
  }).join('/');
  if (!decoded || decoded.includes('\0') || decoded.includes('..')) return false;
  if (decoded.split('/').some((seg) => seg === '' || seg === '.' || seg === '..')) return false;

  const rootResolved = path.resolve((src && src.shotsRoot) || SHOTS_ROOT);
  if (!fs.existsSync(rootResolved)) return false;
  const candidate = path.resolve(rootResolved, decoded);
  if (!candidate.startsWith(rootResolved + path.sep) || !fs.existsSync(candidate)) return false;
  try {
    const stat = fs.lstatSync(candidate);
    if (stat.isSymbolicLink() || !stat.isFile()) return false;
    const rootReal = fs.realpathSync(rootResolved);
    const fileReal = fs.realpathSync(candidate);
    return fileReal.startsWith(rootReal + path.sep);
  } catch {
    return false;
  }
}

function createStoreAdapter(data) {
  const sessions = Array.isArray(data && data.sessions) ? data.sessions : [];
  const executionsById = (data && data.executionsById && typeof data.executionsById === 'object') ? data.executionsById : {};
  return {
    getAllSessions: () => sessions,
    getExecution: (executionId) => (
      typeof executionId === 'string' && Object.prototype.hasOwnProperty.call(executionsById, executionId)
        ? executionsById[executionId]
        : null
    ),
    getExecutionsForSession: (sessionId) => {
      const s = sessions.find((x) => x.id === sessionId);
      if (!s || !Array.isArray(s.executionIds)) return [];
      return s.executionIds.map((id) => executionsById[id]).filter(Boolean);
    },
  };
}

function normalizeSource(source) {
  const src = source || {};
  const shotsUrlPrefix = typeof src.shotsUrlPrefix === 'string' && src.shotsUrlPrefix.startsWith('/')
    ? src.shotsUrlPrefix.replace(/\/+$/, '')
    : '/screenshots';
  const diffsUrlPrefix = typeof src.diffsUrlPrefix === 'string' && src.diffsUrlPrefix.startsWith('/')
    ? src.diffsUrlPrefix.replace(/\/+$/, '')
    : '/reports/visual-diffs';
  const sessionUrlBase = typeof src.sessionUrlBase === 'string' && src.sessionUrlBase.startsWith('/')
    ? src.sessionUrlBase.replace(/\/+$/, '')
    : '/reports/session';
  return {
    store: src.store || store,
    shotsRoot: src.shotsRoot || SHOTS_ROOT,
    shotsUrlPrefix,
    diffsUrlPrefix,
    sessionUrlBase,
    reportUpdatedAt: src.reportUpdatedAt || null,
    backHref: typeof src.backHref === 'string' && src.backHref.startsWith('/') ? src.backHref : '/',
    backLabel: src.backLabel || 'Back to dashboard',
    archiveName: src.archiveName || '',
  };
}

function rewriteShotUrl(urlPath, shotsUrlPrefix) {
  if (!urlPath || typeof urlPath !== 'string') return '';
  if (shotsUrlPrefix && shotsUrlPrefix !== '/screenshots' && urlPath.startsWith('/screenshots/')) {
    return shotsUrlPrefix + urlPath.slice('/screenshots'.length);
  }
  return urlPath;
}

function rewriteDiffUrl(urlPath, diffsUrlPrefix) {
  if (!urlPath || typeof urlPath !== 'string') return '';
  if (diffsUrlPrefix && diffsUrlPrefix !== '/reports/visual-diffs' && urlPath.startsWith('/reports/visual-diffs/')) {
    return diffsUrlPrefix + urlPath.slice('/reports/visual-diffs'.length);
  }
  return urlPath;
}

function summarizeVisualForExec(exec) {
  const blocks = Array.isArray(exec && exec.testBlocks) ? exec.testBlocks : [];
  let matches = 0;
  let mismatches = 0;
  let created = 0;
  let unbaselined = 0;
  let errors = 0;
  let compared = 0;
  let hasBlockVisual = false;

  for (const b of blocks) {
    if (!b || !b.visual) continue;
    hasBlockVisual = true;
    const items = Array.isArray(b.visual.items) ? b.visual.items : null;
    if (items) {
      for (const it of items) {
        if (!it) continue;
        if (it.status === 'MATCH') { matches += 1; compared += 1; }
        else if (it.status === 'MISMATCH') { mismatches += 1; compared += 1; }
        else if (it.status === 'CREATED') created += 1;
        else if (it.status === 'UNBASELINED') unbaselined += 1;
        else if (it.status === 'COMPARE_ERROR') errors += 1;
      }
    } else {
      matches += num(b.visual.matches);
      mismatches += num(b.visual.mismatches);
      created += num(b.visual.created);
      unbaselined += num(b.visual.unbaselined);
      errors += num(b.visual.errors);
      compared += num(b.visual.compared);
    }
  }

  if (!hasBlockVisual && exec && exec.visualSummary) {
    matches = num(exec.visualSummary.matches);
    mismatches = num(exec.visualSummary.mismatches);
    created = num(exec.visualSummary.created);
    unbaselined = num(exec.visualSummary.unbaselined);
    errors = num(exec.visualSummary.errors);
    compared = num(exec.visualSummary.compared) || (matches + mismatches);
  }

  const status = mismatches > 0
    ? 'MISMATCH'
    : errors > 0
      ? 'COMPARE_ERROR'
      : unbaselined > 0
        ? 'UNBASELINED'
        : matches > 0
          ? 'MATCH'
          : created > 0
            ? 'CREATED'
            : 'NONE';

  return { status, compared, matches, mismatches, created, unbaselined, errors };
}

function safeInlineJson(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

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

/** "kyrgyzstan-evisa.spec.ts" -> "Kyrgyzstan Evisa", for the table's script column. */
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
  if (lower.includes('login-dashboard')) return 'Login';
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

function captureUrlsFor(sessionTimestamp, portal, shotsRoot = SHOTS_ROOT) {
  const dir = sessionTimestamp && portal ? path.join(shotsRoot, String(sessionTimestamp), portal) : '';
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

/** Every image under <shotsRoot>/<sessionTimestamp>/<portal>/, keyed by portal key. */
function diskCaptures(sessionTimestamp, shotsRoot = SHOTS_ROOT, shotsUrlPrefix = '/screenshots') {
  const out = [];
  if (!sessionTimestamp) return out;
  const dir = path.join(shotsRoot, String(sessionTimestamp));
  if (!fs.existsSync(dir)) return out;
  const cleanPrefix = String(shotsUrlPrefix || '/screenshots').replace(/\/+$/, '');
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
      const rel = path.relative(shotsRoot, full).split(path.sep).join('/');
      out.push({
        name: entry.name,
        portal: portal || entry.name,
        url: `${cleanPrefix}/${rel}`,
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

function collectShots(exec, diskShots, shotsUrlPrefix = '/screenshots') {
  const portal = String(exec.testScript || '').replace(/\.spec\.ts$/, '');
  const mine = diskShots.filter((s) => s.portal === portal);
  const shots = mine.map((s) => ({ ...s, source: 'run folder' }));
  const push = (urlPath, label) => {
    // Only real image paths: some records carry placeholders like "N/A" here.
    if (!urlPath || typeof urlPath !== 'string') return;
    if (!/^\//.test(urlPath) || !/\.(png|jpe?g|webp)$/i.test(urlPath)) return;
    const rewritten = rewriteShotUrl(urlPath, shotsUrlPrefix);
    const exists = shots.some((s) => s.url === rewritten || s.name === path.basename(rewritten));
    if (exists) return;
    shots.push({
      name: path.basename(rewritten),
      portal,
      url: rewritten,
      bytes: 0,
      sizeLabel: '',
      label,
      role: captureRole(rewritten),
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

function sectionStatusesFor(exec, runOptions = {}) {
  const opts = runOptions || {};
  // Use the sections that were effective for this execution's browser/device when recorded.
  const effectiveOptions = {
    ...opts,
    enabledSections: Array.isArray(exec.enabledSections) ? exec.enabledSections : opts.enabledSections,
    disabledSections: Array.isArray(exec.disabledSections) ? exec.disabledSections : opts.disabledSections,
  };
  const resolved = sectionStatusResolver.resolveExecutionSections(exec, effectiveOptions);
  return sectionStatusResolver.orderedSections(resolved, { includeNA: true }).map((s) => ({
    section: s.section,
    status: s.status,
    detail: s.detail,
    label: sectionStatusResolver.labelFor(s),
  }));
}

function sectionChipHtml(name, statusMap) {
  const entry = statusMap && statusMap.get(String(name || '').toLowerCase());
  const state = String(entry && entry.status || '').toUpperCase();
  const cls = state === 'PASS' || state === 'RETRY_PASS' ? ' pass' : state === 'FAIL' ? ' fail' : '';
  const title = entry ? `${name}: ${entry.label || entry.detail || entry.status}` : String(name || '');
  return '<span class="section-chip' + cls + '" title="' + escapeHtml(title) + '">' + escapeHtml(name) + '</span>';
}

function sectionOf(title) {
  return sectionStatusResolver.bucketOf(title);
}

function isFailureShotName(name) {
  return /-failed(?:\.[a-z0-9]+)?$/i.test(String(name || '')) || /^test-failed/i.test(String(name || ''));
}

function isPopupEvidenceName(name) {
  return /^popup-(?:preview|document)-(?:prompt|unlocked|failed)(?:\.[a-z0-9]+)?$/i.test(String(name || ''));
}

function isAlwaysEvidenceName(name) {
  return isFailureShotName(name) || isPopupEvidenceName(name);
}

function buildExecutionModel(exec, diskShots, sessionTimestamp, runOptions = {}, source = null) {
  const src = normalizeSource(source);
  const screenshotsEnabled = runOptions.enableScreenshotCapture !== false;
  // Prefer the spec's own detected section (Application Flow / Status Check / Contact Us …)
  // so a Status Check block is not relabelled as Application Flow by the title heuristic.
  const plannedSections = new Map(
    plannedTestsFor(exec.testScript).map((p) => [p.title, p.section])
  );
  const blocks = (Array.isArray(exec.testBlocks) ? exec.testBlocks : []).map((b) => {
    const rawScreenshot = rewriteShotUrl(b.screenshotPath || '', src.shotsUrlPrefix);
    const rawBlockShots = (Array.isArray(b.screenshots) ? b.screenshots : []).map((p) => path.basename(String(p)));
    const filteredBlockShots = screenshotsEnabled
      ? rawBlockShots
      : rawBlockShots.filter((name) => isAlwaysEvidenceName(name));
    return {
      title: b.title || exec.testName || 'test',
      section: plannedSections.get(b.title) || sectionOf(b.title),
      status: b.status || exec.status,
      durationMs: toMs(b.duration),
      error: stripAnsi(b.error || ''),
      failedStep: b.failedStep || '',
      screenshot: screenshotsEnabled || isAlwaysEvidenceName(path.basename(String(rawScreenshot || ''))) ? rawScreenshot : '',
      // The block's own images, so each test in the file gets its own flow (the application
      // test never shows the Contact Us confirmation and vice versa).
      screenshots: filteredBlockShots,
      // Visual verdicts are evidence only; they never change b.status above.
      visual: screenshotsEnabled ? (b.visual || null) : null,
    };
  });
  const passCount = num(exec.passCount) || blocks.filter((b) => /^(PASS|RETRY_PASS)$/i.test(String(b.status || ''))).length;
  const failCount = num(exec.failCount) || blocks.filter((b) => String(b.status).toUpperCase() === 'FAIL').length;
  const skipCount = num(exec.skipCount) || blocks.filter((b) => /SKIP/i.test(String(b.status))).length;
  // Visual verdicts live on the block; surface them on the shot the report renders so a
  // mismatch can link to its baseline, the actual image and the diff.
  const collected = collectShots(exec, diskShots, src.shotsUrlPrefix);
  const visibleCollected = screenshotsEnabled
    ? collected
    : collected.filter((s) => isAlwaysEvidenceName(s.name));
  const labelledShots = addStatusAssertionLabels(exec, visibleCollected);
  const visualByShot = new Map();
  if (screenshotsEnabled) {
    for (const block of blocks) {
      const items = block.visual && Array.isArray(block.visual.items) ? block.visual.items : [];
      for (const item of items) {
        visualByShot.set(String(item.name || ''), {
          ...item,
          actualUrl: rewriteShotUrl(item.actualUrl || '', src.shotsUrlPrefix),
          diffUrl: rewriteDiffUrl(item.diffUrl || '', src.diffsUrlPrefix),
        });
      }
    }
  }
  const shots = labelledShots.map((shot) => {
    const visual = screenshotsEnabled ? visualByShot.get(String(shot.name || '')) : undefined;
    const baselinePreview = screenshotsEnabled && !isFailureShotName(shot.name)
      ? resolveBaselinePreview(shot, visual, exec, blocks)
      : null;
    const fileExists = safeShotFileExists(shot.url, src);
    return {
      ...shot,
      fileExists,
      ...(visual ? { visual } : {}),
      ...(baselinePreview ? { baselinePreview } : {}),
    };
  });
  const hasComparableShots = screenshotsEnabled && shots.some((s) => !isFailureShotName(s.name));
  const visualSummary = hasComparableShots
    ? summarizeVisualForExec(exec)
    : { status: 'NONE', compared: 0, matches: 0, mismatches: 0, created: 0, unbaselined: 0, errors: 0 };
  return {
    id: exec.id,
    testScript: exec.testScript,
    testName: exec.testName,
    visualSummary,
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
    testOnLogin: typeof exec.testOnLogin === 'boolean' ? exec.testOnLogin : !!runOptions.testOnLogin,
    loginAuthMode: exec.loginAuthMode || (runOptions.testOnLogin ? (runOptions.loginAuthMode || 'credentials') : ''),
    loginStatus: exec.loginStatus || 'SKIPPED',
    loginError: stripAnsi(exec.loginError || ''),
    popupCheckEnabled: typeof exec.popupCheckEnabled === 'boolean' ? exec.popupCheckEnabled : !!runOptions.popupCheckEnabled,
    popupCheckStatus: exec.popupCheckStatus || 'SKIPPED',
    popupCheckReason: stripAnsi(exec.popupCheckReason || ''),
    popupCheckResults: Array.isArray(exec.popupCheckResults) ? exec.popupCheckResults : [],
    error: stripAnsi(exec.error || ''),
    failedStep: exec.failedStep || '',
    orderId: orderIdFromExec(exec),
    // Page each capture was taken on, and the page each lookup actually landed on.
    captureUrls: captureUrlsFor(sessionTimestamp, String(exec.testScript || '').replace(/\.spec\.ts$/, ''), src.shotsRoot),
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
    sectionStatuses: sectionStatusesFor(exec, runOptions),
    // Compact summary of which sections this run was configured to execute (user selection
    // intersected with the sections the spec actually declares). Per-section results live in
    // sectionStatuses above; this field is the "intent" view for the report column.
    sectionsRun: sectionsRunFor(
      exec,
      Array.isArray(exec.enabledSections)
        ? exec.enabledSections
        : (Array.isArray(runOptions.enabledSections) && runOptions.enabledSections.length > 0
          ? runOptions.enabledSections
          : plannedTestsFor(exec.testScript).map((test) => test.section).filter(Boolean))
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

function isMissingSectionSkip(exec, runOptions = {}) {
  if (String(exec && exec.status || '').toUpperCase() !== 'SKIPPED') return false;
  const reason = String(exec.sectionSkipReason || exec.error || '');
  if (/no\s+.+\s+test block in this spec|nothing to run/i.test(reason)) return true;
  const enabled = Array.isArray(exec.enabledSections) && exec.enabledSections.length
    ? exec.enabledSections
    : (Array.isArray(runOptions.enabledSections) ? runOptions.enabledSections : []);
  if (!enabled.length) return false;
  const specTests = (scanAllSectionsCached().specMap || {})[exec.testScript] || [];
  if (specTests.length === 0) return true;
  const enabledLower = new Set(enabled.map((s) => String(s).toLowerCase()));
  return !specTests.some((t) => enabledLower.has(String(t.section || '').toLowerCase()));
}

function buildSessionModel(sessionId, source = null) {
  const src = normalizeSource(source);
  const sessions = src.store.getAllSessions();
  const session = sessions.find((s) => s.id === sessionId);
  if (!session) return null;
  const ts = session.options && session.options.sessionTimestamp;
  const diskShots = diskShotsCached(ts, src.shotsRoot, src.shotsUrlPrefix);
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
      if (sections.length === 0) return true;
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
  const executions = src.store
    .getExecutionsForSession(sessionId)
    .filter((e) => !isGhostExecution(e) && !isMissingSectionSkip(e, session.options || {}))
    .map((e) => buildExecutionModel(e, diskShots, ts, session.options || {}, src));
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
function getExecution(sessionId, executionId, source = null) {
  const model = buildSessionModel(sessionId, source);
  if (!model) return null;
  return model.executions.find((e) => e.id === executionId) || null;
}

// ── hub (dashboard tiles) ──────────────────────────────────────────
/** Always re-scan the disk so screenshots created later in the run are not missed. */
function diskShotsCached(ts, shotsRoot = SHOTS_ROOT, shotsUrlPrefix = '/screenshots') {
  if (!ts) return [];
  return diskCaptures(ts, shotsRoot, shotsUrlPrefix);
}

/**
 * The screenshot of the page that actually ran: the payment page for a full application flow,
 * or the Contact Us / Watch Page capture when only that section was executed.
 */
function previewShotFor(exec, screenshotsEnabled = true) {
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

  const candidates = screenshotsEnabled
    ? shots
    : shots.filter((shot) => isAlwaysEvidenceName(path.basename(String(shot))));

  // A failed run shows its failure screenshot, matching the dashboard execution table.
  if (/^FAIL/i.test(String(exec.status || ''))) {
    const failedShot = candidates.find((shot) => /-failed\.png$/i.test(String(shot)));
    if (failedShot) return { path: failedShot, kind: 'Failure Screenshot' };
  }

  const kinds = [
    ['Payment Page', /payment/i],
    ['Contact Us', /contact/i],
    ['Watch Page', /watch|comment/i],
  ];
  for (const [kind, test] of kinds) {
    const hit = candidates.find((shot) => test.test(shot));
    if (hit) return { path: hit, kind };
  }
  const popupUnlocked = candidates.find((shot) =>
    /^popup-(?:preview|document)-unlocked\.png$/i.test(path.basename(String(shot)))
  );
  if (popupUnlocked) return { path: popupUnlocked, kind: 'Link Popup' };
  return candidates.length ? { path: candidates[candidates.length - 1], kind: 'Screenshot' } : { path: '', kind: '' };
}

function localDateKey(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function getHub(options = {}) {
  const src = normalizeSource(options.source);
  const filterDate = String(options.date || '').trim();
  const limit = options.limit === null ? Infinity : (Number.isFinite(options.limit) ? options.limit : 12);
  const allSessions = src.store.getAllSessions();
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
    const allExecs = src.store.getExecutionsForSession(session.id);
    const execs = allExecs.filter((e) => !isGhostExecution(e) && !isMissingSectionSkip(e, session.options || {}));
    executions += execs.length;
    const ts = session.options && session.options.sessionTimestamp;
    const screenshotsEnabled = !(session.options && session.options.enableScreenshotCapture === false);
    const allSessionDiskShots = diskShotsCached(ts, src.shotsRoot, src.shotsUrlPrefix);
    const sessionDiskShots = screenshotsEnabled ? allSessionDiskShots : allSessionDiskShots.filter((s) => isAlwaysEvidenceName(s && s.name));
    const diskShots = sessionDiskShots.length;
    let sPass = 0;
    let sFail = 0;
    const scripts = [];
    for (const e of execs) {
      sPass += num(e.passCount);
      sFail += num(e.failCount);
      const execUrls = collectUrls(e);
      urls += execUrls.length;
      const portal = String(e.testScript || '').replace(/\.spec\.ts$/, '');
      const shot = previewShotFor(e, screenshotsEnabled);
      const visual = screenshotsEnabled
        ? summarizeVisualForExec(e)
        : { status: 'NONE', compared: 0, matches: 0, mismatches: 0, created: 0, unbaselined: 0, errors: 0 };
      scripts.push({
        executionId: e.id,
        shot: screenshotsEnabled || isAlwaysEvidenceName(path.basename(String(shot.path))) ? rewriteShotUrl(shot.path, src.shotsUrlPrefix) : '',
        shotKind: shot.kind,
        statusOnly: shot.statusOnly === true,
        script: e.testScript,
        title: prettyScript(e.testScript),
        status: e.status,
        visualStatus: visual.status,
        visualMismatches: visual.mismatches,
        visualMatches: visual.matches,
        visualCreated: visual.created,
        visualErrors: visual.errors,
        visualUnbaselined: visual.unbaselined,
        visualSummary: visual,
        attempts: num(e.retries) + 1,
        durationMs: toMs(e.duration),
        urls: execUrls.length,
        screenshots: sessionDiskShots.filter((s) => s.portal === portal).length,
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
        testOnLogin: typeof e.testOnLogin === 'boolean' ? e.testOnLogin : !!(session.options && session.options.testOnLogin),
        loginAuthMode: e.loginAuthMode || (session.options && session.options.loginAuthMode) || '',
        loginStatus: e.loginStatus || 'SKIPPED',
        popupCheckEnabled: typeof e.popupCheckEnabled === 'boolean' ? e.popupCheckEnabled : !!(session.options && session.options.popupCheckEnabled),
        popupCheckStatus: e.popupCheckStatus || 'SKIPPED',
        popupCheckReason: stripAnsi(e.popupCheckReason || ''),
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
        sectionStatuses: sectionStatusesFor(e, session.options || {}),
      });
    }
    pass += sPass;
    fail += sFail;
    screenshots += diskShots;
    recent.push({
      id: session.id,
      runNumber: session.runNumber,
      status: session.status,
      testOnLogin: !!(session.options && session.options.testOnLogin),
      loginAuthMode: (session.options && session.options.loginAuthMode) || '',
      popupCheckEnabled: !!(session.options && session.options.popupCheckEnabled),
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
  const latestSession = [...allSessions].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))[0];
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
      latestSessionId: latestSession ? latestSession.id : null,
    },
    recent: limit === Infinity ? recent : recent.slice(0, limit),
    filterDate: filterDate || null,
    availableDates: [...new Set(allSessions.map((s) => localDateKey(s.createdAt)).filter(Boolean))].sort().reverse(),
    reportExists: fs.existsSync(reportPath),
    excelExists: fs.existsSync(excelPath),
    reportUpdatedAt: src.reportUpdatedAt || (fs.existsSync(reportPath) ? fs.statSync(reportPath).mtime.toISOString() : null),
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
.pill.info{background:#eff6ff;color:#1d4ed8;border-color:#c7d7fe}
.pill.muted{background:var(--muted-bg);color:#475569;border-color:#e2e8f0}
.prev-run-link{display:inline-flex;align-items:center;gap:4px;font-size:12px;font-weight:700;padding:4px 10px;border-radius:999px;border:1px solid #c7d7fe;background:#eff6ff;color:#1d4ed8;text-decoration:none;white-space:nowrap;transition:all .15s ease}
.prev-run-link:hover{background:#dbeafe;border-color:#93c5fd}
.section-chip{display:inline-block;padding:2px 8px;margin:1px 2px;font-size:11px;font-weight:700;color:#1e293b;background:#eef2ff;border:1px solid #c7d2fe;border-radius:999px;white-space:nowrap}
.section-chip.pass{color:#166534;background:#dcfce7;border-color:#86efac}
.section-chip.fail{color:#991b1b;background:#fee2e2;border-color:#fca5a5}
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
.step-body .thumb.thumb-missing{display:flex;flex-direction:column;align-items:center;justify-content:center;
  gap:5px;min-height:94px;padding:14px 12px;border:1px dashed #cbd5e1;background:#f8fafc;
  color:#64748b;font-size:12px;font-weight:600;text-align:center}
.step-body .thumb.thumb-missing svg{width:20px;height:20px;color:#94a3b8}
.step-body .thumb.thumb-missing small{font-size:11px;font-weight:500;color:#94a3b8}
.shot-missing-note{color:#94a3b8;font-size:12px;font-weight:500}
.step-meta{display:flex;flex-direction:column;gap:4px;min-width:0;font-size:12.5px}
.step-meta .name{font-weight:700;overflow-wrap:anywhere;display:flex;flex-wrap:wrap;align-items:center;gap:6px;line-height:1.4}
.step-meta .file{color:var(--muted);overflow-wrap:anywhere}
.order-id{display:inline-flex;align-items:center;font-size:12px;font-weight:700;color:#1d4ed8;
  background:#eff6ff;border:1px solid #c7d7fe;border-radius:999px;padding:2px 9px}
.card.exec summary h2 .order-id{margin-left:10px;vertical-align:middle}
.status-assertion{display:inline-flex;align-items:center;font-size:12px;font-weight:700;color:#047857;
  background:#ecfdf5;border:1px solid #a7f3d0;border-radius:999px;padding:2px 9px}
.shot-visual{display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:700;
  border-radius:999px;padding:2px 9px;border:1px solid transparent;white-space:nowrap}
.shot-visual.ok{color:#047857;background:#ecfdf5;border-color:#a7f3d0}
.shot-visual.bad{color:#b91c1c;background:#fef2f2;border-color:#fecaca}
.shot-visual.warn{color:#b45309;background:#fffbeb;border-color:#fde68a}
.shot-visual.info{color:#1d4ed8;background:#eff6ff;border-color:#c7d7fe}
.shot-visual.muted{color:#475569;background:#f1f5f9;border-color:#cbd5e1;font-weight:600}
.vdot{width:7px;height:7px;border-radius:50%;background:#dc2626;box-shadow:0 0 0 2px rgba(220,38,38,.18);display:inline-block;flex:0 0 auto}
.pill.visual-pill{display:inline-flex;align-items:center;gap:5px}
.visual-diff{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:2px;font-size:12px;
  font-weight:600;color:#991b1b;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;
  padding:5px 10px}
.visual-diff a{color:#b91c1c;font-weight:700;text-decoration:underline}
.visual-warn{margin-top:2px;font-size:12px;font-weight:600;color:#92400e;background:#fffbeb;
  border:1px solid #fde68a;border-radius:8px;padding:4px 10px}
.visual-update-wrap{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap}
.btn-vu{display:inline-flex;align-items:center;gap:5px;font:inherit;font-size:12px;font-weight:700;
  padding:4px 10px;border-radius:8px;border:1px solid #fecaca;background:#fff;color:#b91c1c;
  cursor:pointer;line-height:1.25;white-space:nowrap;transition:background .12s,border-color .12s}
.btn-vu:hover{background:#fef2f2;border-color:#f87171}
.btn-vu:disabled{opacity:.6;cursor:wait}
.btn-vu.confirm{background:#dc2626;border-color:#dc2626;color:#fff}
.btn-vu.confirm:hover{background:#b91c1c;border-color:#b91c1c}
.btn-vu.cancel{border-color:#cbd5e1;color:#475569;background:#fff;font-weight:600}
.btn-vu.cancel:hover{background:#f1f5f9;border-color:#94a3b8}
.vu-prompt{font-size:12px;font-weight:600;color:#991b1b;white-space:nowrap}
.vu-done{display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:700;padding:4px 10px;
  border-radius:999px;background:#ecfdf5;color:#047857;border:1px solid #a7f3d0;white-space:nowrap}
.vu-err{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;font-weight:600;padding:3px 9px;
  border-radius:8px;background:#fef2f2;color:#991b1b;border:1px solid #fecaca}
.vu-hidden{display:none!important}
.step-head-actions{margin-left:auto;display:inline-flex;align-items:center;gap:6px;flex:0 0 auto}
.btn-bl{display:inline-flex;align-items:center;gap:5px;font:inherit;font-size:11.5px;font-weight:700;
  padding:3px 10px;border-radius:7px;border:1px solid #c7d7fe;background:#fff;color:#1d4ed8;
  cursor:pointer;line-height:1.3;white-space:nowrap;transition:background .12s,border-color .12s}
.btn-bl:hover{background:#eff6ff;border-color:#93c5fd}
.btn-bl svg{width:13px;height:13px;flex:0 0 auto}
.step-bl-none{font-size:11.5px;font-weight:600;color:#94a3b8;padding:2px 8px;border-radius:7px;
  border:1px dashed #cbd5e1;background:#fff;white-space:nowrap}
.bl-modal{position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,.62);backdrop-filter:blur(2px);
  display:flex;align-items:center;justify-content:center;padding:20px}
.bl-modal.vu-hidden{display:none!important}
.bl-dialog{background:#fff;border:1px solid var(--line);border-radius:14px;box-shadow:0 24px 60px rgba(15,23,42,.35);
  width:min(1220px,96vw);max-height:92vh;display:flex;flex-direction:column;overflow:hidden}
.bl-head{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;
  padding:13px 16px;border-bottom:1px solid var(--line);background:#f8fafc}
.bl-title{font-size:14.5px;font-weight:800;color:var(--ink);overflow-wrap:anywhere}
.bl-sub{font-size:12px;color:var(--muted);margin-top:2px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;overflow-wrap:anywhere}
.bl-controls{display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap}
.bl-tabs{display:inline-flex;background:#e2e8f0;padding:2px;border-radius:8px;gap:2px}
.bl-tab{border:0;background:transparent;color:#334155;font:inherit;font-size:12px;font-weight:700;
  padding:4px 10px;border-radius:6px;cursor:pointer;white-space:nowrap}
.bl-tab.active{background:#fff;color:var(--ink);box-shadow:0 1px 2px rgba(15,23,42,.1)}
.bl-close{border:1px solid #cbd5e1;background:#fff;color:#334155;width:30px;height:30px;border-radius:8px;
  font-size:18px;line-height:1;cursor:pointer;display:inline-flex;align-items:center;justify-content:center}
.bl-close:hover{background:#f1f5f9;color:var(--ink)}
.bl-body{padding:16px;overflow:auto;background:#f1f5f9;flex:1 1 auto}
.bl-grid{display:grid;gap:14px;grid-template-columns:1fr}
.bl-grid.two{grid-template-columns:repeat(2,minmax(0,1fr))}
@media (max-width:780px){.bl-grid.two{grid-template-columns:1fr}}
.bl-pane{background:#fff;border:1px solid var(--line);border-radius:10px;overflow:hidden;display:flex;flex-direction:column}
.bl-pane-cap{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 11px;
  font-size:12px;font-weight:700;color:#334155;background:#f8fafc;border-bottom:1px solid var(--line)}
.bl-pane-cap a{font-size:11.5px;font-weight:600}
.bl-pane-img{padding:10px;display:flex;align-items:center;justify-content:center;background:#fff;min-height:180px;overflow:auto;max-height:70vh}
.bl-pane-img img{max-width:100%;max-height:68vh;height:auto;display:block;border:1px solid #e2e8f0;border-radius:6px}
.bl-pane-empty{padding:36px 16px;text-align:center;color:var(--muted);font-size:13px}
.step-urls{display:flex;flex-wrap:wrap;gap:6px;font-size:11.5px}
.step-urls a{max-width:100%;overflow-wrap:anywhere;background:#f8fafc;border:1px solid var(--line);
  border-radius:7px;padding:2px 7px;color:#334155}
.block-title{font-size:13px;font-weight:800;color:#0f172a;margin:16px 0 8px}
.block-title:first-of-type{margin-top:4px}
.step-note{font-size:12px;color:#94a3b8;font-weight:500}

/* Visual Difference Region Highlights & Overlay */
.visual-regions-strip{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:6px;width:100%}
.regions-header{font-size:11.5px;font-weight:700;color:#991b1b;display:inline-flex;align-items:center;gap:4px}
.region-chip{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:6px;background:#fff;border:1px solid #fecaca;color:#991b1b;font:inherit;font-size:11px;line-height:1.25;font-weight:600;cursor:pointer;transition:all .12s ease}
.region-chip:hover{background:#fee2e2;border-color:#f87171;transform:translateY(-1px)}
.region-chip .rc-id{font-weight:800;background:#ef4444;color:#fff;border-radius:4px;padding:0 4px;font-size:10px}
.region-chip .rc-meta{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}

.bl-toggle-regions{display:inline-flex;align-items:center;gap:6px;padding:5px 11px;border-radius:7px;border:1px solid #fca5a5;background:#fff;color:#b91c1c;font-size:12px;font-weight:700;cursor:pointer;transition:all .15s ease}
.bl-toggle-regions:hover{background:#fef2f2;border-color:#f87171}
.bl-toggle-regions.active{background:#dc2626;border-color:#dc2626;color:#fff}
.bl-toggle-regions.active .bl-reg-dot{background:#fff;box-shadow:0 0 0 2px rgba(255,255,255,.4)}
.bl-reg-dot{width:8px;height:8px;border-radius:50%;background:#dc2626;display:inline-block}

.bl-regions-bar{display:flex;gap:8px;padding:8px 14px;background:#fff;border-bottom:1px solid var(--line);overflow-x:auto;align-items:center}
.bl-regions-bar::-webkit-scrollbar{height:6px}
.bl-regions-bar::-webkit-scrollbar-thumb{background:#cbd5e1;border-radius:3px}
.bl-regions-bar-title{font-size:12px;font-weight:800;color:#1e293b;white-space:nowrap;display:inline-flex;align-items:center;gap:6px}
.bl-region-card{display:inline-flex;align-items:center;gap:8px;padding:4px 9px;border-radius:7px;border:1px solid #e2e8f0;background:#f8fafc;font-size:12px;cursor:pointer;white-space:nowrap;transition:all .15s ease}
.bl-region-card:hover, .bl-region-card.active{border-color:#f43f5e;background:#fff1f2;box-shadow:0 2px 6px rgba(244,63,94,.15)}
.bl-region-card .rc-num{font-weight:800;background:#e11d48;color:#fff;border-radius:4px;padding:1px 5px;font-size:11px}
.bl-region-card .rc-dims{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:600;color:#334155}
.bl-region-card .rc-px{color:#64748b;font-size:11px}
.bl-region-card .rc-locate{font-size:11px;color:#e11d48;font-weight:700}

.bl-img-wrap{position:relative;display:inline-block;max-width:100%;line-height:0}
.bl-img-wrap img{display:block;max-width:100%;max-height:68vh;height:auto;border:1px solid #e2e8f0;border-radius:6px}
.bl-region-svg-overlay{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.svg-region-group{pointer-events:auto;cursor:pointer}
.svg-region-box{fill:rgba(225,29,72,0.12);stroke:#e11d48;stroke-width:2.5px;vector-effect:non-scaling-stroke;transition:fill .15s,stroke-width .15s}
.svg-region-group:hover .svg-region-box{fill:rgba(225,29,72,0.22);stroke:#be123c;stroke-width:3.5px}
.svg-region-group.active .svg-region-box{fill:rgba(225,29,72,0.28);stroke:#be123c;stroke-width:4.5px;animation:regionPulse 1.4s ease-in-out infinite}
@keyframes regionPulse{0%,100%{stroke-opacity:1;fill-opacity:.28}50%{stroke-opacity:.55;fill-opacity:.14}}
.svg-badge-rect{fill:#be123c}
.svg-badge-text{fill:#ffffff;font-family:ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,sans-serif;font-weight:800}

@media print{body{background:#fff}.btn,.nav,.visual-update-wrap,.step-head-actions,.bl-modal{display:none!important}.card{break-inside:avoid;box-shadow:none}.step{break-inside:avoid}}
`;

function statusPill(status) {
  return `<span class="pill ${tone(status)}">${esc(status || 'UNKNOWN')}</span>`;
}

// ── Capture flow (guide §3.5) ──────────────────────────────────────
// The report shows screenshots in the order the run takes them: one numbered point per shot.
// Nothing else is listed — no arrival shots, no lookup forms, no failure duplicates, no
// "other evidence" bucket — so a gap in the numbering is the only thing that needs reading.
const CAPTURE_POINTS = [
  // Signed-out login page and the signed-in dashboard, captured by performPortalLogin.
  // Both belong to the same point so they appear first in the flow, before the application steps.
  { n: 0, title: 'Login dashboard', note: 'before and after sign-in', names: [/^00[-_]?login[-_]?dashboard/], multiple: true },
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
  // Diagnostic failure captures taken when a test fails.
  { n: 15, title: 'Failure screenshot', note: 'captured at the moment of failure', names: [/-failed$/i, /^test-failed/], multiple: true },
  // Phase 2 link credential popup evidence: the prompt and the unlocked page per link.
  { n: 16, title: 'Link credential popup', note: 'private link opened in a fresh browser context', names: [/^popup-(?:preview|document)-prompt$/], multiple: true },
  { n: 17, title: 'Link unlocked page', note: 'full page after submitting Order ID and Passport Number', names: [/^popup-(?:preview|document)-unlocked$/], multiple: true },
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
    if (exact && /^https?:\/\//i.test(String(exact))) return { ...s, urls: [{ url: exact }] };
    if (/-result\.png$/i.test(name)) {
      // A lookup's evidence is the page it landed on, never the lookup form it was typed into.
      const landed = landedByShot.get(name);
      return { ...s, urls: landed && /^https?:\/\//i.test(String(landed)) ? [{ url: landed }] : [] };
    }
    return { ...s, urls: journey.get(s.n) || [] };
  });
}

/** Inline per-image visual comparison badge matching the "Asserted: ..." pill style. */
function visualBadgeHtml(visual) {
  if (!visual || !visual.status) {
    return '<span class="shot-visual muted" title="No visual comparison record was saved for this capture">Screenshot: Not compared</span>';
  }
  const st = String(visual.status).toUpperCase();
  const ratioNum = Number(visual.ratio) || 0;
  const pct = (ratioNum * 100).toFixed(2);
  const px = Number(visual.changedPixels || 0).toLocaleString('en-US');
  const dims = visual.width && visual.height ? ` (${visual.width}×${visual.height})` : '';

  if (st === 'MATCH') {
    const diffSuffix = ratioNum > 0 ? ` (${pct}% diff)` : '';
    return `<span class="shot-visual ok" title="Matched baseline image — ${esc(px)} px changed (${esc(pct)}% diff)${esc(dims)}">✓ Screenshot: Passed${esc(diffSuffix)}</span>`;
  }
  if (st === 'MISMATCH') {
    const isDim = /dimension/i.test(String(visual.reason || ''));
    const label = isDim ? 'Screenshot: Failed (size changed)' : `Screenshot: Failed (${pct}% diff)`;
    const tip = isDim
      ? `Image size changed compared to baseline${dims}${visual.baselineWidth && visual.baselineHeight ? ` vs baseline ${visual.baselineWidth}×${visual.baselineHeight}` : ''}`
      : `${px} px differed from baseline (${pct}% diff)${dims}`;
    return `<span class="shot-visual bad" title="${esc(tip)}"><span class="vdot"></span>${esc(label)}</span>`;
  }
  if (st === 'CREATED') {
    return `<span class="shot-visual info" title="Saved automatically as the reference baseline image${esc(dims)}. Future runs will compare against it until updated.">✓ Screenshot: Baseline created</span>`;
  }
  if (st === 'UNBASELINED') {
    const tip = visual.reason
      ? `No baseline image yet — ${visual.reason}`
      : 'No baseline image saved yet — will be created automatically on the next passing run';
    return `<span class="shot-visual muted" title="${esc(tip)}">Screenshot: No baseline</span>`;
  }
  if (st === 'COMPARE_ERROR') {
    const reason = visual.reason || (Array.isArray(visual.items) && visual.items.find((i) => i.reason) || {}).reason || '';
    return `<span class="shot-visual warn" title="${esc(reason ? `Visual comparison could not run: ${reason}` : 'Visual comparison could not run')}">! Screenshot: Compare error</span>`;
  }
  return '<span class="shot-visual muted" title="No visual comparison record was saved for this capture">Screenshot: Not compared</span>';
}

/** Detail bar rendered underneath an image when comparison fails or errors. */
function visualDiffHtml(visual) {
  if (visual && visual.status === 'COMPARE_ERROR') {
    const reason = visual.reason || (Array.isArray(visual.items) && visual.items.find((i) => i.reason) || {}).reason || '';
    return `<div class="visual-warn">Screenshot comparison could not run${reason ? ` — ${esc(reason)}` : ''}</div>`;
  }
  if (!visual || visual.status !== 'MISMATCH') return '';
  const pct = ((Number(visual.ratio) || 0) * 100).toFixed(2);
  const px = Number(visual.changedPixels || 0).toLocaleString('en-US');
  const safeHref = (u) => (typeof u === 'string' && u.startsWith('/') && !u.startsWith('//') ? u : '');
  const baseHref = safeHref(visual.baselineUrl);
  const actualHref = safeHref(visual.actualUrl);
  const diffHref = safeHref(visual.diffUrl);
  const links = [
    baseHref ? `<a href="${esc(baseHref)}" target="_blank" rel="noopener noreferrer">View baseline</a>` : '',
    actualHref ? `<a href="${esc(actualHref)}" target="_blank" rel="noopener noreferrer">View actual</a>` : '',
    diffHref ? `<a href="${esc(diffHref)}" target="_blank" rel="noopener noreferrer">View diff</a>` : '',
  ].filter(Boolean).join(' · ');

  const regions = Array.isArray(visual.regions) ? visual.regions : [];
  const regionsSummary = regions.length > 0
    ? ` · <span style="color:#b91c1c;font-weight:700">${regions.length} error section${regions.length === 1 ? '' : 's'} highlighted</span>`
    : '';

  const regionsListHtml = regions.length > 0
    ? `<div class="visual-regions-strip">
        <span class="regions-header">Highlighted error sections:</span>
        ${regions.map((r) => {
          const rid = Number(r.id) || 0;
          const rw = Number(r.w) || 0;
          const rh = Number(r.h) || 0;
          const rx = Number(r.x) || 0;
          const ry = Number(r.y) || 0;
          const rpx = Number(r.changedPixels || 0).toLocaleString('en-US');
          const rpct = Number(r.percent || 0);
          return `<button type="button" class="region-chip" data-region-id="${rid}" title="${esc(`Section #${rid}: ${rw}×${rh} at (${rx}, ${ry}) — ${rpx} px changed (${rpct}%)`)}">
            <span class="rc-id">#${rid}</span>
            <span class="rc-meta">${rw}×${rh} · ${rpct}%</span>
          </button>`;
        }).join('')}
      </div>`
    : '';

  return `<div class="visual-diff">
    <div>
      <span>Visual mismatch — ${esc(px)} px changed (${esc(pct)}%)${
        visual.reason ? ` · ${esc(visual.reason)}` : ''
      }${regionsSummary}</span>
      ${links ? ` · <span>${links}</span>` : ''}
    </div>
    ${regionsListHtml}
  </div>`;
}

function flowStepHtml(step) {
  const shot = step.shot;
  const shotName = String(shot.name || '');
  const nameParts = shotName.split(/[-_]/);
  const orderId = /^status[-_]/i.test(shotName) && nameParts.length > 1 ? nameParts[1] : '';
  const safePath = (u) => (typeof u === 'string' && u.startsWith('/') && !u.startsWith('//') ? u : '');
  const bl = shot.baselinePreview && safePath(shot.baselinePreview.url) ? shot.baselinePreview : null;
  const diffHref = shot.visual ? safePath(shot.visual.diffUrl) : '';
  const actualHref = safePath(shot.url);
  const regionsJson = shot.visual && Array.isArray(shot.visual.regions) && shot.visual.regions.length
    ? JSON.stringify(shot.visual.regions)
    : '';
  const w = (shot.visual && (shot.visual.diffWidth || shot.visual.width)) || (bl && bl.width) || 0;
  const h = (shot.visual && (shot.visual.diffHeight || shot.visual.height)) || (bl && bl.height) || 0;
  const dimsStr = w && h ? `${w}x${h}` : '';
  const baseW = (shot.visual && shot.visual.baselineWidth) || (bl && bl.width) || w;
  const baseH = (shot.visual && shot.visual.baselineHeight) || (bl && bl.height) || h;
  const baseDimsStr = baseW && baseH ? `${baseW}x${baseH}` : dimsStr;
  const actW = (shot.visual && shot.visual.width) || w;
  const actH = (shot.visual && shot.visual.height) || h;
  const actDimsStr = actW && actH ? `${actW}x${actH}` : dimsStr;
  const isDiagnosticFailure = step.n === 15;
  const baselineActionHtml = isDiagnosticFailure
    ? ''
    : (bl || diffHref)
    ? (() => {
        const meta = bl ? [bl.platform, bl.project, bl.viewport].filter(Boolean).join(' · ') : '';
        const isCreated = !!(shot.visual && String(shot.visual.status || '').toUpperCase() === 'CREATED');
        const tip = !bl
          ? 'View visual comparison diff and highlighted error sections'
          : isCreated
            ? `View reference baseline image created from this run (${meta || bl.rel})`
            : bl.exact
              ? `View reference baseline image used for comparison (${meta || bl.rel})`
              : `View saved reference baseline image (${meta || bl.rel})`;
        const note = !bl
          ? 'Reference baseline image unavailable on disk — showing diff & captured screenshot'
          : isCreated
            ? `Baseline created from this run · ${bl.rel}`
            : bl.exact
              ? `Baseline used for comparison · ${bl.rel}`
              : `Saved reference baseline (${bl.platform || 'other OS'}) · ${bl.rel}`;
        return `<span class="step-head-actions">
          <button type="button" class="btn-bl" data-bl-open
            data-bl-url="${esc(bl ? bl.url : '')}"
            data-bl-actual="${esc(actualHref)}"
            data-bl-diff="${esc(diffHref)}"
            data-bl-name="${esc(shotName)}"
            data-bl-note="${esc(note)}"
            ${regionsJson ? `data-bl-regions="${esc(regionsJson)}"` : ''}
            ${dimsStr ? `data-bl-dims="${esc(dimsStr)}"` : ''}
            ${baseDimsStr ? `data-bl-base-dims="${esc(baseDimsStr)}"` : ''}
            ${actDimsStr ? `data-bl-act-dims="${esc(actDimsStr)}"` : ''}
            title="${esc(tip)}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>
            ${bl ? 'View baseline' : 'View diff'}
          </button>
        </span>`;
      })()
    : '<span class="step-head-actions"><span class="step-bl-none" title="No baseline PNG saved yet — will be created automatically on the next passing run">No baseline image</span></span>';
  const stepVisualBadge = isDiagnosticFailure
    ? '<span class="shot-visual muted" title="Diagnostic failure capture — excluded from visual baseline comparison">Diagnostic capture</span>'
    : visualBadgeHtml(shot.visual);
  const thumbHtml = shot.fileExists
    ? `<a class="thumb" href="${esc(shot.url)}" target="_blank" rel="noopener noreferrer" title="Open the full image in a new tab">
        <img src="${esc(shot.url)}" alt="${esc(step.title)} — ${esc(step.note)}" loading="lazy" />
      </a>`
    : `<div class="thumb thumb-missing" title="The screenshot PNG file is not stored on disk for this run">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="m2 2 20 20"/><path d="M10.4 10.4a2 2 0 1 0 2.8 2.8"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/></svg>
        <span>Screenshot not stored</span>
        <small>PNG file not in this archive</small>
      </div>`;
  const openLinkHtml = shot.fileExists
    ? `<div><a href="${esc(shot.url)}" target="_blank" rel="noopener noreferrer">Open image ↗</a></div>`
    : `<div class="shot-missing-note">Image file not stored on disk${bl ? ' · Use View baseline above to inspect reference PNG' : ''}</div>`;
  return `<div class="step">
    <div class="step-head">
      <span class="step-num">${step.n}</span>
      <span class="step-name">${esc(step.title)}</span>
      <span class="step-note">${esc(step.note)}</span>
      ${baselineActionHtml}
    </div>
    <div class="step-body">
      ${thumbHtml}
      <div class="step-meta">
        <div class="name"><span>${esc(shot.name)}</span>${orderId ? `<span class="order-id">${esc(orderId)}</span>` : ''}${shot.statusAssertion ? `<span class="status-assertion">Asserted: ${esc(shot.statusAssertion)}</span>` : ''}${stepVisualBadge}</div>
        ${visualDiffHtml(shot.visual)}
        <div class="file">${esc(shot.portal || '')}${shot.sizeLabel ? ' · ' + esc(shot.sizeLabel) : ''}</div>
        ${openLinkHtml}
        ${
          step.urls && step.urls.length
            ? `<div class="step-urls">${step.urls
                .map((u) => {
                  const short = String(u.url).replace(/^https?:\/\//, '').replace(/\/$/, '');
                  return `<a href="${esc(u.url)}" target="_blank" rel="noopener noreferrer" title="${esc(u.url)}">${esc(short)}</a>`;
                })
                .join('')}</div>`
            : ''
        }
      </div>
    </div>
  </div>`;
}

/** One merged test table: what ran, then anything declared but never reached. */
function testRows(exec, allowVisualPills = true) {
  const ran = exec.blocks.map(
    (b) => `<tr>
      <td><strong>${esc(b.title)}</strong></td>
      <td>${esc(b.section)}</td>
      <td>${statusPill(b.status)}${
        !allowVisualPills
          ? ''
          : b.visual && b.visual.status === 'MISMATCH'
          ? ` <span class="pill bad visual-pill" title="Screenshot comparison failed — functional test status is unchanged"><span class="vdot"></span>${esc(b.visual.mismatches || 1)} screenshot${(b.visual.mismatches || 1) === 1 ? '' : 's'} failed</span>`
          : b.visual && b.visual.status === 'MATCH'
            ? ` <span class="pill ok" title="All compared screenshots matched their baseline">✓ screenshots passed</span>${
                b.visual.created > 0
                  ? ` <span class="pill info" title="${esc(b.visual.created)} new baseline PNG${b.visual.created === 1 ? '' : 's'} created for future runs">${esc(b.visual.created)} baseline${b.visual.created === 1 ? '' : 's'} created</span>`
                  : ''
              }`
            : b.visual && b.visual.status === 'CREATED'
              ? ` <span class="pill info" title="Saved ${esc(b.visual.created || 1)} reference baseline PNG${(b.visual.created || 1) === 1 ? '' : 's'} for future comparisons">${esc(b.visual.created || 1)} baseline${(b.visual.created || 1) === 1 ? '' : 's'} created</span>`
              : b.visual && b.visual.status === 'COMPARE_ERROR'
                ? ' <span class="pill warn" title="Visual comparison could not run — this is not a match">screenshot compare error</span>'
                : b.visual && b.visual.status === 'UNBASELINED'
                  ? ' <span class="pill muted" title="No baseline saved yet — will auto-create on the next passing run">no baseline</span>'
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

// Older runs of the same spec file, for the "Last run" button on each spec card.
// Only sessions from the same store are searched: live reports look at live sessions,
// archive reports look at the sessions saved in that archive.
function buildOlderRunMap(model, src) {
  const map = new Map();
  let sessions = [];
  try {
    sessions = src.store.getAllSessions() || [];
  } catch {
    return map;
  }
  const sessionTime = (s) => {
    const t = new Date((s && (s.createdAt || s.completedAt)) || 0).getTime();
    return Number.isFinite(t) ? t : 0;
  };
  const current = sessions.find((s) => s.id === model.id);
  if (!current) return map;
  const currentTime = sessionTime(current);
  const currentRun = Number(current.runNumber) || 0;
  const older = sessions
    .filter((s) => {
      if (!s || s.id === model.id) return false;
      const t = sessionTime(s);
      if (t !== currentTime) return t < currentTime;
      return (Number(s.runNumber) || 0) < currentRun;
    })
    .sort((a, b) => sessionTime(b) - sessionTime(a) || (Number(b.runNumber) || 0) - (Number(a.runNumber) || 0));
  const candidates = older.map((s) => {
    let execs = [];
    try {
      execs = src.store.getExecutionsForSession(s.id) || [];
    } catch {
      execs = [];
    }
    return {
      session: s,
      execs: execs.filter((e) => !isGhostExecution(e) && !isMissingSectionSkip(e, s.options || {})),
    };
  });
  for (const exec of model.executions || []) {
    const spec = String(exec.testScript || '');
    if (!spec) continue;
    for (const cand of candidates) {
      const matches = cand.execs.filter((e) => String(e.testScript || '') === spec);
      if (!matches.length) continue;
      const target = matches.reduce((latest, e) => {
        const lt = new Date(latest.endTime || latest.startTime || 0).getTime() || 0;
        const et = new Date(e.endTime || e.startTime || 0).getTime() || 0;
        return et >= lt ? e : latest;
      });
      map.set(exec.id, {
        sessionId: cand.session.id,
        runNumber: cand.session.runNumber,
        executionId: target.id,
        createdAt: cand.session.createdAt || cand.session.completedAt || '',
        status: target.status || '',
      });
      break;
    }
  }
  return map;
}

function executionCard(exec, index, src, olderRun) {
  const sections = flowSections(exec);
  const hasVisibleSteps = sections.some((s) => Array.isArray(s.steps) && s.steps.length > 0);
  const vs = hasVisibleSteps && exec.visualSummary
    ? exec.visualSummary
    : { status: 'NONE', matches: 0, mismatches: 0, created: 0, errors: 0, unbaselined: 0 };
  const archiveName = src && src.archiveName ? String(src.archiveName) : '';
  const visualHeaderPills = hasVisibleSteps
    ? [
        vs.mismatches > 0
          ? `<span class="pill bad visual-pill" title="${vs.mismatches} screenshot${vs.mismatches === 1 ? '' : 's'} failed visual comparison"><span class="vdot"></span>${vs.mismatches} visual fail</span>`
          : '',
        vs.matches > 0 && vs.mismatches === 0 && vs.errors === 0 && vs.unbaselined === 0
          ? `<span class="pill ok" title="All ${vs.matches} compared screenshot${vs.matches === 1 ? '' : 's'} matched baseline">✓ ${vs.matches} visual pass</span>`
          : (vs.matches > 0 && vs.mismatches > 0
              ? `<span class="pill ok" title="${vs.matches} screenshot${vs.matches === 1 ? '' : 's'} matched baseline">✓ ${vs.matches} matched</span>`
              : ''),
        vs.created > 0
          ? `<span class="pill info" title="Automatically saved ${vs.created} new baseline PNG${vs.created === 1 ? '' : 's'} for future comparisons">${vs.created} baseline${vs.created === 1 ? '' : 's'} created</span>`
          : '',
        vs.errors > 0
          ? `<span class="pill warn" title="${vs.errors} screenshot comparison${vs.errors === 1 ? '' : 's'} could not run">${vs.errors} visual error</span>`
          : '',
      ].filter(Boolean).join('')
    : '';
  const updateBaselinesHtml = hasVisibleSteps && vs.mismatches > 0
    ? `<span class="visual-update-wrap" data-vu-wrap data-exec-id="${esc(exec.id)}" data-archive="${esc(archiveName)}" data-count="${vs.mismatches}" data-script="${esc(exec.testScript)}">
        <button type="button" class="btn-vu" data-vu-trigger title="Replace ${vs.mismatches} failing baseline PNG${vs.mismatches === 1 ? '' : 's'} with the new screenshot${vs.mismatches === 1 ? '' : 's'} for ${esc(exec.testScript)}">↻ Update baseline${vs.mismatches === 1 ? '' : 's'} (${vs.mismatches})</button>
        <span class="vu-prompt vu-hidden" data-vu-confirm-box>
          Replace ${vs.mismatches} old PNG${vs.mismatches === 1 ? '' : 's'}?
        </span>
        <button type="button" class="btn-vu confirm vu-hidden" data-vu-confirm>Confirm</button>
        <button type="button" class="btn-vu cancel vu-hidden" data-vu-cancel>Cancel</button>
        <span class="vu-err vu-hidden" data-vu-error role="alert"></span>
      </span>`
    : '';
  const prevRun = olderRun || null;
  const prevRunHref = prevRun
    ? `${src.sessionUrlBase}/${encodeURIComponent(String(prevRun.sessionId))}#exec-${encodeURIComponent(String(prevRun.executionId))}`
    : '';
  const prevRunTitle = prevRun
    ? `Open the last run of ${exec.testScript} in a new tab${prevRun.runNumber != null ? ` (session #${prevRun.runNumber})` : ''}`
    : '';
  const prevRunHtml = prevRun
    ? `<a class="prev-run-link" href="${esc(prevRunHref)}" target="_blank" rel="noopener noreferrer" title="${esc(prevRunTitle)}" onclick="event.stopPropagation()">Last run ↗</a>`
    : '';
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
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:flex-end;margin-left:auto">
        ${exec.testOnLogin ? `<span class="pill info" title="${esc(`Logged-in run (${exec.loginAuthMode || 'credentials'})${exec.loginError ? ` — ${exec.loginError}` : ''}`)}">Logged In${exec.loginStatus && exec.loginStatus !== 'SKIPPED' ? ` · ${esc(exec.loginStatus)}` : ''}</span>` : ''}
        ${exec.popupCheckEnabled ? `<span class="pill ${tone(exec.popupCheckStatus || 'SKIPPED')}" title="${esc(exec.popupCheckReason || 'Fresh-context link credential popup verification')}">Link Popup · ${esc(exec.popupCheckStatus || 'SKIPPED')}</span>` : ''}
        <span class="pill ok">${exec.passCount} pass</span>
        ${exec.failCount ? `<span class="pill bad">${exec.failCount} fail</span>` : ''}
        ${exec.skipCount ? `<span class="pill muted">${exec.skipCount} skip</span>` : ''}
        ${visualHeaderPills}
        ${updateBaselinesHtml}
        ${prevRunHtml}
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
        <div class="row"><div class="k">User session</div><div class="v">${exec.testOnLogin ? esc(`Logged In (${exec.loginAuthMode || 'credentials'})${exec.loginStatus ? ` · ${exec.loginStatus}` : ''}`) : 'Guest'}</div></div>
        ${exec.testOnLogin ? `<div class="row"><div class="k">Login result</div><div class="v">${esc(`${exec.loginStatus || 'SKIPPED'}${exec.loginError ? ` — ${exec.loginError}` : ''}`)}</div></div>` : ''}
        ${exec.popupCheckEnabled ? `<div class="row"><div class="k">Link popup check</div><div class="v">${esc(`${exec.popupCheckStatus || 'SKIPPED'}${exec.popupCheckReason ? ` — ${exec.popupCheckReason}` : ''}`)}</div></div>` : ''}
      </div>

      ${
        exec.popupCheckEnabled && Array.isArray(exec.popupCheckResults) && exec.popupCheckResults.length > 0
          ? `<h3 class="sec">Link Credential Popup Verification (Fresh Browser Context)</h3>
             <table style="width:100%;border-collapse:collapse;font-size:12.5px;margin:6px 0 14px">
               <thead>
                 <tr style="text-align:left;border-bottom:1px solid #e2e8f0;color:#475569">
                   <th style="padding:6px 8px">Target</th>
                   <th style="padding:6px 8px">URL</th>
                   <th style="padding:6px 8px">Popup Appeared</th>
                   <th style="padding:6px 8px">Popup Dismissed</th>
                   <th style="padding:6px 8px">Full Page Visible</th>
                   <th style="padding:6px 8px">Result</th>
                   <th style="padding:6px 8px">Evidence</th>
                 </tr>
               </thead>
               <tbody>
                 ${exec.popupCheckResults
                   .map((r) => {
                     const shotLink = (raw, label) => {
                       const u = raw && raw !== 'N/A' ? rewriteShotUrl(String(raw), src.shotsUrlPrefix) : '';
                       return u
                         ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer" style="color:#2563eb;text-decoration:underline">${label}</a>`
                         : '';
                     };
                     const links = [shotLink(r.promptScreenshot, 'Popup'), shotLink(r.unlockedScreenshot, 'Unlocked')].filter(Boolean).join(' · ');
                     return `<tr style="border-bottom:1px solid #f1f5f9">
                       <td style="padding:6px 8px;font-weight:600;text-transform:capitalize">${esc(r.kind || 'link')}</td>
                       <td style="padding:6px 8px;word-break:break-all;color:#334155">${esc(r.url || '—')}</td>
                       <td style="padding:6px 8px">${r.popupAppeared ? 'Yes' : 'No'}</td>
                       <td style="padding:6px 8px">${r.popupDisappeared ? 'Yes' : 'No'}</td>
                       <td style="padding:6px 8px">${r.fullPageVisible ? 'Yes' : 'No'}</td>
                       <td style="padding:6px 8px"><span class="pill ${tone(r.status || 'SKIPPED')}">${esc(r.status || 'SKIPPED')}</span>${r.error ? `<div style="color:#b91c1c;margin-top:4px;font-size:11.5px">${esc(r.error)}</div>` : ''}</td>
                       <td style="padding:6px 8px">${links || '—'}</td>
                     </tr>`;
                   })
                   .join('')}
               </tbody>
             </table>`
          : ''
      }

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
      ${testRows(exec, hasVisibleSteps && vs.status !== 'NONE')}
    </div>
  </details>`;
}

function renderSessionHtml(sessionId, source = null) {
  const src = normalizeSource(source);
  const model = buildSessionModel(sessionId, src);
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
    opts.testOnLogin ? `logged in (${opts.loginAuthMode || 'credentials'})` : 'guest',
    opts.popupCheckEnabled ? 'link credential popup check' : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const visualTotals = (model.executions || []).reduce(
    (acc, e) => {
      const hasVisible = flowSections(e).some((s) => s.steps && s.steps.length > 0);
      if (!hasVisible) return acc;
      const vs = e.visualSummary || {};
      acc.matches += num(vs.matches);
      acc.mismatches += num(vs.mismatches);
      acc.created += num(vs.created);
      acc.errors += num(vs.errors);
      return acc;
    },
    { matches: 0, mismatches: 0, created: 0, errors: 0 }
  );
  const hasVisualTotals = visualTotals.matches > 0 || visualTotals.mismatches > 0 || visualTotals.created > 0 || visualTotals.errors > 0;

  const body = `
  <div class="wrap">
    <div class="top">
      <div>
        <div class="title"><span class="dot"></span> Execution session #${esc(model.runNumber != null ? model.runNumber : '—')}${opts.testOnLogin ? ` <span class="pill info" style="font-size:11px;font-weight:600;margin-left:6px">Logged In · ${esc(opts.loginAuthMode || 'credentials')}</span>` : ''}${opts.popupCheckEnabled ? ` <span class="pill info" style="font-size:11px;font-weight:600;margin-left:6px">Link Popup Check</span>` : ''}${src.archiveName ? ` <span class="pill" style="font-size:11px;font-weight:600;margin-left:6px">${esc(src.archiveName)}</span>` : ''}</div>
        <div class="sub">${esc(model.id)} · ${esc(fmtDate(model.createdAt))}${
          model.completedAt ? ' → ' + esc(fmtDate(model.completedAt)) : ''
        }</div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${statusPill(model.status)}
        <a class="btn" href="${esc(src.backHref)}">${esc(src.backLabel)}</a>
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
          ${model.totals.skip > 0 ? `<span style="color:var(--muted)"><b>${model.totals.skip}</b> skipped</span>` : ''}
          <span class="dotsep"></span>
          <span><b>${flowShots}</b> screenshots</span>
          ${
            hasVisualTotals
              ? `<span class="dotsep"></span>` +
                (visualTotals.matches > 0 ? `<span style="color:var(--ok)"><b>${visualTotals.matches}</b> visual pass</span>` : '') +
                (visualTotals.mismatches > 0 ? `<span style="color:var(--bad);display:inline-flex;align-items:center;gap:5px"><span class="vdot"></span><b>${visualTotals.mismatches}</b> visual fail</span>` : '') +
                (visualTotals.created > 0 ? `<span style="color:#1d4ed8"><b>${visualTotals.created}</b> baseline${visualTotals.created === 1 ? '' : 's'} created</span>` : '') +
                (visualTotals.errors > 0 ? `<span style="color:var(--warn)"><b>${visualTotals.errors}</b> visual error</span>` : '')
              : ''
          }
          <span class="dotsep"></span>
          <span><b>${model.totals.durationMs ? fmtDuration(model.totals.durationMs) : '—'}</b> run time</span>
        </div>
        <div class="cfg">${esc(configLine || 'no run options were recorded')}${
          model.sessionTimestamp ? ` · screenshots/${esc(model.sessionTimestamp)}` : ''
        }</div>
      </div>
    </div>

    ${model.executions.length ? (() => { const olderRuns = buildOlderRunMap(model, src); return model.executions.map((e, i) => executionCard(e, i, src, olderRuns.get(e.id))).join(''); })() : '<div class="card"><div class="empty">This session has no executions.</div></div>'}

    <div class="foot">Generated from the session store and the screenshots folder · Freebuff Visa Automation</div>
  </div>
  <div class="bl-modal vu-hidden" id="baseline-modal" role="dialog" aria-modal="true" aria-labelledby="bl-modal-title">
    <div class="bl-dialog">
      <div class="bl-head">
        <div style="min-width:0;flex:1 1 280px">
          <div class="bl-title" id="bl-modal-title">Reference baseline image</div>
          <div class="bl-sub" id="bl-modal-sub"></div>
        </div>
        <div class="bl-controls">
          <div class="bl-tabs" role="tablist" aria-label="Comparison view mode">
            <button type="button" class="bl-tab active" data-bl-mode="baseline" role="tab" aria-selected="true">Baseline</button>
            <button type="button" class="bl-tab" data-bl-mode="side" role="tab" aria-selected="false">Side-by-side</button>
            <button type="button" class="bl-tab vu-hidden" data-bl-mode="diff" role="tab" aria-selected="false">Diff</button>
          </div>
          <button type="button" class="bl-toggle-regions vu-hidden" id="bl-toggle-regions" title="Toggle highlighted error section boxes">
            <span class="bl-reg-dot"></span> <span id="bl-reg-btn-text">Sections</span>
          </button>
          <a class="btn" id="bl-modal-open" href="#" target="_blank" rel="noopener noreferrer" style="padding:5px 10px;font-size:12px">Open PNG ↗</a>
          <button type="button" class="bl-close" id="bl-modal-close" aria-label="Close baseline preview">×</button>
        </div>
      </div>
      <div class="bl-regions-bar vu-hidden" id="bl-regions-bar"></div>
      <div class="bl-body">
        <div class="bl-grid" id="bl-modal-grid"></div>
      </div>
    </div>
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

    // Prevent clicks/keys inside the inline Update baselines widget from toggling <details>.
    function setConfirmState(wrap, open) {
      const trigger = wrap.querySelector('[data-vu-trigger]');
      const prompt = wrap.querySelector('[data-vu-confirm-box]');
      const confirmBtn = wrap.querySelector('[data-vu-confirm]');
      const cancelBtn = wrap.querySelector('[data-vu-cancel]');
      const errEl = wrap.querySelector('[data-vu-error]');
      if (trigger) trigger.classList.toggle('vu-hidden', open);
      if (prompt) prompt.classList.toggle('vu-hidden', !open);
      if (confirmBtn) confirmBtn.classList.toggle('vu-hidden', !open);
      if (cancelBtn) cancelBtn.classList.toggle('vu-hidden', !open);
      if (open && errEl) {
        errEl.textContent = '';
        errEl.classList.add('vu-hidden');
      }
    }

    document.addEventListener('keydown', (event) => {
      const wrap = event.target && event.target.closest ? event.target.closest('[data-vu-wrap]') : null;
      if (!wrap) return;
      if (event.key === ' ' || event.key === 'Enter') {
        const btn = event.target.closest('button');
        if (btn) {
          event.preventDefault();
          event.stopPropagation();
          btn.click();
        }
      } else if (event.key === 'Escape') {
        setConfirmState(wrap, false);
      }
    });

    document.addEventListener('click', async (event) => {
      const wrap = event.target && event.target.closest ? event.target.closest('[data-vu-wrap]') : null;
      if (!wrap) return;
      event.preventDefault();
      event.stopPropagation();

      if (event.target.closest('[data-vu-trigger]')) {
        setConfirmState(wrap, true);
        return;
      }
      if (event.target.closest('[data-vu-cancel]')) {
        setConfirmState(wrap, false);
        return;
      }
      const confirmBtn = event.target.closest('[data-vu-confirm]');
      if (!confirmBtn || confirmBtn.disabled) return;

      const cancelBtn = wrap.querySelector('[data-vu-cancel]');
      const errEl = wrap.querySelector('[data-vu-error]');
      const executionId = wrap.getAttribute('data-exec-id') || '';
      const archiveName = wrap.getAttribute('data-archive') || '';
      const origLabel = confirmBtn.textContent;
      confirmBtn.disabled = true;
      if (cancelBtn) cancelBtn.disabled = true;
      confirmBtn.textContent = 'Updating…';

      try {
        const payload = archiveName ? { executionId, archiveName } : { executionId };
        const res = await fetch('/api/visual-baselines/apply', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Could not update baselines.');
        }
        const n = Number(data.updatedCount) || 0;
        const done = document.createElement('span');
        done.className = 'vu-done';
        done.textContent = '✓ Updated ' + n + ' baseline' + (n === 1 ? '' : 's');
        done.title = data.isLive
          ? 'Baseline PNGs replaced. Refreshing report…'
          : 'Baseline PNGs in visual-baselines/ replaced. This backup archive keeps its original snapshot.';
        wrap.replaceChildren(done);

        if (data.isLive) {
          setTimeout(() => location.reload(), 850);
        }
      } catch (err) {
        confirmBtn.disabled = false;
        if (cancelBtn) cancelBtn.disabled = false;
        confirmBtn.textContent = origLabel;
        setConfirmState(wrap, false);
        if (errEl) {
          errEl.textContent = (err && err.message) ? err.message : 'Update failed.';
          errEl.classList.remove('vu-hidden');
        }
      }
    });

    // Baseline reference image preview modal (Baseline / Side-by-side / Diff) with Section Highlights.
    const blModal = document.getElementById('baseline-modal');
    const blTitle = document.getElementById('bl-modal-title');
    const blSub = document.getElementById('bl-modal-sub');
    const blOpen = document.getElementById('bl-modal-open');
    const blClose = document.getElementById('bl-modal-close');
    const blGrid = document.getElementById('bl-modal-grid');
    const blToggleRegions = document.getElementById('bl-toggle-regions');
    const blRegionsBar = document.getElementById('bl-regions-bar');
    let blState = {
      url: '',
      actual: '',
      diff: '',
      name: '',
      note: '',
      mode: 'baseline',
      regions: [],
      showRegions: true,
      imgWidth: 0,
      imgHeight: 0,
      baseWidth: 0,
      baseHeight: 0,
      actWidth: 0,
      actHeight: 0,
      activeRegionId: null,
    };

    function isSafeLocalPath(u) {
      return typeof u === 'string' && u.startsWith('/') && !u.startsWith('//');
    }

    function makeImagePane(label, src, missingText, options = {}) {
      const { regions = [], showRegions = false, imgWidth = 0, imgHeight = 0, activeRegionId = null } = options;
      const pane = document.createElement('div');
      pane.className = 'bl-pane';
      const cap = document.createElement('div');
      cap.className = 'bl-pane-cap';
      const capLabel = document.createElement('span');
      capLabel.textContent = label;
      cap.appendChild(capLabel);
      if (isSafeLocalPath(src)) {
        const link = document.createElement('a');
        link.href = src;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = 'Open full ↗';
        cap.appendChild(link);
      }
      pane.appendChild(cap);

      const box = document.createElement('div');
      box.className = 'bl-pane-img';
      if (!isSafeLocalPath(src)) {
        const empty = document.createElement('div');
        empty.className = 'bl-pane-empty';
        empty.textContent = missingText;
        box.appendChild(empty);
      } else {
        const wrap = document.createElement('div');
        wrap.className = 'bl-img-wrap';
        if (imgWidth > 0 && imgHeight > 0) {
          wrap.setAttribute('data-pane-width', String(imgWidth));
          wrap.setAttribute('data-pane-height', String(imgHeight));
        }

        const img = document.createElement('img');
        img.src = src;
        img.alt = label;
        img.addEventListener('error', () => {
          const empty = document.createElement('div');
          empty.className = 'bl-pane-empty';
          empty.textContent = missingText;
          box.replaceChildren(empty);
        });
        wrap.appendChild(img);

        if (showRegions && regions.length > 0 && imgWidth > 0 && imgHeight > 0) {
          const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          svg.setAttribute('class', 'bl-region-svg-overlay');
          svg.setAttribute('viewBox', '0 0 ' + imgWidth + ' ' + imgHeight);
          svg.setAttribute('preserveAspectRatio', 'none');

          const scale = Math.max(1, imgWidth / 750);
          regions.forEach((r) => {
            // Skip or clip boxes if pane is smaller than padded diff canvas
            if (r.x >= imgWidth || r.y >= imgHeight) return;
            const rx = Math.max(0, r.x);
            const ry = Math.max(0, r.y);
            const rw = Math.max(4, Math.min(imgWidth - rx, r.w));
            const rh = Math.max(4, Math.min(imgHeight - ry, r.h));

            const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
            g.setAttribute('class', 'svg-region-group' + (activeRegionId === r.id ? ' active' : ''));
            g.setAttribute('data-region-id', String(r.id));

            const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
            rect.setAttribute('class', 'svg-region-box');
            rect.setAttribute('x', String(rx));
            rect.setAttribute('y', String(ry));
            rect.setAttribute('width', String(rw));
            rect.setAttribute('height', String(rh));
            rect.setAttribute('rx', String(Math.round(4 * scale)));

            const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
            title.textContent = 'Section #' + r.id + ': ' + r.w + '×' + r.h + ' at (' + r.x + ', ' + r.y + ') · ' + Number(r.changedPixels || 0).toLocaleString('en-US') + ' px (' + r.percent + '%)';
            rect.appendChild(title);
            g.appendChild(rect);

            const badgeG = document.createElementNS('http://www.w3.org/2000/svg', 'g');
            badgeG.setAttribute('class', 'svg-badge-grp');
            const badgeText = '#' + r.id + ' (' + r.percent + '%)';
            const fontSize = Math.round(11 * scale);
            const badgeW = Math.max(Math.round(54 * scale), Math.round(badgeText.length * 7.2 * scale + 10 * scale));
            const badgeH = Math.round(18 * scale);
            const badgeY = Math.max(0, ry - badgeH);

            const badgeRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
            badgeRect.setAttribute('class', 'svg-badge-rect');
            badgeRect.setAttribute('x', String(Math.min(Math.max(0, imgWidth - badgeW), rx)));
            badgeRect.setAttribute('y', String(badgeY));
            badgeRect.setAttribute('width', String(badgeW));
            badgeRect.setAttribute('height', String(badgeH));
            badgeRect.setAttribute('rx', String(Math.round(3 * scale)));

            const badgeTxt = document.createElementNS('http://www.w3.org/2000/svg', 'text');
            badgeTxt.setAttribute('class', 'svg-badge-text');
            badgeTxt.setAttribute('x', String(Math.min(Math.max(0, imgWidth - badgeW), rx) + Math.round(5 * scale)));
            badgeTxt.setAttribute('y', String(badgeY + Math.round(13 * scale)));
            badgeTxt.style.fontSize = fontSize + 'px';
            badgeTxt.textContent = badgeText;

            badgeG.appendChild(badgeRect);
            badgeG.appendChild(badgeTxt);
            g.appendChild(badgeG);

            svg.appendChild(g);
          });

          wrap.appendChild(svg);
        }

        box.appendChild(wrap);
      }
      pane.appendChild(box);
      return pane;
    }

    function focusRegion(regionId) {
      blState.activeRegionId = regionId;
      if (blRegionsBar) {
        blRegionsBar.querySelectorAll('.bl-region-card').forEach((c) => {
          c.classList.toggle('active', c.getAttribute('data-region-id') === String(regionId));
        });
      }
      if (blGrid) {
        blGrid.querySelectorAll('.svg-region-group').forEach((g) => {
          g.classList.toggle('active', g.getAttribute('data-region-id') === String(regionId));
        });
      }
      const reg = blState.regions.find((r) => r.id === regionId);
      if (reg) {
        const paneImgs = blGrid ? blGrid.querySelectorAll('.bl-pane-img') : [];
        paneImgs.forEach((paneImg) => {
          const wrap = paneImg.querySelector('.bl-img-wrap');
          const paneW = Number(wrap && wrap.getAttribute('data-pane-width')) || blState.imgWidth;
          const paneH = Number(wrap && wrap.getAttribute('data-pane-height')) || blState.imgHeight;
          if (wrap && paneW > 0 && paneH > 0 && wrap.clientWidth > 0 && wrap.clientHeight > 0) {
            const scaleX = wrap.clientWidth / paneW;
            const scaleY = wrap.clientHeight / paneH;
            const targetTop = (reg.y * scaleY) - (paneImg.clientHeight / 2) + ((reg.h * scaleY) / 2);
            const targetLeft = (reg.x * scaleX) - (paneImg.clientWidth / 2) + ((reg.w * scaleX) / 2);
            paneImg.scrollTo({
              top: Math.max(0, targetTop),
              left: Math.max(0, targetLeft),
              behavior: 'smooth',
            });
          }
        });
      }
    }

    function renderBaselineModal() {
      if (!blModal || !blGrid) return;
      const diffTab = blModal.querySelector('[data-bl-mode="diff"]');
      if (diffTab) diffTab.classList.toggle('vu-hidden', !isSafeLocalPath(blState.diff));
      const baseTab = blModal.querySelector('[data-bl-mode="baseline"]');
      if (baseTab) baseTab.classList.toggle('vu-hidden', !isSafeLocalPath(blState.url));
      if (blState.mode === 'baseline' && !isSafeLocalPath(blState.url) && isSafeLocalPath(blState.diff)) {
        blState.mode = 'diff';
      }
      blModal.querySelectorAll('[data-bl-mode]').forEach((tab) => {
        const active = tab.getAttribute('data-bl-mode') === blState.mode;
        tab.classList.toggle('active', active);
        tab.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      if (blTitle) blTitle.textContent = blState.name ? 'Comparison baseline — ' + blState.name : 'Reference baseline image';
      if (blSub) blSub.textContent = blState.note || '';
      if (blOpen) {
        const activeHref = blState.mode === 'diff' && isSafeLocalPath(blState.diff)
          ? blState.diff
          : (isSafeLocalPath(blState.url) ? blState.url : blState.actual);
        blOpen.href = isSafeLocalPath(activeHref) ? activeHref : '#';
      }

      const hasRegions = Array.isArray(blState.regions) && blState.regions.length > 0;
      if (blToggleRegions) {
        blToggleRegions.classList.toggle('vu-hidden', !hasRegions);
        blToggleRegions.classList.toggle('active', blState.showRegions);
        const btnText = document.getElementById('bl-reg-btn-text');
        if (btnText) {
          btnText.textContent = hasRegions
            ? (blState.showRegions ? ('Sections (' + blState.regions.length + ')') : 'Show sections')
            : 'Sections';
        }
      }

      if (blRegionsBar) {
        if (hasRegions && blState.showRegions) {
          blRegionsBar.classList.remove('vu-hidden');
          blRegionsBar.replaceChildren();
          const barTitle = document.createElement('span');
          barTitle.className = 'bl-regions-bar-title';
          const barDot = document.createElement('span');
          barDot.className = 'bl-reg-dot';
          barTitle.appendChild(barDot);
          barTitle.appendChild(document.createTextNode(' Error sections (' + blState.regions.length + '):'));
          blRegionsBar.appendChild(barTitle);

          blState.regions.forEach((r) => {
            const rid = Number(r.id) || 0;
            const rw = Number(r.w) || 0;
            const rh = Number(r.h) || 0;
            const rx = Number(r.x) || 0;
            const ry = Number(r.y) || 0;
            const rpx = Number(r.changedPixels || 0).toLocaleString('en-US');
            const rpct = Number(r.percent || 0);

            const card = document.createElement('button');
            card.type = 'button';
            card.className = 'bl-region-card' + (blState.activeRegionId === rid ? ' active' : '');
            card.setAttribute('data-region-id', String(rid));
            card.title = 'Section #' + rid + ': ' + rw + '×' + rh + ' at (' + rx + ', ' + ry + ') · ' + rpx + ' pixels changed (' + rpct + '%)';

            const numSpan = document.createElement('span');
            numSpan.className = 'rc-num';
            numSpan.textContent = '#' + rid;

            const dimsSpan = document.createElement('span');
            dimsSpan.className = 'rc-dims';
            dimsSpan.textContent = rw + '×' + rh;

            const pxSpan = document.createElement('span');
            pxSpan.className = 'rc-px';
            pxSpan.textContent = rpx + ' px (' + rpct + '%)';

            const locSpan = document.createElement('span');
            locSpan.className = 'rc-locate';
            locSpan.textContent = 'Focus ↗';

            card.appendChild(numSpan);
            card.appendChild(dimsSpan);
            card.appendChild(pxSpan);
            card.appendChild(locSpan);
            blRegionsBar.appendChild(card);
          });
        } else {
          blRegionsBar.classList.add('vu-hidden');
          blRegionsBar.replaceChildren();
        }
      }

      const diffOpts = {
        regions: blState.regions,
        showRegions: blState.showRegions,
        imgWidth: blState.imgWidth,
        imgHeight: blState.imgHeight,
        activeRegionId: blState.activeRegionId,
      };
      const baseOpts = {
        ...diffOpts,
        imgWidth: blState.baseWidth || blState.imgWidth,
        imgHeight: blState.baseHeight || blState.imgHeight,
      };
      const actOpts = {
        ...diffOpts,
        imgWidth: blState.actWidth || blState.imgWidth,
        imgHeight: blState.actHeight || blState.imgHeight,
      };

      blGrid.className = 'bl-grid' + (blState.mode === 'side' ? ' two' : '');
      if (blState.mode === 'side') {
        blGrid.replaceChildren(
          makeImagePane('Baseline (reference)', blState.url, 'Baseline PNG could not be loaded.', baseOpts),
          makeImagePane('Captured screenshot (this run)', blState.actual, 'Captured screenshot file is not stored on disk for this run.', actOpts)
        );
      } else if (blState.mode === 'diff' && isSafeLocalPath(blState.diff)) {
        blGrid.replaceChildren(
          makeImagePane('Visual diff (highlighted changes)', blState.diff, 'Visual diff PNG could not be loaded.', diffOpts)
        );
      } else {
        blGrid.replaceChildren(
          makeImagePane('Baseline (reference)', blState.url, 'Baseline PNG could not be loaded.', baseOpts)
        );
      }
    }

    function closeBaselineModal() {
      if (blModal) blModal.classList.add('vu-hidden');
      blState.activeRegionId = null;
    }

    function openBaselineForButton(openBtn, opts = {}) {
      if (!openBtn || !blModal) return;
      const url = openBtn.getAttribute('data-bl-url') || '';
      const actual = openBtn.getAttribute('data-bl-actual') || '';
      const diffUrl = openBtn.getAttribute('data-bl-diff') || '';
      if (!isSafeLocalPath(url) && !isSafeLocalPath(diffUrl) && !isSafeLocalPath(actual)) return;
      let parsedRegions = [];
      try {
        const rawRegions = openBtn.getAttribute('data-bl-regions');
        if (rawRegions) parsedRegions = JSON.parse(rawRegions);
      } catch {}
      const dims = (openBtn.getAttribute('data-bl-dims') || '').split('x').map(Number);
      const baseDims = (openBtn.getAttribute('data-bl-base-dims') || '').split('x').map(Number);
      const actDims = (openBtn.getAttribute('data-bl-act-dims') || '').split('x').map(Number);

      const mode = opts.initialMode || (parsedRegions.length > 0 && isSafeLocalPath(diffUrl) ? 'diff' : (isSafeLocalPath(url) ? 'baseline' : 'diff'));
      blState = {
        url,
        actual,
        diff: diffUrl,
        name: openBtn.getAttribute('data-bl-name') || '',
        note: openBtn.getAttribute('data-bl-note') || '',
        mode,
        regions: Array.isArray(parsedRegions) ? parsedRegions : [],
        showRegions: true,
        imgWidth: dims[0] || 0,
        imgHeight: dims[1] || 0,
        baseWidth: baseDims[0] || dims[0] || 0,
        baseHeight: baseDims[1] || dims[1] || 0,
        actWidth: actDims[0] || dims[0] || 0,
        actHeight: actDims[1] || dims[1] || 0,
        activeRegionId: opts.focusRegionId || null,
      };
      renderBaselineModal();
      blModal.classList.remove('vu-hidden');
      if (blState.activeRegionId != null) {
        setTimeout(() => focusRegion(blState.activeRegionId), 80);
      }
    }

    document.addEventListener('click', (event) => {
      const openBtn = event.target && event.target.closest ? event.target.closest('[data-bl-open]') : null;
      if (openBtn && blModal) {
        openBaselineForButton(openBtn);
        return;
      }
      const regionChip = event.target && event.target.closest ? event.target.closest('.region-chip') : null;
      if (regionChip && blModal) {
        const stepEl = regionChip.closest('.step') || regionChip.closest('.exec');
        const btn = stepEl ? stepEl.querySelector('[data-bl-open]') : null;
        if (btn) {
          const regionId = Number(regionChip.getAttribute('data-region-id')) || 1;
          openBaselineForButton(btn, { initialMode: 'diff', focusRegionId: regionId });
          return;
        }
      }
      const modeBtn = event.target && event.target.closest ? event.target.closest('[data-bl-mode]') : null;
      if (modeBtn && blModal && !blModal.classList.contains('vu-hidden')) {
        blState.mode = modeBtn.getAttribute('data-bl-mode') || 'baseline';
        renderBaselineModal();
        return;
      }
      const toggleRegBtn = event.target && event.target.closest ? event.target.closest('#bl-toggle-regions') : null;
      if (toggleRegBtn && blModal && !blModal.classList.contains('vu-hidden')) {
        blState.showRegions = !blState.showRegions;
        renderBaselineModal();
        return;
      }
      const regionCard = event.target && event.target.closest ? event.target.closest('.bl-region-card') : null;
      if (regionCard && blModal && !blModal.classList.contains('vu-hidden')) {
        const rid = Number(regionCard.getAttribute('data-region-id'));
        if (rid) focusRegion(rid);
        return;
      }
      const svgGroup = event.target && event.target.closest ? event.target.closest('.svg-region-group') : null;
      if (svgGroup && blModal && !blModal.classList.contains('vu-hidden')) {
        const rid = Number(svgGroup.getAttribute('data-region-id'));
        if (rid) focusRegion(rid);
        return;
      }
      if (event.target === blModal || (blClose && event.target.closest && event.target.closest('#bl-modal-close'))) {
        closeBaselineModal();
      }
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && blModal && !blModal.classList.contains('vu-hidden')) {
        closeBaselineModal();
      }
    });
  })();
</script>
</body></html>`;
}

/**
 * Render the all-dates Report Hub page using the exact same layout, date filter strip,
 * table columns, pills, "Full report ↗", and "Open report" actions as the main dashboard.
 */
function renderHubHtml(source = null, options = {}) {
  const src = normalizeSource(source);
  const hub = getHub({ source: src, limit: null });
  const initialDate = String(options.date || '').trim();
  const pageTitle = src.archiveName
    ? `Test Automation Report — ${src.archiveName}`
    : 'Test Automation Report';
  const payload = {
    sessions: hub.recent || [],
    reportUpdatedAt: hub.reportUpdatedAt || new Date().toISOString(),
    sessionUrlBase: src.sessionUrlBase,
    archiveName: src.archiveName,
    initialDate,
  };

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(pageTitle)}</title>
  <link rel="stylesheet" href="/style.css" />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css" />
  <style>
    :root { --accent: #2563eb; }
    body.hub-standalone {
      margin: 0;
      padding: 20px 24px 40px;
      background: #f5f7fb;
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      color: #0f172a;
    }
    .hub-shell {
      max-width: 1460px;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .hub-topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 10px;
      padding: 2px 2px 4px;
    }
    .hub-brand {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .hub-brand h1 {
      margin: 0;
      font-size: 18px;
      font-weight: 800;
      color: #0f172a;
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }
    .hub-archive-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 3px 10px;
      border-radius: 999px;
      background: #eef2ff;
      border: 1px solid #c7d2fe;
      color: #3730a3;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11.5px;
      font-weight: 600;
    }
    .hub-card-wrap {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      padding: 18px 20px;
      box-shadow: 0 1px 3px rgba(15, 23, 42, .04);
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .hub-err-link {
      text-decoration: none;
    }
    .hub-err-link:hover {
      text-decoration: underline;
    }
    /* Ensure standalone readability even if /style.css is opened offline */
    .date-tabs-wrapper { display: flex; align-items: center; gap: 10px; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 10px 14px; box-shadow: 0 1px 2px rgba(15, 23, 42, .05); flex-wrap: nowrap; width: 100%; box-sizing: border-box; }
    .report-sessions-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-top: 4px; }
    .report-sessions-head h3 { margin: 0; font-size: 14px; font-weight: 800; color: #1e293b; }
    .report-sessions-head .muted { font-size: 12px; color: #64748b; }
    .btn-table-report { text-decoration: none; }
    .hub-back-link {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 12px;
      border-radius: 8px;
      border: 1px solid #e2e8f0;
      background: #ffffff;
      color: #334155;
      font-size: 12.5px;
      font-weight: 600;
      text-decoration: none;
      transition: all .15s ease;
    }
    .hub-back-link:hover {
      border-color: #2563eb;
      color: #2563eb;
      background: #eff6ff;
    }
  </style>
</head>
<body class="hub-standalone">
  <div class="hub-shell">
    <div class="hub-topbar">
      <div class="hub-brand">
        <h1><i class="fas fa-vial" style="color: #2563eb;"></i> Test Automation Report</h1>
        ${src.archiveName ? `<span class="hub-archive-pill"><i class="fas fa-box-archive"></i> ${esc(src.archiveName)}</span>` : ''}
      </div>
      <div style="display: flex; align-items: center; gap: 8px;">
        <a class="hub-back-link" href="/"><i class="fas fa-arrow-left"></i> Back to dashboard</a>
      </div>
    </div>

    <div class="hub-card-wrap">
      <div class="report-hub">
        <div class="date-tabs-wrapper" id="reportDateTabs">
          <div class="date-tabs-header-label"><i class="far fa-calendar-alt"></i> Date Reports</div>
          <div class="date-search-box">
            <label for="reportDatePicker"><i class="fas fa-search"></i> Search:</label>
            <input type="date" id="reportDatePicker" class="date-picker-input" title="Select a date to filter the sessions below" />
            <button type="button" id="clearReportDateBtn" class="clear-date-btn" title="Clear the date filter"><i class="fas fa-times"></i></button>
          </div>
          <div class="date-tabs-divider"></div>
          <button type="button" class="tab-scroll-btn" id="tabScrollLeft" title="Scroll left" style="display:none"><i class="fas fa-chevron-left"></i></button>
          <div class="date-tabs-container" id="dateTabsContainer"></div>
          <button type="button" class="tab-scroll-btn" id="tabScrollRight" title="Scroll right" style="display:none"><i class="fas fa-chevron-right"></i></button>
        </div>

        <div class="report-sessions-head">
          <h3><i class="fas fa-clock-rotate-left"></i> Execution sessions <span class="report-filter-hint" id="reportFilterHint"></span></h3>
          <span class="muted" id="reportUpdatedAt"></span>
        </div>

        <div class="report-sessions" id="reportSessions">
          <div class="report-session-empty"><i class="fas fa-circle-notch fa-spin"></i> Loading sessions…</div>
        </div>
      </div>
    </div>
  </div>

  <script>
    (function () {
      const DATA = ${safeInlineJson(payload)};
      const allSessions = Array.isArray(DATA.sessions) ? DATA.sessions : [];
      const sessionUrlBase = DATA.sessionUrlBase || '/reports/session';

      function escapeHtml(str) {
        const s = str == null ? '' : String(str);
        return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
      }

      function safeHttpUrl(url) {
        const s = String(url || '').trim();
        return /^https?:\\/\\//i.test(s) ? s : '';
      }

      function safeRelPath(p) {
        const s = String(p || '').trim();
        return s.startsWith('/') && !s.startsWith('//') ? s : '';
      }

      function fmtDur(ms) {
        const s = Math.max(0, Math.round((Number(ms) || 0) / 1000));
        if (s < 60) return s + 's';
        const m = Math.floor(s / 60);
        return m + 'm ' + String(s % 60).padStart(2, '0') + 's';
      }

      function envPill(icon, label) {
        if (!label) return '';
        return '<span class="rs-env-pill"><i class="' + icon + '"></i> ' + escapeHtml(label) + '</span>';
      }

      function scriptTitle(script) {
        return String(script || '')
          .replace(/\\.spec\\.ts$/, '')
          .replace(/[-_]/g, ' ')
          .replace(/\\b\\w/g, function (c) { return c.toUpperCase(); });
      }

      function localDateKey(value) {
        const d = new Date(value);
        if (Number.isNaN(d.getTime())) return '';
        const p = function (n) { return String(n).padStart(2, '0'); };
        return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
      }

      function dateTabLabel(key) {
        const parts = String(key || '').split('-').map(Number);
        if (parts.length !== 3 || parts.some(function (n) { return !n; })) return key;
        const dt = new Date(parts[0], parts[1] - 1, parts[2]);
        const now = new Date();
        const yesterday = new Date(now);
        yesterday.setDate(now.getDate() - 1);
        const month = dt.toLocaleString('en-US', { month: 'short' });
        if (key === localDateKey(now)) return 'Today (' + month + ' ' + parts[2] + ')';
        if (key === localDateKey(yesterday)) return 'Yesterday (' + month + ' ' + parts[2] + ')';
        return month + ' ' + parts[2] + ', ' + parts[0];
      }

      function renderReportSession(s) {
        const when = s.createdAt ? new Date(s.createdAt).toLocaleString() : '';
        const sessionHref = sessionUrlBase + '/' + encodeURIComponent(s.id);
        const rows = (Array.isArray(s.scripts) ? s.scripts : []).map(function (r) {
          const state = String(r.status || '').toUpperCase();
          const stateClass = /PASS|COMPLETED/.test(state) ? 'ok' : /FAIL|ERROR/.test(state) ? 'bad' : '';
          const execHref = sessionHref + '#exec-' + encodeURIComponent(r.executionId);
          const payUrl = safeHttpUrl(r.paymentUrl);
          const shotUrl = safeRelPath(r.shot);
          const testCount = Number(r.tests) || 0;
          const passCount = Number(r.pass) || 0;
          const failCount = Number(r.fail) || 0;
          const shotCount = Number(r.screenshots) || 0;

          const visualMismatchCount = Number(r.visualMismatches) || 0;
          const visualDotHtml = visualMismatchCount > 0
            ? '<a class="rs-visual-dot" href="' + execHref + '" target="session-report-' + escapeHtml(s.id) + '" rel="noopener noreferrer" title="' + escapeHtml(visualMismatchCount + ' screenshot' + (visualMismatchCount === 1 ? '' : 's') + ' failed visual comparison — click to inspect') + '" aria-label="' + escapeHtml(visualMismatchCount + ' screenshot comparison failure' + (visualMismatchCount === 1 ? '' : 's')) + '"><span>' + visualMismatchCount + '</span></a>'
            : '';
          const popupState = String(r.popupCheckStatus || 'SKIPPED').toUpperCase();
          const popupBadgeHtml = r.popupCheckEnabled
            ? '<span class="rs-state ' + (popupState === 'PASS' ? 'ok' : popupState === 'FAIL' ? 'bad' : '') + '" title="' + escapeHtml(r.popupCheckReason || 'Link credential popup check') + '"><i class="fas fa-shield-halved"></i> Link Popup: ' + escapeHtml(popupState) + '</span>'
            : '';

          return '<tr class="rs-row">' +
            '<td class="rs-script">' +
              '<strong>' + escapeHtml(scriptTitle(r.script)) + '</strong>' +
              '<div class="rs-file">' + escapeHtml(r.script) + '</div>' +
              '<div class="rs-tests">' +
                '<span class="rs-pill info"><i class="fas fa-list-check"></i> ' + testCount + ' Test' + (testCount === 1 ? '' : 's') +
                  (passCount ? ' · <span class="rs-inline-ok">✓ ' + passCount + ' passed</span>' : '') +
                  (failCount ? ' · <span class="rs-inline-bad">✗ ' + failCount + ' failed</span>' : '') +
                '</span>' +
              '</div>' +
            '</td>' +
            '<td class="rs-env"><div class="rs-env-stack">' +
              (envPill('fas fa-desktop', r.device) || envPill('fas fa-desktop', 'Desktop')) +
              (envPill('fab fa-chrome', r.browser) || envPill('fab fa-chrome', 'Chromium')) +
            '</div></td>' +
            '<td>' + (Array.isArray(r.sectionsRun) && r.sectionsRun.length
              ? (function () {
                  var statusMap = new Map((Array.isArray(r.sectionStatuses) ? r.sectionStatuses : []).map(function (s) { return [String(s.section || '').toLowerCase(), s]; }));
                  return r.sectionsRun.map(function (sec) { return sectionChipHtml(sec, statusMap); }).join(' ');
                })()
              : '<span class="rs-dash">—</span>') + '</td>' +
            '<td><span class="rs-state-wrap"><span class="rs-state ' + stateClass + '">' + (stateClass === 'ok' ? '✓' : stateClass === 'bad' ? '✗' : '•') + ' ' + escapeHtml(state || 'UNKNOWN') + '</span>' + visualDotHtml + popupBadgeHtml + '</span></td>' +
            '<td><span class="rs-attempt">Attempt #' + escapeHtml(r.attempts || 1) + '</span></td>' +
            '<td class="rs-pay">' + (payUrl
              ? '<a href="' + escapeHtml(payUrl) + '" target="_blank" rel="noopener noreferrer" title="' + escapeHtml(payUrl) + '"><i class="fas fa-link"></i> ' + escapeHtml(payUrl.replace(/^https?:\\/\\//, '')) + '</a>'
              : '<span class="rs-dash">—</span>') + '</td>' +
            '<td class="rs-shots">' + (r.statusOnly
              ? '<span class="rs-dash">—</span>'
              : shotUrl
                ? '<a class="rs-shot-link" href="' + escapeHtml(shotUrl) + '" target="_blank" rel="noopener noreferrer" title="Open the ' + escapeHtml(r.shotKind || 'screenshot') + ' screenshot"><i class="fas fa-image"></i> ' + escapeHtml(r.shotKind || 'Screenshot') + '</a>'
                : '<span class="rs-shots"><i class="fas fa-image"></i> ' + shotCount + ' capture' + (shotCount === 1 ? '' : 's') + '</span>') + '</td>' +
            '<td class="rs-dur">' + (r.durationMs ? fmtDur(r.durationMs) : '—') + '</td>' +
            '<td class="rs-err">' + (r.error
              ? '<a class="rs-err-badge hub-err-link" href="' + execHref + '" target="session-report-' + escapeHtml(s.id) + '" rel="noopener noreferrer">View error</a>'
              : '—') + '</td>' +
            '<td class="rs-chev">' +
              '<a class="btn-table btn-table-report" href="' + execHref + '" target="session-report-' + escapeHtml(s.id) + '" rel="noopener noreferrer" title="Open this script&#39;s section in the session report (reuses one tab)">' +
                '<i class="fas fa-file-lines"></i> Open report' +
              '</a>' +
            '</td>' +
          '</tr>';
        }).join('');

        const titlePrefix = /^(RUNNING|QUEUED|PENDING|PAUSED)$/.test(String(s.status || '').toUpperCase())
          ? 'Live Execution Session'
          : 'Execution Session';

        return '<div class="rs-card">' +
          '<div class="rs-card-head">' +
            '<div class="rs-card-title"><i class="fas fa-layer-group"></i> ' + titlePrefix + ' #' + escapeHtml(s.runNumber != null ? s.runNumber : '—') + '</div>' +
            '<div class="rs-card-meta">' +
              '<span><i class="far fa-clock"></i> ' + escapeHtml(when) + '</span>' +
              '<span><i class="fas fa-list-ul"></i> Total Executions: ' + escapeHtml(s.tests) + '</span>' +
              '<span>Status: <b>' + escapeHtml(s.status || 'UNKNOWN') + '</b></span>' +
              '<a class="rs-open" href="' + sessionHref + '" target="_blank" rel="noopener noreferrer">Full report ↗</a>' +
            '</div>' +
          '</div>' +
          '<div class="rs-table-wrap">' +
            '<table class="rs-table">' +
              '<thead><tr>' +
                '<th>Test Script</th><th>Environment</th><th>Sections</th><th>Status</th><th>Attempts</th>' +
                '<th>URL</th><th>Screenshot</th><th>Duration</th><th>Error details</th><th>Report</th>' +
              '</tr></thead>' +
              '<tbody>' + (rows || '<tr><td colspan="10" class="muted">No executions in this session.</td></tr>') + '</tbody>' +
            '</table>' +
          '</div>' +
        '</div>';
      }

      const sessionDates = Array.from(new Set(allSessions.map(function (s) {
        return localDateKey(s.createdAt || s.completedAt);
      }).filter(Boolean))).sort().reverse();

      const updatedEl = document.getElementById('reportUpdatedAt');
      if (updatedEl && DATA.reportUpdatedAt) {
        updatedEl.textContent = 'archive updated ' + new Date(DATA.reportUpdatedAt).toLocaleString();
      }

      function updateTabScrollButtons() {
        const container = document.getElementById('dateTabsContainer');
        if (!container) return;
        const hasOverflow = container.scrollWidth > container.clientWidth + 2;
        const left = document.getElementById('tabScrollLeft');
        const right = document.getElementById('tabScrollRight');
        if (left) left.style.display = hasOverflow ? 'flex' : 'none';
        if (right) right.style.display = hasOverflow ? 'flex' : 'none';
      }

      function renderForDate(dateKey) {
        const activeDate = dateKey || sessionDates[0] || '';
        const container = document.getElementById('dateTabsContainer');
        if (container) {
          container.innerHTML = sessionDates.map(function (key) {
            return '<button type="button" class="date-tab' + (key === activeDate ? ' active' : '') + '" data-date-key="' + escapeHtml(key) + '"><i class="far fa-calendar-check"></i> ' + escapeHtml(dateTabLabel(key)) + '</button>';
          }).join('');
          container.querySelectorAll('.date-tab').forEach(function (btn) {
            btn.addEventListener('click', function () { renderForDate(btn.dataset.dateKey); });
          });
          const activeBtn = container.querySelector('.date-tab.active');
          if (activeBtn) activeBtn.scrollIntoView({ block: 'nearest', inline: 'center' });
          updateTabScrollButtons();
        }

        const picker = document.getElementById('reportDatePicker');
        const clearBtn = document.getElementById('clearReportDateBtn');
        const hint = document.getElementById('reportFilterHint');
        const list = document.getElementById('reportSessions');

        if (picker && picker.value !== activeDate) picker.value = activeDate;
        if (clearBtn) clearBtn.classList.toggle('is-visible', !!activeDate);

        const filtered = activeDate
          ? allSessions.filter(function (s) { return localDateKey(s.createdAt || s.completedAt) === activeDate; })
          : allSessions;

        if (hint) {
          hint.textContent = activeDate
            ? filtered.length + ' session' + (filtered.length === 1 ? '' : 's') + ' on ' + activeDate
            : '';
        }

        if (!list) return;
        if (!filtered.length) {
          list.innerHTML = activeDate
            ? '<div class="report-session-empty">No sessions recorded on ' + escapeHtml(activeDate) + '.</div>'
            : '<div class="report-session-empty">No sessions recorded in this archive.</div>';
          return;
        }
        list.innerHTML = filtered.map(renderReportSession).join('');
      }

      const pickerEl = document.getElementById('reportDatePicker');
      if (pickerEl) {
        pickerEl.addEventListener('change', function () {
          renderForDate(pickerEl.value || '');
        });
      }
      const clearBtnEl = document.getElementById('clearReportDateBtn');
      if (clearBtnEl) {
        clearBtnEl.addEventListener('click', function () {
          if (pickerEl) pickerEl.value = '';
          renderForDate('');
        });
      }
      const leftBtn = document.getElementById('tabScrollLeft');
      if (leftBtn) {
        leftBtn.addEventListener('click', function () {
          const c = document.getElementById('dateTabsContainer');
          if (c) c.scrollBy({ left: -220, behavior: 'smooth' });
        });
      }
      const rightBtn = document.getElementById('tabScrollRight');
      if (rightBtn) {
        rightBtn.addEventListener('click', function () {
          const c = document.getElementById('dateTabsContainer');
          if (c) c.scrollBy({ left: 220, behavior: 'smooth' });
        });
      }
      window.addEventListener('resize', updateTabScrollButtons);

      const urlDate = new URLSearchParams(window.location.search).get('date') || DATA.initialDate || '';
      renderForDate(urlDate);
    })();
  </script>
</body>
</html>`;
}

module.exports = {
  createStoreAdapter,
  getHub,
  getExecution,
  prettyScript,
  buildSessionModel,
  renderSessionHtml,
  renderHubHtml,
  stageLabel,
  buildExecutionModel,
  diskCaptures,
  invalidateScanCache,
};
