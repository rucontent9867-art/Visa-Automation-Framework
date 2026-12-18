/**
 * api.js
 *
 * REST API routes for the test automation runner frontend.
 */

const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const os = require('os');
const store = require('../services/sessionStore');
const {
  enqueueSession,
  cancelExecution,
  stopSession,
  registerSseClient,
  getSystemMemoryStatus,
} = require('../services/executionQueue');
const { REPORT_PATH } = require('../services/htmlReportGenerator');
const sectionDetector = require('../services/sectionDetector');
const sectionPolicy = require('../services/sectionPolicy');
const reportViewer = require('../services/reportViewerService');
const loginConfigService = require('../services/loginConfigService');
const STATUS_VERIFICATIONS_PATH = path.resolve(process.cwd(), 'tests', 'status-verifications.json');
const {
  getScriptStatuses,
} = require('../services/scriptStatusService');

function bodyObject(req) {
  return req && req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
}

function loginReadinessSkipReason(cfg, testScript) {
  const mode = cfg && cfg.authMode;
  if (mode === 'storageState') {
    return `No saved session is configured for ${testScript}. Open Login Settings and save a session for this website.`;
  }
  if (mode === 'credentials') {
    return `Shared email and password are not complete for ${testScript}. Open Login Settings and save both.`;
  }
  if (mode === 'cookies') {
    return `No cookies are configured for ${testScript}. Open Login Settings and add cookies.`;
  }
  return `Login settings are not ready for ${testScript}.`;
}

function withPortalReadiness(config) {
  if (!config) return config;
  let loginSupported = {};
  let specMap = {};
  try {
    const scan = sectionDetector.scanAllSections();
    loginSupported = scan.loginSupported || {};
    specMap = scan.specMap || {};
  } catch {}
  const details = (config.storageStateSummary && Array.isArray(config.storageStateSummary.savedPortalStateDetails))
    ? config.storageStateSummary.savedPortalStateDetails
    : [];
  const portalReadiness = Object.keys(loginSupported)
    .filter((file) => loginSupported[file])
    .map((file) => {
      const specKey = loginConfigService.normalizeSpecKey(file);
      const saved = details.find((d) => d.key === specKey) || null;
      const tests = specMap[file] || [];
      return {
        specKey,
        file,
        title: tests.length && tests[0].title ? tests[0].title : specKey,
        ready: loginConfigService.isPortalReadyForMode(config, specKey, config.authMode),
        hasPerPortalState: Boolean(saved),
        savedAt: saved ? saved.updatedAt : null,
      };
    });
  return { ...config, portalReadiness };
}

/**
 * Why a specific (spec × browser × device) target has nothing runnable.
 * Incompatibility is section-specific: a Firefox/Android target can still run
 * Application Flow even though Contact Us is Chromium Desktop only.
 */
function describeTargetSkip({ testScript, browser, device, resolved, requestedSections }) {
  const specSections = sectionPolicy.getSectionsForSpec(testScript);
  const requested = sectionPolicy.normalizeList(requestedSections);
  const requestedLower = new Set(requested.map(sectionPolicy.toLower));
  const present = requestedLower.size > 0
    ? specSections.filter((section) => requestedLower.has(sectionPolicy.toLower(section)))
    : specSections;

  if (present.length === 0) {
    const wanted = requested.length > 0 ? requested.join(', ') : 'selected';
    return `No ${wanted} test block in this spec — nothing to run`;
  }

  const enabledLower = new Set(resolved.effectiveEnabled.map(sectionPolicy.toLower));
  const reasons = Array.from(new Set(
    present
      .filter((section) => !enabledLower.has(sectionPolicy.toLower(section)))
      .map((section) => sectionPolicy.describeIncompatibility(section, browser, device))
      .filter(Boolean)
  ));

  if (reasons.length > 0) return reasons.join(' ');
  return `No ${resolved.effectiveEnabled.join(', ') || 'selected'} test block in this spec — nothing to run`;
}

// ── Health-check helpers ── the dashboard polls this route, so the expensive/static parts
// (resolving Playwright, reading CPUs and total RAM) are cached instead of recomputed per call.
let playwrightAvailabilityCache = null;
let osFactsCache = null;
const OS_FACTS_TTL_MS = 10_000;

function isPlaywrightAvailable() {
  if (playwrightAvailabilityCache !== null) return playwrightAvailabilityCache;
  let available = false;
  try {
    require.resolve('@playwright/test');
    available = true;
  } catch (e) {
    try {
      require.resolve('playwright-core');
      available = true;
    } catch (e2) {}
  }
  playwrightAvailabilityCache = available;
  return available;
}

function getBrowserInstallStatus() {
  let chromiumInstalled = false;
  let firefoxInstalled = false;
  let webkitInstalled = false;

  const checkBrowserPath = (browserObj, localName) => {
    try {
      if (browserObj && browserObj.executablePath() && fs.existsSync(browserObj.executablePath())) {
        return true;
      }
    } catch (e) {}
    try {
      const localBrowsers = path.join(process.cwd(), 'node_modules', 'playwright-core', '.local-browsers');
      if (fs.existsSync(localBrowsers)) {
        const matches = fs.readdirSync(localBrowsers).filter(d => d.startsWith(localName));
        if (matches.length > 0) return true;
      }
    } catch (e) {}
    try {
      const cachePath = process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(os.homedir(), '.cache', 'ms-playwright');
      if (fs.existsSync(cachePath)) {
        const matches = fs.readdirSync(cachePath).filter(d => d.startsWith(localName) || d.includes(localName));
        if (matches.length > 0) return true;
      }
    } catch (e) {}
    return false;
  };

  try {
    const { chromium, firefox, webkit } = require('playwright-core');
    chromiumInstalled = checkBrowserPath(chromium, 'chromium');
    firefoxInstalled = checkBrowserPath(firefox, 'firefox');
    webkitInstalled = checkBrowserPath(webkit, 'webkit');
  } catch (e) {}

  return { chromiumInstalled, firefoxInstalled, webkitInstalled };
}

function getMissingBrowserNames(browserNames) {
  const names = Array.isArray(browserNames) ? browserNames : [];
  const status = getBrowserInstallStatus();
  const missing = [];
  if (names.includes('Chromium') && !status.chromiumInstalled) missing.push('Chromium');
  if (names.includes('Firefox') && !status.firefoxInstalled) missing.push('Firefox');
  if (names.includes('WebKit') && !status.webkitInstalled) missing.push('WebKit');
  return missing;
}

function browserNotInstalledResponse(missing) {
  const installCmd = missing.map((b) => b.toLowerCase()).join(' ');
  return {
    success: false,
    code: 'BROWSER_NOT_INSTALLED',
    error: `${missing.join(' and ')} engine is not installed. Install it with: npx playwright install ${installCmd}`,
    missingBrowsers: missing,
  };
}

function readOsFacts() {
  const now = Date.now();
  if (osFactsCache && now - osFactsCache.at < OS_FACTS_TTL_MS) {
    // Free memory changes quickly, so only the total/core count are reused.
    return { ...osFactsCache.value, freeMemMB: Math.round(os.freemem() / (1024 * 1024)) };
  }
  const cpus = os.cpus();
  const value = {
    totalMemMB: Math.round(os.totalmem() / (1024 * 1024)),
    freeMemMB: Math.round(os.freemem() / (1024 * 1024)),
    cpuCores: cpus && cpus.length ? cpus.length : 1,
  };
  osFactsCache = { at: now, value };
  return { ...value };
}

