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
const {
  getScriptStatuses,
  getApplicationAttemptCounts,
  MAX_APPLICATION_ATTEMPTS,
} = require('../services/scriptStatusService');

// ── GET /api/health-check ── lightweight system health check
router.get('/health-check', (req, res) => {
  try {
    const totalMemMB = Math.round(os.totalmem() / (1024 * 1024));
    const freeMemMB = Math.round(os.freemem() / (1024 * 1024));
    const cpus = os.cpus();
    const cpuCores = cpus && cpus.length ? cpus.length : 1;

    // Check Playwright package availability
    let playwrightAvailable = false;
    try {
      require.resolve('@playwright/test');
      playwrightAvailable = true;
    } catch (e) {
      try {
        require.resolve('playwright-core');
        playwrightAvailable = true;
      } catch (e2) {}
    }

    // Check installed browser binaries (instant path check, no launch)
    let chromiumInstalled = false;
    let firefoxInstalled = false;
    let webkitInstalled = false;

    const checkBrowserPath = (browserObj, localName) => {
      try {
        if (browserObj && browserObj.executablePath() && fs.existsSync(browserObj.executablePath())) {
          return true;
        }
      } catch (e) {}
      // Fallback check in local .local-browsers folder
      try {
        const localBrowsers = path.join(process.cwd(), 'node_modules', 'playwright-core', '.local-browsers');
        if (fs.existsSync(localBrowsers)) {
          const matches = fs.readdirSync(localBrowsers).filter(d => d.startsWith(localName));
          if (matches.length > 0) return true;
        }
      } catch (e) {}
      // Fallback check in default Playwright cache (~/.cache/ms-playwright)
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

    const isLowMemory = freeMemMB < 600;
    const isLinux = process.platform === 'linux';

    res.json({
      apiReachable: true,
      appTitle: process.env.APP_TITLE || 'Playwright Test Automation',
      playwrightAvailable,
      chromiumInstalled,
      firefoxInstalled,
      webkitInstalled,
      browserVerificationMode: 'executable_path_only',
      osPlatform: process.platform,
      osNote: isLinux
        ? 'Browser paths verified. Host environment must supply required OS shared libraries.'
        : 'Browser paths verified.',
      totalMemMB,
      freeMemMB,
      cpuCores,
      isLowMemory,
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
router.get('/tests', (req, res) => {
  try {
    const testDirRel = process.env.TEST_DIR || './tests/spec';
    const testsDir = path.resolve(process.cwd(), testDirRel);
    if (!fs.existsSync(testsDir)) {
      return res.json({ tests: [], sections: [], specMap: {}, totalTests: 0 });
    }
    const files = fs.readdirSync(testsDir)
      .filter((f) => f.endsWith('.spec.ts') || f.endsWith('.spec.js'));
    const sectionData = sectionDetector.scanAllSections();
    res.json({
      tests: files,
      sections: sectionData.sections,
      specMap: sectionData.specMap,
      totalTests: sectionData.totalTests,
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
    const { testFiles, browsers, devices, retries = 1, headless = true, batchSize = 5, targets, timeouts, disabledSections, enabledSections, contactUsEnabled = false } = req.body;
    let filesToRun = testFiles;

    // Live-site protection: an Application Flow run creates a real application (Register click).
    // Allow MAX_APPLICATION_ATTEMPTS per spec, then park it instead of re-applying forever.
    const disabledList = Array.isArray(disabledSections) ? disabledSections : (disabledSections ? [disabledSections] : []);
    const enabledList = Array.isArray(enabledSections) ? enabledSections : (enabledSections ? [enabledSections] : []);
    const appFlowDisabled = disabledList.some((s) => /application\s*flow/i.test(String(s)));
    const willRunApplicationFlow =
      !appFlowDisabled && (enabledList.length === 0 || enabledList.some((s) => /application\s*flow/i.test(String(s))));

    const skipped = [];

    if (willRunApplicationFlow && Array.isArray(filesToRun) && filesToRun.length > 0) {
      const attempts = getApplicationAttemptCounts();
      const allowed = filesToRun.filter((file) => {
        if ((attempts[file] || 0) >= MAX_APPLICATION_ATTEMPTS) {
          skipped.push({
            testScript: file,
            reason: `Application attempt cap reached (${MAX_APPLICATION_ATTEMPTS} applications already created)`,
          });
          return false;
        }
        return true;
      });
      if (skipped.length > 0) {
        console.warn('[api/run] Skipping capped specs:', skipped.map((s) => s.testScript).join(', '));
      }
      if (allowed.length === 0) {
        return res.status(409).json({
          success: false,
          error: `Application attempt cap reached (${MAX_APPLICATION_ATTEMPTS}) for all requested specs`,
          skipped,
        });
      }
      filesToRun = allowed;
    }

    if (Array.isArray(targets) && targets.length > 0) {
      const allowedTargets = targets;
      const session = enqueueSession({
        targets: allowedTargets,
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
      });

      return res.json({
        success: true,
        sessionId: session.id,
        runNumber: session.runNumber,
        totalExecutions: session.executionIds.length,
      });
    }

    if (!Array.isArray(filesToRun) || filesToRun.length === 0) {
      return res.status(400).json({ error: 'At least one testFile is required' });
    }
    if (!Array.isArray(browsers) || browsers.length === 0) {
      return res.status(400).json({ error: 'At least one browser is required' });
    }
    if (!Array.isArray(devices) || devices.length === 0) {
      return res.status(400).json({ error: 'At least one device is required' });
    }

    const session = enqueueSession({
      testFiles: filesToRun,
      browsers,
      devices,
      retries,
      headless,
      batchSize,
      timeouts,
      disabledSections,
      enabledSections,
      contactUsEnabled: !!contactUsEnabled,
    });

    res.json({
      success: true,
      sessionId: session.id,
      runNumber: session.runNumber,
      totalExecutions: session.executionIds.length,
      skipped,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/run-failed ── rerun all failed test cases from a session or latest failed session
router.post('/run-failed', (req, res) => {
  try {
    const { sessionId, retries, headless, batchSize, timeouts } = req.body;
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

    const targets = Array.isArray(req.body.targets) && req.body.targets.length > 0
      ? req.body.targets
      : sessionTargets;

    const sessionOptions = sourceSession.options || {};
    const finalRetries = retries !== undefined ? retries : (sessionOptions.retries ?? 1);
    const finalHeadless = headless !== undefined ? headless : (sessionOptions.headless ?? true);
    const finalBatchSize = batchSize !== undefined ? batchSize : (sessionOptions.batchSize ?? 5);
    const finalTimeouts = timeouts !== undefined ? timeouts : (sessionOptions.timeouts || undefined);
    const finalDisabledSections = req.body.disabledSections !== undefined ? req.body.disabledSections : (sessionOptions.disabledSections || []);
    const finalEnabledSections = req.body.enabledSections !== undefined ? req.body.enabledSections : (sessionOptions.enabledSections || []);
    const finalContactUsEnabled = req.body.contactUsEnabled !== undefined ? !!req.body.contactUsEnabled : !!sessionOptions.contactUsEnabled;

    const session = enqueueSession({
      targets,
      testFiles: Array.from(new Set(targets.map((t) => t.testScript))),
      browsers: Array.from(new Set(targets.map((t) => t.browser))),
      devices: Array.from(new Set(targets.map((t) => t.device))),
      retries: finalRetries,
      headless: finalHeadless,
      batchSize: finalBatchSize,
      timeouts: finalTimeouts,
      disabledSections: finalDisabledSections,
      enabledSections: finalEnabledSections,
      contactUsEnabled: finalContactUsEnabled,
    });

    res.json({
      success: true,
      sessionId: session.id,
      runNumber: session.runNumber,
      totalExecutions: session.executionIds.length,
      failedCount: targets.length,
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

    const session = enqueueSession({
      targets: [{ testScript: exec.testScript, browser: exec.browser, device: exec.device }],
      testFiles: [exec.testScript],
      browsers: [exec.browser],
      devices: [exec.device],
      retries: sessionOptions.retries ?? 1,
      headless: sessionOptions.headless ?? true,
      batchSize: 1,
      timeouts: sessionOptions.timeouts,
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
    const { excludeStoppedSessions, hideIncompleteTests, enableScreenshotCapture } = req.body;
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

// ── POST /api/reset ── clear all session history, reports, excel files, and screenshots with optional backup
router.post('/reset', (req, res) => {
  try {
    const { backup = false, backupName = '' } = req.body || {};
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
    const { repoUrl, branch, token, authorName, authorEmail } = req.body;
    const current = githubService.getConfig();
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
    res.status(500).json({ error: err.message });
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
    const { commitMessage, targetBranch } = req.body;
    const config = githubService.getConfig();
    const branchToPush = (targetBranch && targetBranch.trim()) ? targetBranch.trim() : (config.branch || 'main');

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
    const { versionName, ref } = req.body;
    const target = ref || versionName;
    const result = await githubService.pullVersion(target);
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
    const { tag } = req.body;
    if (!tag) {
      return res.status(400).json({ ok: false, error: 'Tag parameter is required for rollback.' });
    }
    const result = await githubService.rollbackToTag(tag);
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
    const { providers, activeProviderId } = req.body;
    if (!Array.isArray(providers)) {
      return res.status(400).json({ success: false, error: 'providers must be an array' });
    }
    const updated = aiProviderService.saveProviders(providers, activeProviderId);
    res.json({ success: true, ...updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/generator/ai-providers/test', async (req, res) => {
  try {
    const { providerId } = req.body;
    if (!providerId) {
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
    const { providerId } = req.body;
    if (!providerId) {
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
    const { mode, scriptName, targetUrl, scenario, options, providerId, wait } = req.body;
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
    const { content, file } = req.body;
    const result = scriptGeneratorService.updateGuide(content, file || 'SCRIPT_GENERATOR_GUIDE.md');
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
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
    const { scriptName, code } = req.body;
    const result = scriptGeneratorService.saveScript(scriptName, code);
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

module.exports = router;