// ── GET /api/health-check ── lightweight system health check
router.get('/health-check', (req, res) => {
  try {
    const { totalMemMB, freeMemMB, cpuCores } = readOsFacts();
    const playwrightAvailable = isPlaywrightAvailable();

    // Check installed browser binaries (instant path check, no launch)
    const { chromiumInstalled, firefoxInstalled, webkitInstalled } = getBrowserInstallStatus();

    const isLowMemory = freeMemMB < 600;
    const isLinux = process.platform === 'linux';

    // Check unpacked reCAPTCHA solver extension used by Desktop Chromium
    const captchaExtensionInstalled = fs.existsSync(
      path.join(process.cwd(), 'extensions', 'free-ai-recaptcha', 'manifest.json')
    );

    // Check visual baseline diff dependencies (pixelmatch + pngjs)
    let visualCompareAvailable = false;
    try {
      require.resolve('pixelmatch');
      require.resolve('pngjs');
      visualCompareAvailable = true;
    } catch (e) {
      visualCompareAvailable = false;
    }

    // Count available spec files
    let specCount = 0;
    try {
      const specDir = path.join(process.cwd(), 'tests', 'spec');
      if (fs.existsSync(specDir)) {
        specCount = fs.readdirSync(specDir).filter((f) => /\.(spec|test)\.(ts|js)$/i.test(f)).length;
      }
    } catch (e) {}

    // Basic store readability check
    let storeReadable = false;
    try {
      store.getAllData();
      storeReadable = true;
    } catch (e) {
      storeReadable = false;
    }

    res.json({
      apiReachable: true,
      port: Number(process.env.PORT) || 3000,
      appTitle: process.env.APP_TITLE || 'VisaCent Test Automation',
      playwrightAvailable,
      chromiumInstalled,
      firefoxInstalled,
      webkitInstalled,
      captchaExtensionInstalled,
      visualCompareAvailable,
      specCount,
      browserVerificationMode: 'executable_path_only',
      osPlatform: process.platform,
      osNote: isLinux
        ? 'Browser paths verified. Host environment must supply required OS shared libraries.'
        : 'Browser paths verified.',
      totalMemMB,
      freeMemMB,
      cpuCores,
      isLowMemory,
      storeReadable,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({
      apiReachable: false,
      error: err.message,
    });
  }
});

// ── GET /api/system-status ── return RAM metrics and safety limit
router.get('/system-status', (req, res) => {
  try {
    const requestedBatch = req.query.batch ? parseInt(req.query.batch, 10) : 5;
    const status = getSystemMemoryStatus(requestedBatch);
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/tests ── list available test files + detected sections
function normalizePortalHost(value) {
  let s = String(value || '').trim().toLowerCase();
  if (!s) return '';
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/^\/\//, '');
  s = s.split(/[/?#]/)[0];
  s = s.replace(/^www\./, '').replace(/:\d+$/, '');
  if (!s || !/^[a-z0-9.-]+$/.test(s)) return '';
  return s;
}

let _specDomainsCache = { signature: '', domains: {} };

/**
 * Portal host(s) for every spec file, used by the dashboard "Import from URL" popup.
 * Reads the PORTAL / BASE_URL style constant from each spec; falls back to the portal
 * baseUrl in tests/status-verifications.json, then to the first non-example URL in the file.
 */
function getSpecDomainsMap(testsDir, files) {
  const signature = files.map((f) => {
    try {
      return `${f}:${fs.statSync(path.join(testsDir, f)).mtimeMs}`;
    } catch {
      return `${f}:0`;
    }
  }).join('|') + `|status:${(() => {
    try { return fs.statSync(STATUS_VERIFICATIONS_PATH).mtimeMs; } catch { return 0; }
  })()}`;
  if (_specDomainsCache.signature === signature) return _specDomainsCache.domains;

  let statusPortals = {};
  try {
    const parsed = JSON.parse(fs.readFileSync(STATUS_VERIFICATIONS_PATH, 'utf8'));
    if (parsed && parsed.portals && typeof parsed.portals === 'object') statusPortals = parsed.portals;
  } catch {
    statusPortals = {};
  }

  const declarationRe = /\b(?:const|let|var)\s+[A-Za-z0-9_$]*(?:PORTAL|BASE_URL|BASEURL|ORIGIN|DOMAIN|SITE_URL|ROOT_URL)[A-Za-z0-9_$]*\s*(?::\s*[^=]+)?=\s*['"`](https?:\/\/[^'"`\s]+)['"`]/gi;
  const anyUrlRe = /https?:\/\/[^\s'"`<>)]+/gi;
  const domains = {};
  for (const file of files) {
    const found = [];
    const add = (value) => {
      const host = normalizePortalHost(value);
      if (host && !found.includes(host)) found.push(host);
    };
    let content = '';
    try {
      content = fs.readFileSync(path.join(testsDir, file), 'utf8');
    } catch {
      content = '';
    }
    for (const m of content.matchAll(declarationRe)) add(m[1]);
    if (found.length === 0) {
      const slug = file.replace(/\.(spec|test)\.(ts|js)$/i, '');
      const entry = statusPortals[slug];
      if (entry && typeof entry.baseUrl === 'string') add(entry.baseUrl);
    }
    if (found.length === 0) {
      for (const m of content.matchAll(anyUrlRe)) {
        const host = normalizePortalHost(m[0]);
        if (!host || host === 'example.com' || host.endsWith('.example.com') || host === 'localhost') continue;
        add(host);
        break;
      }
    }
    domains[file] = found;
  }
  _specDomainsCache = { signature, domains };
  return domains;
}

router.get('/tests', (req, res) => {
  try {
    const testDirRel = process.env.TEST_DIR || './tests/spec';
    const testsDir = path.resolve(process.cwd(), testDirRel);
    if (!fs.existsSync(testsDir)) {
      return res.json({ tests: [], sections: [], specMap: {}, totalTests: 0, domains: {} });
    }
    const files = fs.readdirSync(testsDir)
      .filter((f) => f.endsWith('.spec.ts') || f.endsWith('.spec.js'));
    const sectionData = sectionDetector.scanAllSections();
    res.json({
      tests: files,
      sections: sectionData.sections,
      specMap: sectionData.specMap,
      loginSupported: sectionData.loginSupported || {},
      loginConfig: withPortalReadiness(loginConfigService.getPublicConfig()),
      totalTests: sectionData.totalTests,
      // Portal host(s) per spec file, for the "Import from URL" popup.
      domains: getSpecDomainsMap(testsDir, files),
      // Per-section traffic-light status: pass | stale | fail | not-run
      statuses: getScriptStatuses(sectionData.specMap),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/sections ── get auto-identified sections across all specs
router.get('/sections', (req, res) => {
  try {
    const data = sectionDetector.scanAllSections();
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/sessions ── list all sessions + their executions
router.get('/sessions', (req, res) => {
  try {
    const sessions = store.getAllSessions();
    const result = sessions.map((s) => ({
      ...s,
      executions: store.getExecutionsForSession(s.id),
    }));
    res.json({ sessions: result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/sessions/:id ── single session
router.get('/sessions/:id', (req, res) => {
  try {
    const session = store.getSession(req.params.id);
    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }
    const executions = store.getExecutionsForSession(session.id);
    res.json({ session: { ...session, executions } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/run ── start a new execution session
router.post('/run', (req, res) => {
  try {
    const { testFiles, browsers, devices, retries = 0, headless = true, batchSize = 5, targets, timeouts, disabledSections, enabledSections, contactUsEnabled = false, testOnLogin = false, popupCheckEnabled = false } = bodyObject(req);
    // Basic input validation
    if (testFiles !== undefined && (!Array.isArray(testFiles) || !testFiles.every((f) => typeof f === 'string'))) {
      return res.status(400).json({ error: 'testFiles must be an array of strings' });
    }
    if (browsers !== undefined && (!Array.isArray(browsers) || !browsers.every((b) => typeof b === 'string'))) {
      return res.status(400).json({ error: 'browsers must be an array of strings' });
    }
    if (devices !== undefined && (!Array.isArray(devices) || !devices.every((d) => typeof d === 'string'))) {
      return res.status(400).json({ error: 'devices must be an array of strings' });
    }
    if (targets !== undefined && !Array.isArray(targets)) {
      return res.status(400).json({ error: 'targets must be an array' });
    }
    if (typeof retries !== 'number' || !Number.isFinite(retries) || retries < 0 || retries > 10) {
      return res.status(400).json({ error: 'retries must be a number between 0 and 10' });
    }
    if (typeof batchSize !== 'number' || !Number.isFinite(batchSize) || batchSize < 1 || batchSize > 50) {
      return res.status(400).json({ error: 'batchSize must be a number between 1 and 50' });
    }
    const skipped = [];
    const skippedTargets = [];
    const requestedSectionNames = sectionPolicy.normalizeList(enabledSections);

    // A run must name at least one section. Legacy callers that omit the field keep the
    // old "all detected sections" behaviour.
    if (enabledSections !== undefined && requestedSectionNames.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Select at least one section.',
      });
    }

    // Build the exact (spec × browser × device) targets first, then resolve the effective
    // sections for each target's own browser+device. Application Flow runs everywhere;
    // Contact Us / Watch Page only on Chromium Desktop. If a target's effective selection is
    // empty, it is skipped with a reason — never replaced by a different section.
    const requestedTargets = Array.isArray(targets) && targets.length > 0
      ? targets
      : (Array.isArray(testFiles) ? testFiles : []).flatMap((file) =>
          (Array.isArray(devices) ? devices : []).flatMap((device) =>
            (Array.isArray(browsers) ? browsers : []).map((browser) => ({
              testScript: file,
              browser,
              device,
            }))
          )
        );

    const requestedBrowserNames = Array.from(new Set(requestedTargets.map((t) => t && t.browser).filter(Boolean)));
    const missingBrowsers = getMissingBrowserNames(requestedBrowserNames);
    if (missingBrowsers.length > 0) {
      return res.status(400).json(browserNotInstalledResponse(missingBrowsers));
    }

    const scanAll = sectionDetector.scanAllSections();
    const knownSpecs = new Set(Object.keys(scanAll.specMap || {}));
    const loginSupportedMap = scanAll.loginSupported || {};
    const useLoginMode = !!testOnLogin;
    const loginPublicCfg = useLoginMode ? loginConfigService.getPublicConfig() : null;
    if (useLoginMode && !loginPublicCfg.configured) {
      return res.status(400).json({
        success: false,
        code: 'LOGIN_NOT_CONFIGURED',
        error: 'Login settings are not configured yet. Open Login Settings to enter your shared email and password, saved session, or cookies.',
      });
    }

    const invalidTarget = requestedTargets.some((target) =>
      !target
      || typeof target.testScript !== 'string'
      || /[\\/]/.test(target.testScript)
      || !knownSpecs.has(target.testScript)
      || typeof target.browser !== 'string'
      || typeof target.device !== 'string'
    );
    if (invalidTarget) {
      return res.status(400).json({ error: 'Each target must identify an available spec, browser, and device.' });
    }

    if (requestedTargets.length === 0) {
      if (!Array.isArray(testFiles) || testFiles.length === 0) {
        return res.status(400).json({ error: 'At least one testFile is required' });
      }
      if (!Array.isArray(browsers) || browsers.length === 0) {
        return res.status(400).json({ error: 'At least one browser is required' });
      }
      if (!Array.isArray(devices) || devices.length === 0) {
        return res.status(400).json({ error: 'At least one device is required' });
      }
    }

    // Section-level skip reasons for the current selection, e.g. selecting Contact Us with
    // Firefox and Desktop returns "Chromium is not selected." instead of silently dropping it.
    const targetBrowsers = Array.isArray(browsers) && browsers.length > 0
      ? browsers
      : Array.from(new Set(requestedTargets.map((t) => t.browser)));
    const targetDevices = Array.isArray(devices) && devices.length > 0
      ? devices
      : Array.from(new Set(requestedTargets.map((t) => t.device)));
    const sectionSkips = requestedSectionNames.length > 0
      ? sectionPolicy.buildCompatibilityReport({
          sections: requestedSectionNames,
          browsers: targetBrowsers,
          devices: targetDevices,
        })
          .filter((info) => !info.compatible)
          .map((info) => ({ section: info.name, reason: info.reason }))
      : [];

    const allowedTargets = [];
    for (const target of requestedTargets) {
      const resolved = sectionPolicy.resolveSections({
        specFile: target.testScript,
        device: target.device,
        browser: target.browser,
        enabledSections,
        disabledSections,
      });
      const specSections = sectionPolicy.getSectionsForSpec(target.testScript);
      const hasRequestedSection = requestedSectionNames.length === 0
        ? specSections.length > 0
        : specSections.some((section) =>
            requestedSectionNames.some((reqSec) => sectionPolicy.toLower(reqSec) === sectionPolicy.toLower(section))
          );
      const enabledLower = new Set(resolved.effectiveEnabled.map(sectionPolicy.toLower));
      const runnable = resolved.effectiveEnabled.length > 0
        && specSections.some((section) => enabledLower.has(sectionPolicy.toLower(section)));

      if (!runnable) {
        // Specs that have zero blocks for the selected sections are simply omitted — never
        // queued or saved as SKIPPED executions in the live session or HTML/Excel reports.
        if (!hasRequestedSection) {
          continue;
        }
        const reason = describeTargetSkip({
          testScript: target.testScript,
          browser: target.browser,
          device: target.device,
          resolved,
          requestedSections: requestedSectionNames,
        });
        const skip = {
          testScript: target.testScript,
          browser: target.browser,
          device: target.device,
          enabledSections: resolved.effectiveEnabled,
          disabledSections: resolved.effectiveDisabled,
          reason,
        };
        skipped.push(skip);
        skippedTargets.push(skip);
        continue;
      }

      if (useLoginMode && !loginSupportedMap[target.testScript]) {
        const skip = {
          testScript: target.testScript,
          browser: target.browser,
          device: target.device,
          enabledSections: resolved.effectiveEnabled,
          disabledSections: resolved.effectiveDisabled,
          reason: 'Login is not set up for this website yet.',
        };
        skipped.push(skip);
        skippedTargets.push(skip);
        continue;
      }

      if (useLoginMode && !loginConfigService.isPortalReadyForMode(loginPublicCfg, target.testScript, loginPublicCfg.authMode)) {
        const skip = {
          testScript: target.testScript,
          browser: target.browser,
          device: target.device,
          enabledSections: resolved.effectiveEnabled,
          disabledSections: resolved.effectiveDisabled,
          reason: loginReadinessSkipReason(loginPublicCfg, target.testScript),
        };
        skipped.push(skip);
        skippedTargets.push(skip);
        continue;
      }

      allowedTargets.push({
        ...target,
        enabledSections: resolved.effectiveEnabled,
        disabledSections: resolved.effectiveDisabled,
      });
    }

    if (allowedTargets.length === 0) {
      const allLoginNotSetUp = useLoginMode
        && skippedTargets.length > 0
        && skippedTargets.every((s) => /login is not set up/i.test(String(s.reason || '')));
      const allLoginNotReady = useLoginMode
        && skippedTargets.length > 0
        && skippedTargets.every((s) => /login settings|no saved session|shared email and password|no cookies are configured/i.test(String(s.reason || '')));
      return res.status(409).json({
        success: false,
        error: allLoginNotSetUp
          ? 'None of the selected websites have a login step set up yet.'
          : allLoginNotReady
            ? 'None of the selected websites have login settings ready. Open Login Settings to add the missing login data.'
            : 'No compatible tests available for the selected browser and platform configuration.',
        skipped,
        skippedTargets,
        sectionSkips,
      });
    }

    const session = enqueueSession({
      targets: allowedTargets,
      skippedTargets,
      testFiles: Array.from(new Set(allowedTargets.map((t) => t.testScript))),
      browsers: Array.from(new Set(allowedTargets.map((t) => t.browser))),
      devices: Array.from(new Set(allowedTargets.map((t) => t.device))),
      retries,
      headless,
      batchSize,
      timeouts,
      disabledSections,
      enabledSections,
      contactUsEnabled: !!contactUsEnabled,
      testOnLogin: useLoginMode,
      loginAuthMode: useLoginMode ? loginPublicCfg.authMode : '',
      popupCheckEnabled: !!popupCheckEnabled,
    });

    res.json({
      success: true,
      sessionId: session.id,
      runNumber: session.runNumber,
      totalExecutions: session.executionIds.length,
      testOnLogin: useLoginMode,
      loginAuthMode: useLoginMode ? loginPublicCfg.authMode : '',
      popupCheckEnabled: !!popupCheckEnabled,
      skipped,
      skippedTargets,
      sectionSkips,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/compatibility ── which sections can run on the selected browsers/devices
router.post('/compatibility', (req, res) => {
  try {
    const { browsers, devices, sections } = bodyObject(req);
    const names = sectionPolicy.normalizeList(sections);
    if (names.length === 0) {
      return res.json({ success: true, sections: [], sectionSkips: [] });
    }
    const report = sectionPolicy.buildCompatibilityReport({
      sections: names,
      browsers,
      devices,
    });
    res.json({
      success: true,
      sections: report,
      sectionSkips: report.filter((info) => !info.compatible).map((info) => ({
        section: info.name,
        reason: info.reason,
      })),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/run-failed ── rerun all failed test cases from a session or latest failed session
router.post('/run-failed', (req, res) => {
  try {
    const body = bodyObject(req);
    const { sessionId, retries, headless, batchSize, timeouts } = body;
    let targetSessionId = sessionId;

    // If no specific sessionId passed, search backwards for the latest session containing failed executions
    if (!targetSessionId) {
      const sessions = store.getAllSessions();
      for (let i = sessions.length - 1; i >= 0; i--) {
        const s = sessions[i];
        const execs = store.getExecutionsForSession(s.id);
        if (execs.some((e) => e.status === 'FAIL')) {
          targetSessionId = s.id;
          break;
        }
      }
    }

    if (!targetSessionId) {
      return res.status(400).json({ error: 'No test sessions found with failed test cases' });
    }

    const sourceSession = store.getSession(targetSessionId);
    if (!sourceSession) {
      return res.status(404).json({ error: 'Session not found' });
    }

    const allExecs = store.getExecutionsForSession(targetSessionId);
    const failedExecs = allExecs.filter((e) => e.status === 'FAIL');

    if (failedExecs.length === 0) {
      return res.status(400).json({ error: 'No failed test cases found in this session' });
    }

    const sessionTargets = failedExecs.map((e) => ({
      testScript: e.testScript,
      browser: e.browser,
      device: e.device,
    }));

    const targets = Array.isArray(body.targets) && body.targets.length > 0
      ? body.targets
      : sessionTargets;
    if (body.targets !== undefined && !Array.isArray(body.targets)) {
      return res.status(400).json({ error: 'targets must be an array' });
    }
    const rerunBrowserNames = Array.from(new Set(targets.map((t) => t && t.browser).filter(Boolean)));
    const rerunMissingBrowsers = getMissingBrowserNames(rerunBrowserNames);
    if (rerunMissingBrowsers.length > 0) {
      return res.status(400).json(browserNotInstalledResponse(rerunMissingBrowsers));
    }

    const rerunScan = sectionDetector.scanAllSections();
    const knownSpecs = new Set(Object.keys(rerunScan.specMap || {}));
    const rerunLoginSupported = rerunScan.loginSupported || {};
    const invalidTarget = targets.some((target) =>
      !target
      || typeof target.testScript !== 'string'
      || /[\\/]/.test(target.testScript)
      || !knownSpecs.has(target.testScript)
      || typeof target.browser !== 'string'
      || typeof target.device !== 'string'
    );
    if (invalidTarget) {
      return res.status(400).json({ error: 'Each target must identify an available spec, browser, and device.' });
    }

    const sessionOptions = sourceSession.options || {};
    // 0 by default: a rerun of a live application flow is never replayed unless asked for.
    const rawRetries = retries !== undefined ? Number(retries) : Number(sessionOptions.retries ?? 0);
    if (retries !== undefined && (!Number.isFinite(rawRetries) || rawRetries < 0 || rawRetries > 10)) {
      return res.status(400).json({ error: 'retries must be a number between 0 and 10' });
    }
    const finalRetries = Number.isFinite(rawRetries) ? Math.min(10, Math.max(0, Math.round(rawRetries))) : 0;
    const finalHeadless = headless !== undefined ? headless : (sessionOptions.headless ?? true);
    const rawBatchSize = batchSize !== undefined ? Number(batchSize) : Number(sessionOptions.batchSize ?? 5);
    if (batchSize !== undefined && (!Number.isFinite(rawBatchSize) || rawBatchSize < 1 || rawBatchSize > 50)) {
      return res.status(400).json({ error: 'batchSize must be a number between 1 and 50' });
    }
    const finalBatchSize = Number.isFinite(rawBatchSize) ? Math.min(50, Math.max(1, Math.round(rawBatchSize))) : 5;
    const finalTimeouts = timeouts !== undefined ? timeouts : (sessionOptions.timeouts || undefined);
    const finalDisabledSections = body.disabledSections !== undefined ? body.disabledSections : (sessionOptions.disabledSections || []);
    if (body.enabledSections !== undefined && sectionPolicy.normalizeList(body.enabledSections).length === 0) {
      return res.status(400).json({ success: false, error: 'Select at least one section.' });
    }
    // Keep undefined for sessions recorded before section selection existed, so the shared
    // policy falls back to "all allowed sections" instead of treating it as an empty selection.
    // Older sessions stored an empty array for that legacy case, so treat it the same way.
    const sessionEnabledSections = Array.isArray(sessionOptions.enabledSections) && sessionOptions.enabledSections.length > 0
      ? sessionOptions.enabledSections
      : undefined;
    const finalEnabledSections = body.enabledSections !== undefined ? body.enabledSections : sessionEnabledSections;
    const finalContactUsEnabled = body.contactUsEnabled !== undefined ? !!body.contactUsEnabled : !!sessionOptions.contactUsEnabled;
    const finalTestOnLogin = body.testOnLogin !== undefined ? !!body.testOnLogin : !!sessionOptions.testOnLogin;
    const finalPopupCheckEnabled = body.popupCheckEnabled !== undefined ? !!body.popupCheckEnabled : !!sessionOptions.popupCheckEnabled;
    const rerunLoginCfg = finalTestOnLogin ? loginConfigService.getPublicConfig() : null;
    if (finalTestOnLogin && !rerunLoginCfg.configured) {
      return res.status(400).json({
        success: false,
        code: 'LOGIN_NOT_CONFIGURED',
        error: 'Login settings are not configured yet. Open Login Settings before rerunning in Logged-In mode.',
      });
    }

    // Resolve each target against its own browser+device's allowed sections (same policy as /api/run).
    const requestedRerunSections = sectionPolicy.normalizeList(finalEnabledSections);
    const runnableTargets = [];
    const skippedTargets = [];
    for (const t of targets) {
      const resolved = sectionPolicy.resolveSections({
        specFile: t.testScript,
        device: t.device,
        browser: t.browser,
        enabledSections: finalEnabledSections,
        disabledSections: finalDisabledSections,
      });
      const specSections = sectionPolicy.getSectionsForSpec(t.testScript);
      const hasRequestedSection = requestedRerunSections.length === 0
        ? specSections.length > 0
        : specSections.some((section) =>
            requestedRerunSections.some((reqSec) => sectionPolicy.toLower(reqSec) === sectionPolicy.toLower(section))
          );
      const allowedLower = new Set(resolved.effectiveEnabled.map(sectionPolicy.toLower));
      const runnable = resolved.effectiveEnabled.length > 0
        && specSections.some((section) => allowedLower.has(sectionPolicy.toLower(section)));

      if (!runnable) {
        if (!hasRequestedSection) continue;
        skippedTargets.push({
          testScript: t.testScript,
          browser: t.browser,
          device: t.device,
          enabledSections: resolved.effectiveEnabled,
          disabledSections: resolved.effectiveDisabled,
          reason: describeTargetSkip({
            testScript: t.testScript,
            browser: t.browser,
            device: t.device,
            resolved,
            requestedSections: finalEnabledSections,
          }),
        });
        continue;
      }

      if (finalTestOnLogin && !rerunLoginSupported[t.testScript]) {
        skippedTargets.push({
          testScript: t.testScript,
          browser: t.browser,
          device: t.device,
          enabledSections: resolved.effectiveEnabled,
          disabledSections: resolved.effectiveDisabled,
          reason: 'Login is not set up for this website yet.',
        });
        continue;
      }

      if (finalTestOnLogin && !loginConfigService.isPortalReadyForMode(rerunLoginCfg, t.testScript, rerunLoginCfg.authMode)) {
        skippedTargets.push({
          testScript: t.testScript,
          browser: t.browser,
          device: t.device,
          enabledSections: resolved.effectiveEnabled,
          disabledSections: resolved.effectiveDisabled,
          reason: loginReadinessSkipReason(rerunLoginCfg, t.testScript),
        });
        continue;
      }

      runnableTargets.push({
        ...t,
        enabledSections: resolved.effectiveEnabled,
        disabledSections: resolved.effectiveDisabled,
      });
    }

    if (runnableTargets.length === 0) {
      const allLoginNotSetUp = finalTestOnLogin
        && skippedTargets.length > 0
        && skippedTargets.every((s) => /login is not set up/i.test(String(s.reason || '')));
      const allLoginNotReady = finalTestOnLogin
        && skippedTargets.length > 0
        && skippedTargets.every((s) => /login settings|no saved session|shared email and password|no cookies are configured/i.test(String(s.reason || '')));
      return res.status(409).json({
        success: false,
        error: allLoginNotSetUp
          ? 'None of the selected websites have a login step set up yet.'
          : allLoginNotReady
            ? 'None of the selected websites have login settings ready. Open Login Settings to add the missing login data.'
            : 'No compatible tests available for the selected browser and platform configuration.',
        skipped: skippedTargets,
        skippedTargets,
      });
    }

    const session = enqueueSession({
      targets: runnableTargets,
      skippedTargets,
      testFiles: Array.from(new Set(runnableTargets.map((t) => t.testScript))),
      browsers: Array.from(new Set(runnableTargets.map((t) => t.browser))),
      devices: Array.from(new Set(runnableTargets.map((t) => t.device))),
      retries: finalRetries,
      headless: finalHeadless,
      batchSize: finalBatchSize,
      timeouts: finalTimeouts,
      disabledSections: finalDisabledSections,
      enabledSections: finalEnabledSections,
      contactUsEnabled: finalContactUsEnabled,
      testOnLogin: finalTestOnLogin,
      loginAuthMode: finalTestOnLogin ? (rerunLoginCfg.authMode || sessionOptions.loginAuthMode || 'credentials') : '',
      popupCheckEnabled: finalPopupCheckEnabled,
    });

    res.json({
      success: true,
      sessionId: session.id,
      runNumber: session.runNumber,
      totalExecutions: session.executionIds.length,
      failedCount: runnableTargets.length,
      skippedTargets,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/executions/:id/retry ── rerun a single failed execution
router.post('/executions/:id/retry', (req, res) => {
  try {
    const exec = store.getExecution(req.params.id);
    if (!exec) {
      return res.status(404).json({ error: 'Execution not found' });
    }

    const sourceSession = store.getSession(exec.sessionId);
    const sessionOptions = (sourceSession && sourceSession.options) || {};
    // Prefer this execution's own effective sections. Fall back to the session selection,
    // treating an empty legacy list as "all allowed sections".
    const disabledSections = Array.isArray(exec.disabledSections)
      ? exec.disabledSections
      : (sessionOptions.disabledSections || []);
    const enabledSections = Array.isArray(exec.enabledSections) && exec.enabledSections.length > 0
      ? exec.enabledSections
      : (Array.isArray(sessionOptions.enabledSections) && sessionOptions.enabledSections.length > 0
        ? sessionOptions.enabledSections
        : undefined);

    // Resolve this execution against its own device's allowed sections before retrying.
    const retryResolved = sectionPolicy.resolveSections({
      specFile: exec.testScript,
      device: exec.device,
      browser: exec.browser,
      enabledSections,
      disabledSections,
    });
    const retrySections = sectionPolicy.getSectionsForSpec(exec.testScript);
    const retryAllowedLower = new Set(retryResolved.effectiveEnabled.map(sectionPolicy.toLower));
    const retryRunnable = retryResolved.effectiveEnabled.length > 0
      && retrySections.some((section) => retryAllowedLower.has(sectionPolicy.toLower(section)));
    if (!retryRunnable) {
      const reason = describeTargetSkip({
        testScript: exec.testScript,
        browser: exec.browser,
        device: exec.device,
        resolved: retryResolved,
        requestedSections: enabledSections,
      });
      return res.status(409).json({
        success: false,
        error: `No compatible tests available for the selected browser and platform configuration. ${exec.testScript}: ${reason}`,
      });
    }

    const retryMissingBrowsers = getMissingBrowserNames([exec.browser]);
    if (retryMissingBrowsers.length > 0) {
      return res.status(400).json(browserNotInstalledResponse(retryMissingBrowsers));
    }

    const retryTestOnLogin = !!sessionOptions.testOnLogin;
    if (retryTestOnLogin) {
      const retryLoginCfg = loginConfigService.getPublicConfig();
      if (!retryLoginCfg.configured) {
        return res.status(400).json({
          success: false,
          code: 'LOGIN_NOT_CONFIGURED',
          error: 'Login settings are not configured yet. Open Login Settings before retrying in Logged-In mode.',
        });
      }
      if (!sectionDetector.hasPortalLogin(exec.testScript)) {
        return res.status(409).json({
          success: false,
          error: `${exec.testScript}: Login is not set up for this website yet.`,
        });
      }
      if (!loginConfigService.isPortalReadyForMode(retryLoginCfg, exec.testScript, retryLoginCfg.authMode)) {
        return res.status(409).json({
          success: false,
          code: 'LOGIN_NOT_CONFIGURED',
          error: `${exec.testScript}: ${loginReadinessSkipReason(retryLoginCfg, exec.testScript)}`,
        });
      }
    }

    const session = enqueueSession({
      targets: [{
        testScript: exec.testScript,
        browser: exec.browser,
        device: exec.device,
        enabledSections: retryResolved.effectiveEnabled,
        disabledSections: retryResolved.effectiveDisabled,
      }],
      testFiles: [exec.testScript],
      browsers: [exec.browser],
      devices: [exec.device],
      retries: sessionOptions.retries ?? 0,
      headless: sessionOptions.headless ?? true,
      batchSize: 1,
      timeouts: sessionOptions.timeouts,
      disabledSections,
      enabledSections,
      contactUsEnabled: !!sessionOptions.contactUsEnabled,
      testOnLogin: retryTestOnLogin,
      loginAuthMode: retryTestOnLogin ? (sessionOptions.loginAuthMode || loginConfigService.getPublicConfig().authMode || 'credentials') : '',
      popupCheckEnabled: !!sessionOptions.popupCheckEnabled,
    });

    res.json({
      success: true,
      sessionId: session.id,
      runNumber: session.runNumber,
      totalExecutions: 1,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/executions/:id/cancel ── cancel pending execution
router.post('/executions/:id/cancel', (req, res) => {
  try {
    const result = cancelExecution(req.params.id);
    if (!result.success) {
      return res.status(400).json({ error: result.error });
    }
    res.json({ success: true, execution: result.execution });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/sessions/:id/stop ── stop entire session
router.post('/sessions/:id/stop', (req, res) => {
  try {
    const result = stopSession(req.params.id);
    if (!result.success) {
      return res.status(400).json({ error: result.error });
    }
    res.json({ success: true, session: result.session });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/sessions/:id/events ── SSE endpoint for live updates
router.get('/sessions/:id/events', (req, res) => {
  const session = store.getSession(req.params.id);
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  registerSseClient(session.id, res, req);

  // Send initial snapshot
  const executions = store.getExecutionsForSession(session.id);
  res.write(`data: ${JSON.stringify({ type: 'snapshot', session, executions })}\n\n`);
});

// ── GET /api/report ── HTML report metadata / existence check
router.get('/report', (req, res) => {
  const exists = fs.existsSync(REPORT_PATH);
  res.json({
    exists,
    path: exists ? '/reports/execution-report.html' : null,
  });
});

// ── GET /api/report/hub ── dashboard tiles + recent sessions (no report body inline)
router.get('/report/hub', (req, res) => {
  try {
    res.json(reportViewer.getHub({ date: req.query.date }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/report/execution/:sessionId/:executionId ── one row, expanded in place on the dashboard
router.get('/report/execution/:sessionId/:executionId', (req, res) => {
  try {
    const exec = reportViewer.getExecution(req.params.sessionId, req.params.executionId);
    if (!exec) return res.status(404).json({ error: 'Unknown execution' });
    res.json(exec);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/report/session/:id ── one session as JSON (same model the HTML page renders)
router.get('/report/session/:id', (req, res) => {
  try {
    const model = reportViewer.buildSessionModel(req.params.id);
    if (!model) return res.status(404).json({ error: 'Unknown session' });
    res.json(model);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/report/excel ── trigger fresh Excel report build & return path
router.get('/report/excel', async (req, res) => {
  try {
    const { updateExcelReportDisk } = require('../services/excelReportGenerator');
    await updateExcelReportDisk();
    const excelPath = path.join(process.cwd(), 'reports', 'test-reports.xlsx');
    const exists = fs.existsSync(excelPath);
    res.json({
      exists,
      path: exists ? '/reports/test-reports.xlsx' : null,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/settings ── get report & runner settings
router.get('/settings', (req, res) => {
  try {
    res.json({ settings: store.getSettings() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/settings ── update report & runner settings
router.post('/settings', (req, res) => {
  try {
    const { excludeStoppedSessions, hideIncompleteTests, enableScreenshotCapture } = bodyObject(req);
    const updated = store.updateSettings({
      ...(typeof excludeStoppedSessions === 'boolean' ? { excludeStoppedSessions } : {}),
      ...(typeof hideIncompleteTests === 'boolean' ? { hideIncompleteTests } : {}),
      ...(typeof enableScreenshotCapture === 'boolean' ? { enableScreenshotCapture } : {}),
    });
    const { updateReportDisk } = require('../services/htmlReportGenerator');
    updateReportDisk({ immediate: true });
    res.json({ success: true, settings: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/visual-baselines/queue ── queue a one-time baseline update for a mismatched block
// Never starts a test: it records the request; executionQueue applies it on the next run the
// user starts themselves, and only if that block passes with its capture set complete.
router.post('/visual-baselines/queue', (req, res) => {
  try {
    const { executionId, blockTitle } = bodyObject(req);
    if (typeof executionId !== 'string' || !executionId.trim() || typeof blockTitle !== 'string' || !blockTitle.trim()) {
      return res.status(400).json({ error: 'executionId and blockTitle must be non-empty strings' });
    }
    const exec = store.getExecution(executionId.trim());
    if (!exec) return res.status(404).json({ error: 'Execution not found' });
    const request = require('../services/visualBaselineUpdates').queueRequest(exec, { blockTitle: blockTitle.trim() });
    res.json({ success: true, request });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ── POST /api/visual-baselines/apply ── immediately replace all failing baseline PNGs for a complete script
router.post('/visual-baselines/apply', (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const executionId = typeof body.executionId === 'string' ? body.executionId.trim() : '';
    const archiveName = typeof body.archiveName === 'string' ? body.archiveName.trim() : '';

    if (!executionId || executionId.length > 128) {
      return res.status(400).json({ error: 'Valid executionId is required.' });
    }
    if (archiveName && archiveName.length > 128) {
      return res.status(400).json({ error: 'Invalid archive name.' });
    }

    const visualBaselineUpdates = require('../services/visualBaselineUpdates');

    if (archiveName) {
      const backupService = require('../services/backupService');
      const source = backupService.getBackupReportSource(archiveName);
      if (!source || !source.store) {
        return res.status(404).json({ error: 'Backup archive not found.' });
      }
      const exec = source.store.getExecution(executionId);
      if (!exec) {
        return res.status(404).json({ error: 'Execution not found in backup archive.' });
      }
      const outcome = visualBaselineUpdates.applyImmediateForExecution(exec, {
        shotsRoot: source.shotsRoot,
        archiveName,
        mutateExec: false,
      });
      return res.json({
        success: true,
        isLive: false,
        updatedCount: outcome.updatedCount,
        files: outcome.files,
        appliedAt: outcome.appliedAt,
      });
    }

    const exec = store.getExecution(executionId);
    if (!exec) {
      return res.status(404).json({ error: 'Execution not found.' });
    }
    const outcome = visualBaselineUpdates.applyImmediateForExecution(exec, {
      shotsRoot: path.resolve(process.cwd(), 'screenshots'),
      mutateExec: true,
    });
    if (typeof store.saveSync === 'function') {
      store.saveSync();
    } else {
      store.save(0);
    }
    const { updateReportDisk } = require('../services/htmlReportGenerator');
    updateReportDisk({ immediate: true });

    return res.json({
      success: true,
      isLive: true,
      updatedCount: outcome.updatedCount,
      files: outcome.files,
      appliedAt: outcome.appliedAt,
    });
  } catch (err) {
    const status = Number.isInteger(err && err.statusCode) ? err.statusCode : 400;
    return res.status(status).json({ error: (err && err.message) || 'Could not update baselines.' });
  }
});

// ── GET /api/visual-baselines/updates ── queued requests and what happened to recent ones
router.get('/visual-baselines/updates', (req, res) => {
  try {
    res.json({ success: true, ...require('../services/visualBaselineUpdates').list() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/status-verifications ── read the editable status verification data
router.get('/status-verifications', (req, res) => {
  try {
    const content = fs.readFileSync(STATUS_VERIFICATIONS_PATH, 'utf8');
    res.json({ path: 'tests/status-verifications.json', content });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── PUT /api/status-verifications ── validate and save the status verification data
router.put('/status-verifications', (req, res) => {
  const { content } = bodyObject(req);
  if (typeof content !== 'string') {
    return res.status(400).json({ error: 'JSON content must be provided as text.' });
  }

  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch (err) {
    return res.status(400).json({ error: `Invalid JSON: ${err.message}` });
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) ||
      !parsed.portals || typeof parsed.portals !== 'object' || Array.isArray(parsed.portals)) {
    return res.status(400).json({ error: 'The file must be a JSON object containing a "portals" object.' });
  }

  try {
    const fileContent = content.endsWith('\n') ? content : `${content}\n`;
    fs.writeFileSync(STATUS_VERIFICATIONS_PATH, fileContent, 'utf8');
    res.json({ success: true, path: 'tests/status-verifications.json' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/reset ── clear all session history, reports, excel files, and screenshots with optional backup
router.post('/reset', (req, res) => {
  try {
    const { backup = false, backupName = '' } = bodyObject(req);
    const backupService = require('../services/backupService');

    let backupResult = null;
    if (backup === true || backup === 'true') {
      try {
        backupResult = backupService.createBackup({ backupName });
      } catch (backupErr) {
        console.error('[api] Error creating backup before clearing:', backupErr);
        return res.status(500).json({
          error: 'Failed to create backup: ' + backupErr.message,
          backupCreated: false,
        });
      }
    }

    // Completely clear all stored data, reports, excel files, and screenshots
    const clearResult = backupService.clearAllStoredData();

    res.json({
      success: true,
      backupCreated: !!backupResult,
      backup: backupResult,
      clearedDetails: clearResult.clearedDetails,
      message: backupResult
        ? `Backup saved to ${backupResult.folderName} and all stored data, reports, and screenshots were successfully cleared.`
        : 'All report data, Excel files, and screenshots were successfully cleared without backup.',
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/backups ── list all created backups
router.get('/backups', (req, res) => {
  try {
    const backupService = require('../services/backupService');
    const backups = backupService.listBackups();
    res.json({ success: true, backups });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── DELETE /api/backups/:folderName ── delete a single backup archive
router.delete('/backups/:folderName', (req, res) => {
  try {
    const backupService = require('../services/backupService');
    const result = backupService.deleteBackup(req.params.folderName);
    res.json({
      success: true,
      folderName: result.folderName,
      message: `Deleted backup archive ${result.folderName}.`,
    });
  } catch (err) {
    const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 500;
    res.status(status).json({ error: status === 500 ? 'Failed to delete backup archive.' : err.message });
  }
});

// ── DELETE /api/backups ── delete all saved backup archives
router.delete('/backups', (req, res) => {
  try {
    const backupService = require('../services/backupService');
    const result = backupService.deleteAllBackups();
    res.json({
      success: true,
      deletedCount: result.deletedCount,
      deletedFolders: result.deletedFolders,
      message: `Deleted ${result.deletedCount} backup archive${result.deletedCount === 1 ? '' : 's'}.`,
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete backup archives.' });
  }
});

// ── GitHub Version Control & Sync Endpoints ──
const githubService = require('../services/githubService');

router.get('/github/config', (req, res) => {
  try {
    const config = githubService.getConfig();
    // Do not return token in plaintext for security display, or mask it
    const masked = { ...config, token: config.token ? '••••••••••••••••' : '' };
    res.json({ success: true, config: masked });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/github/config', (req, res) => {
  try {
    const { repoUrl, branch, token, authorName, authorEmail } = bodyObject(req);
    const updateData = {
      ...(repoUrl !== undefined ? { repoUrl } : {}),
      ...(branch !== undefined ? { branch } : {}),
      // If token is masked or empty, keep existing unless new token provided
      ...(token && token !== '••••••••••••••••' ? { token } : {}),
      ...(authorName !== undefined ? { authorName } : {}),
      ...(authorEmail !== undefined ? { authorEmail } : {})
    };
    const updated = githubService.saveConfig(updateData);
    res.json({ success: true, config: { ...updated, token: updated.token ? '••••••••••••••••' : '' } });
  } catch (err) {
    const status = /Invalid/i.test(err.message) ? 400 : 500;
    res.status(status).json({ error: err.message });
  }
});

router.get('/github/status', async (req, res) => {
  try {
    const status = await githubService.getStatus();
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/github/check-update', async (req, res) => {
  try {
    const updateInfo = await githubService.checkForUpdates();
    res.json({ success: true, ...updateInfo });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

let permissionCache = { data: null, timestamp: 0 };

router.get('/github/permission', async (req, res) => {
  try {
    const config = githubService.getConfig();
    if (!config.repoUrl) {
      return res.json({ ok: false, error: 'not_configured', message: 'Repository URL not configured.' });
    }

    const forceRefresh = req.query.refresh === 'true' || req.query.refresh === '1';
    const now = Date.now();
    if (!forceRefresh && permissionCache.data && (now - permissionCache.timestamp < 60000)) {
      return res.json(permissionCache.data);
    }

    const { owner, repo } = await githubService.parseGitHubRepoOwnerAndName(config.repoUrl);
    const perm = await githubService.checkUserPermission();
    const canPush = perm.canPush;
    const level = perm.level;
    const username = perm.username || 'user';

    const result = {
      ok: true,
      canPush,
      level,
      username,
      owner,
      repo
    };

    if (!canPush) {
      result.requestUrl = githubService.buildAccessRequestUrl(owner, repo, username);
    }

    permissionCache = { data: result, timestamp: now };
    res.json(result);
  } catch (err) {
    if (err.code === 'invalid_token' || err.message === 'invalid_token') {
      return res.status(401).json({ ok: false, error: 'invalid_token' });
    }
    if (err.code === 'network' || err.message === 'network') {
      return res.status(503).json({ ok: false, error: 'network' });
    }
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/github/push', async (req, res) => {
  try {
    const { commitMessage, targetBranch } = bodyObject(req);
    if (typeof commitMessage !== 'string' || !commitMessage.trim()) {
      return res.status(400).json({ ok: false, error: 'commitMessage is required.' });
    }
    const config = githubService.getConfig();
    const branchToPush = (typeof targetBranch === 'string' && targetBranch.trim()) ? targetBranch.trim() : (config.branch || 'main');

    // If pushing to main or master, check write permissions
    if (branchToPush === 'main' || branchToPush === 'master') {
      try {
        const perm = await githubService.checkUserPermission();
        if (!perm.canPush) {
          const { owner, repo } = await githubService.parseGitHubRepoOwnerAndName(config.repoUrl);
          const requestUrl = githubService.buildAccessRequestUrl(owner, repo, perm.username);
          return res.status(403).json({
            ok: false,
            error: 'no_write_permission',
            message: 'You do not have write permission to push directly to main/master.',
            requestUrl
          });
        }
      } catch (e) {
        if (e.code === 'invalid_token') {
          return res.status(403).json({
            ok: false,
            error: 'no_write_permission',
            message: 'Authentication failed. Please verify your Personal Access Token.'
          });
        }
      }
    }

    const result = await githubService.pushChanges(commitMessage, branchToPush);
    // Invalidate cached status and permission
    permissionCache = { data: null, timestamp: 0 };
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/github/versions', async (req, res) => {
  try {
    const result = await githubService.getRemoteVersions();
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/github/pull', async (req, res) => {
  try {
    const { versionName, ref } = bodyObject(req);
    const target = typeof ref === 'string' && ref.trim()
      ? ref.trim()
      : (typeof versionName === 'string' && versionName.trim() ? versionName.trim() : '');
    if (!target) {
      return res.status(400).json({ ok: false, error: 'versionName or ref is required.' });
    }
    const result = await githubService.pullVersion(target);
    reportViewer.invalidateScanCache();
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/github/commit/:sha', async (req, res) => {
  try {
    const { sha } = req.params;
    if (!/^[0-9a-f]{7,40}$/i.test(sha)) {
      return res.status(400).json({ ok: false, error: 'Invalid commit SHA format. Must be 7 to 40 hex characters.' });
    }
    const diff = await githubService.getCommitDiff(sha);
    res.json(diff);
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/github/rollback', async (req, res) => {
  try {
    const { tag } = bodyObject(req);
    if (!tag || typeof tag !== 'string' || !tag.trim()) {
      return res.status(400).json({ ok: false, error: 'Tag parameter is required for rollback.' });
    }
    const result = await githubService.rollbackToTag(tag);
    reportViewer.invalidateScanCache();
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ═══════════════════════════════════════════════════════════
// AI Auto Script Generator & Multi-AI Provider Routes
// ═══════════════════════════════════════════════════════════
const scriptGeneratorService = require('../services/scriptGeneratorService');
const aiProviderService = require('../services/aiProviderService');

router.get('/generator/status', (req, res) => {
  res.json({ success: true, ...scriptGeneratorService.getStatus() });
});

router.get('/generator/ai-providers', (req, res) => {
  try {
    const config = aiProviderService.getAiConfig();
    res.json({ success: true, ...config });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/generator/ai-providers', (req, res) => {
  try {
    const { providers, activeProviderId } = bodyObject(req);
    if (!Array.isArray(providers)) {
      return res.status(400).json({ success: false, error: 'providers must be an array' });
    }
    const updated = aiProviderService.saveProviders(providers, activeProviderId);
    res.json({ success: true, ...updated });
  } catch (err) {
    const status = /Invalid/i.test(err.message) ? 400 : 500;
    res.status(status).json({ success: false, error: err.message });
  }
});

router.post('/generator/ai-providers/test', async (req, res) => {
  try {
    const { providerId } = bodyObject(req);
    if (!providerId || typeof providerId !== 'string') {
      return res.status(400).json({ success: false, error: 'providerId is required' });
    }
    const result = await aiProviderService.testConnection(providerId);
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/generator/ai-providers/test-all', async (req, res) => {
  try {
    const results = await aiProviderService.testAllConnections();
    res.json({ success: true, results });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/generator/ai-providers/active', (req, res) => {
  try {
    const { providerId } = bodyObject(req);
    if (!providerId || typeof providerId !== 'string') {
      return res.status(400).json({ success: false, error: 'providerId is required' });
    }
    const result = aiProviderService.setActiveProvider(providerId);
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.post('/generator/start', async (req, res) => {
  try {
    const { mode, scriptName, targetUrl, scenario, options, providerId, wait } = bodyObject(req);
    const result = await scriptGeneratorService.startJob({ mode, scriptName, targetUrl, scenario, options, providerId, wait });
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.post('/generator/stop', (req, res) => {
  try {
    const result = scriptGeneratorService.stopJob();
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.get('/generator/guide', (req, res) => {
  try {
    const file = req.query.file || 'SCRIPT_GENERATOR_GUIDE.md';
    const content = scriptGeneratorService.getGuide(file);
    res.json({ success: true, file, content });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/generator/guide', (req, res) => {
  try {
    const { content, file } = bodyObject(req);
    if (typeof content !== 'string') {
      return res.status(400).json({ success: false, error: 'content must be a string' });
    }
    const result = scriptGeneratorService.updateGuide(content, file || 'SCRIPT_GENERATOR_GUIDE.md');
    res.json(result);
  } catch (err) {
    const status = /Invalid/i.test(err.message) ? 400 : 500;
    res.status(status).json({ success: false, error: err.message });
  }
});

router.get('/generator/specs', (req, res) => {
  try {
    const specs = scriptGeneratorService.getExistingSpecs();
    res.json({ success: true, specs });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/generator/portal-knowledge', (req, res) => {
  try {
    const knowledge = scriptGeneratorService.getPortalKnowledge();
    res.json({ success: true, ...knowledge });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/generator/spec-content', (req, res) => {
  try {
    const { scriptName } = req.query;
    const content = scriptGeneratorService.loadSpecContent(scriptName);
    res.json({ success: true, content });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.post('/generator/save-script', (req, res) => {
  try {
    const { scriptName, code } = bodyObject(req);
    const result = scriptGeneratorService.saveScript(scriptName, code);
    reportViewer.invalidateScanCache();
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// SSE Streaming for live generator logs & checkpoints
router.get('/generator/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  scriptGeneratorService.sseClients.add(res);

  // Send initial connected event
  res.write(`event: connected\ndata: ${JSON.stringify({ message: 'Connected to generator stream', status: scriptGeneratorService.getStatus() })}\n\n`);

  req.on('close', () => {
    scriptGeneratorService.sseClients.delete(res);
  });
});

// ── Logged-In Mode ("Test on Login") Settings API ──
router.get('/login-config', (req, res) => {
  try {
    res.json({ success: true, config: withPortalReadiness(loginConfigService.getPublicConfig()) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/login-config', (req, res) => {
  try {
    const config = withPortalReadiness(loginConfigService.saveConfig(bodyObject(req)));
    res.json({ success: true, config });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.delete('/login-config/storage-state/:specKey', (req, res) => {
  try {
    const config = withPortalReadiness(loginConfigService.deleteSavedPortalStorageState(req.params.specKey));
    res.json({ success: true, config });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

module.exports = router;

