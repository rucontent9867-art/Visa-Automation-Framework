/**
 * executionQueue.js
 *
 * Owns the actual "run things one at a time" behavior.
 *
 * One click on Run Selected / Run All = one Session, containing N
 * Executions (Test × Browser × Device). Executions run strictly
 * sequentially, in the order they were created. Each execution's status
 * transitions exactly once through PENDING -> RUNNING -> a single
 * terminal state (PASSED / FAILED / CANCELLED / STOPPED) and is
 * broadcast to any connected SSE clients for that session as it changes.
 *
 * Queue rules (per spec):
 *   - Cancelling a PENDING execution marks it CANCELLED and the queue
 *     continues to the next one.
 *   - Stop marks the session stopRequested; the currently RUNNING
 *     execution is allowed to finish naturally, and every remaining
 *     PENDING execution is marked STOPPED without being started.
 *   - A failed execution does not stop the queue.
 */

const os = require('os');
const { v4: uuidv4 } = require('uuid');
const { runSingleExecution, killExecution: killExecutionProcess } = require('./testRunner');
const sectionDetector = require('./sectionDetector');
const store = require('./sessionStore');
const { updateReportDisk, scheduleReportDiskUpdate } = require('./htmlReportGenerator');
const { updateExcelReportDisk } = require('./excelReportGenerator');
const visualBaselines = require('./visualBaselineService');
const visualBaselineUpdates = require('./visualBaselineUpdates');

// Tracking worker startup staggering
let lastWorkerLaunchTime = 0;
const STAGGER_DELAY_MS = 1500; // 1.5s delay between starting worker browser instances

/**
 * Calculates dynamic safety limit for worker concurrency based on system specifications.
 * Checks total RAM, available free RAM, and CPU cores to calculate optimal defaults and safety caps.
 */
function getSystemMemoryStatus(requestedBatchSize = 5) {
  const totalMemMB = os.totalmem() / (1024 * 1024);
  const freeMemMB = os.freemem() / (1024 * 1024);
  const cpus = os.cpus();
  const cpuCores = cpus && cpus.length ? cpus.length : 2;

  // Dynamic safety cap based on available free RAM
  let safetyCap = 1;
  if (totalMemMB >= 14000 && freeMemMB >= 4000) {
    // High-end machine (16GB+ RAM with plenty free)
    safetyCap = 10;
  } else if (totalMemMB >= 7000 && freeMemMB >= 2500) {
    // Mid-high machine (8GB-16GB RAM with healthy free RAM)
    safetyCap = 4;
  } else if (freeMemMB >= 1200) {
    // Moderate machine (4GB-8GB RAM or ~1.5GB free)
    safetyCap = 2;
  } else {
    // Low RAM (<1.2GB free or <4GB system)
    safetyCap = 1;
  }

  // Calculate recommended default batch concurrency based on device specifications (RAM & CPU cores)
  // Each Playwright browser instance requires ~400MB RAM + ~1 vCPU thread for smooth parallel rendering
  let ramRecommended = 1;
  if (totalMemMB >= 15000) {
    ramRecommended = 8;
  } else if (totalMemMB >= 7000) {
    ramRecommended = 4;
  } else if (totalMemMB >= 3500) {
    ramRecommended = 2;
  } else {
    ramRecommended = 1;
  }

  const cpuRecommended = Math.max(1, cpuCores - 1);
  const recommendedBatch = Math.min(10, Math.max(1, Math.min(ramRecommended, cpuRecommended)));

  const parsedBatch = parseInt(requestedBatchSize, 10);
  const requested = (isNaN(parsedBatch) || parsedBatch < 1) ? recommendedBatch : Math.min(10, Math.max(1, parsedBatch));
  const effectiveConcurrency = Math.min(requested, safetyCap);

  return {
    recommendedBatch,
    requestedBatch: requested,
    safetyCap,
    effectiveConcurrency,
    totalMemMB: Math.round(totalMemMB),
    freeMemMB: Math.round(freeMemMB),
    cpuCores,
    isThrottled: effectiveConcurrency < requested
  };
}

// SSE connection registry: sessionId -> Set of express res objects
const sseClients = new Map();

function registerSseClient(sessionId, res, req) {
  if (!sseClients.has(sessionId)) {
    sseClients.set(sessionId, new Set());
  }
  sseClients.get(sessionId).add(res);

  const cleanup = () => {
    const clients = sseClients.get(sessionId);
    if (clients) {
      clients.delete(res);
      if (clients.size === 0) sseClients.delete(sessionId);
    }
  };

  res.on('close', cleanup);
  if (req) {
    req.on('close', cleanup);
  }
}

function broadcast(sessionId, payload) {
  const clients = sseClients.get(sessionId);
  if (!clients || clients.size === 0) return;
  const data = `data: ${JSON.stringify(payload)}\n\n`;
  for (const client of clients) {
    try {
      client.write(data);
      if (client.flush) client.flush();
      // Reset failure counter on success
      client.__sseFailCount = 0;
    } catch (err) {
      client.__sseFailCount = (client.__sseFailCount || 0) + 1;
      console.error('[executionQueue] SSE write error:', err.message);
      if (client.__sseFailCount >= 3) {
        try { clients.delete(client); } catch (e) {}
        try { client.end && client.end(); } catch (e) {}
      }
    }
  }
}

// Memory queue of pending execution IDs
const runQueue = [];
// Map of active running execution IDs per session: sessionId -> Set<execId>
const activeExecutions = new Map();
const globalActiveExecutions = new Set();

function getFormattedTimestamp() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const yyyy = now.getFullYear();
  const mm = pad(now.getMonth() + 1);
  const dd = pad(now.getDate());
  const hh = pad(now.getHours());
  const min = pad(now.getMinutes());
  const ss = pad(now.getSeconds());
  return `${yyyy}-${mm}-${dd}_${hh}-${min}-${ss}`;
}

function enqueueSession({ testFiles, browsers, devices, retries, headless, batchSize = 5, targets, skippedTargets, timeouts, disabledSections, enabledSections, contactUsEnabled = false, testOnLogin = false, loginAuthMode = '', popupCheckEnabled = false }) {
  const sessionId = uuidv4();
  const runNumber = store.nextRunNumber();
  const sessionTimestamp = getFormattedTimestamp();
  const settings = store.getSettings();
  const enableScreenshotCapture = !!settings.enableScreenshotCapture;

  const parsedBatch = parseInt(batchSize, 10);
  const validatedBatchSize = (isNaN(parsedBatch) || parsedBatch < 1) ? 5 : Math.min(10, Math.max(1, parsedBatch));

  const validatedTimeouts = {
    testTimeout: typeof timeouts?.testTimeout === 'number' && timeouts.testTimeout > 0 ? timeouts.testTimeout : 300000,
    actionTimeout: typeof timeouts?.actionTimeout === 'number' && timeouts.actionTimeout > 0 ? timeouts.actionTimeout : 15000,
    navigationTimeout: typeof timeouts?.navigationTimeout === 'number' && timeouts.navigationTimeout > 0 ? timeouts.navigationTimeout : 30000,
    assertionTimeout: typeof timeouts?.assertionTimeout === 'number' && timeouts.assertionTimeout > 0 ? timeouts.assertionTimeout : 15000,
  };

  // Honor the dashboard's retry setting, bounded so a live application flow is never replayed
  // more than a few times. 0 (the default) keeps a single attempt per target.
  const parsedRetries = parseInt(retries, 10);
  const validatedRetries = Number.isNaN(parsedRetries) ? 0 : Math.min(10, Math.max(0, parsedRetries));

  const executionIds = [];
  const execsToCreate = [];

  if (Array.isArray(targets) && targets.length > 0) {
    for (const target of targets) {
      const execId = uuidv4();
      const testScript = target.testScript;
      const device = target.device;
      const browser = target.browser;
      executionIds.push(execId);
      execsToCreate.push({
        id: execId,
        sessionId,
        testScript,
        testName: testScript.replace(/\.(spec|test)\.(ts|js)$/, '').replace(/[-_]/g, ' '),
        device,
        deviceType: device === 'Desktop' ? 'Desktop' : 'Mobile',
        browser,
        project: `${device}-${browser}`,
        viewport: 'N/A',
        status: 'PENDING',
        retries: validatedRetries,
        // Per-execution effective sections (device capability already applied by the API).
        enabledSections: Array.isArray(target.enabledSections) ? target.enabledSections : enabledSections,
        disabledSections: Array.isArray(target.disabledSections) ? target.disabledSections : disabledSections,
        duration: null,
        paymentUrl: 'N/A',
        capturedUrls: [],
        urlHistory: [],
        screenshotPath: 'N/A',
        error: '',
        failedStep: '',
        startTime: null,
        endTime: null,
        testOnLogin: !!testOnLogin,
        loginAuthMode: testOnLogin ? String(loginAuthMode || 'credentials') : '',
        loginStatus: testOnLogin ? 'PENDING' : 'SKIPPED',
        loginError: '',
        popupCheckEnabled: !!popupCheckEnabled,
        popupCheckStatus: popupCheckEnabled ? 'PENDING' : 'SKIPPED',
        popupCheckReason: '',
        popupCheckResults: [],
      });
    }
  } else if (Array.isArray(testFiles) && Array.isArray(devices) && Array.isArray(browsers)) {
    for (const testScript of testFiles) {
      for (const device of devices) {
        for (const browser of browsers) {
          const execId = uuidv4();
          executionIds.push(execId);
          execsToCreate.push({
            id: execId,
            sessionId,
            testScript,
            testName: testScript.replace(/\.(spec|test)\.(ts|js)$/, '').replace(/[-_]/g, ' '),
            device,
            deviceType: device === 'Desktop' ? 'Desktop' : 'Mobile',
            browser,
            project: `${device}-${browser}`,
            viewport: 'N/A',
            status: 'PENDING',
            retries: validatedRetries,
            enabledSections,
            disabledSections,
            duration: null,
            paymentUrl: 'N/A',
            capturedUrls: [],
            urlHistory: [],
            screenshotPath: 'N/A',
            error: '',
            failedStep: '',
            startTime: null,
            endTime: null,
            testOnLogin: !!testOnLogin,
            loginAuthMode: testOnLogin ? String(loginAuthMode || 'credentials') : '',
            loginStatus: testOnLogin ? 'PENDING' : 'SKIPPED',
            loginError: '',
            popupCheckEnabled: !!popupCheckEnabled,
            popupCheckStatus: popupCheckEnabled ? 'PENDING' : 'SKIPPED',
            popupCheckReason: '',
            popupCheckResults: [],
          });
        }
      }
    }
  }

  // Incompatible targets (e.g. Contact Us selected with Firefox/Android) are recorded as
  // SKIPPED with the actual reason, so the dashboard/report never shows them as failed or
  // silently drops them.
  if (Array.isArray(skippedTargets) && skippedTargets.length > 0) {
    const skippedAt = new Date().toISOString();
    for (const target of skippedTargets) {
      if (!target || !target.testScript) continue;
      const execId = uuidv4();
      const device = target.device;
      const browser = target.browser;
      executionIds.push(execId);
      execsToCreate.push({
        id: execId,
        sessionId,
        testScript: target.testScript,
        testName: target.testScript.replace(/\.(spec|test)\.(ts|js)$/, '').replace(/[-_]/g, ' '),
        device,
        deviceType: device === 'Desktop' ? 'Desktop' : 'Mobile',
        browser,
        project: `${device}-${browser}`,
        viewport: 'N/A',
        status: 'SKIPPED',
        retries: 0,
        enabledSections: Array.isArray(target.enabledSections) ? target.enabledSections : [],
        disabledSections: Array.isArray(target.disabledSections) ? target.disabledSections : (disabledSections || []),
        sectionSkipReason: target.reason || '',
        duration: 0,
        paymentUrl: 'N/A',
        capturedUrls: [],
        urlHistory: [],
        screenshotPath: 'N/A',
        error: target.reason || 'Skipped: incompatible with the selected browser/platform.',
        failedStep: '',
        startTime: skippedAt,
        endTime: skippedAt,
        testOnLogin: !!testOnLogin,
        loginAuthMode: testOnLogin ? String(loginAuthMode || 'credentials') : '',
        loginStatus: 'SKIPPED',
        loginError: '',
        popupCheckEnabled: !!popupCheckEnabled,
        popupCheckStatus: 'SKIPPED',
        popupCheckReason: '',
        popupCheckResults: [],
      });
    }
  }

  const session = {
    id: sessionId,
    runNumber,
    status: 'RUNNING',
    createdAt: new Date().toISOString(),
    completedAt: null,
    stopRequested: false,
    options: {
      testFiles: testFiles || Array.from(new Set(execsToCreate.map(e => e.testScript))),
      browsers: browsers || Array.from(new Set(execsToCreate.map(e => e.browser))),
      devices: devices || Array.from(new Set(execsToCreate.map(e => e.device))),
      retries: validatedRetries,
      headless,
      batchSize: validatedBatchSize,
      timeouts: validatedTimeouts,
      sessionTimestamp,
      enableScreenshotCapture,
      contactUsEnabled: !!contactUsEnabled,
      testOnLogin: !!testOnLogin,
      loginAuthMode: testOnLogin ? String(loginAuthMode || 'credentials') : '',
      popupCheckEnabled: !!popupCheckEnabled,
      isRerun: Array.isArray(targets) && targets.length > 0,
      disabledSections: disabledSections || [],
      enabledSections: enabledSections || [],
    },
    executionIds,
  };

  store.upsertSession(session);
  for (const exec of execsToCreate) {
    store.upsertExecution(exec);
    // Skipped executions are already terminal; only runnable targets enter the queue.
    if (exec.status !== 'SKIPPED') runQueue.push(exec.id);
  }

  updateReportDisk({ immediate: true });

  setImmediate(processQueue);

  return session;
}

function processQueue() {
  let i = 0;
  while (i < runQueue.length) {
    const execId = runQueue[i];
    const exec = store.getExecution(execId);
    if (!exec) {
      runQueue.splice(i, 1);
      continue;
    }

    const session = store.getSession(exec.sessionId);
    if (!session) {
      runQueue.splice(i, 1);
      continue;
    }

    // Handle session cancellation/stop
    if (session.stopRequested) {
      runQueue.splice(i, 1);
      if (exec.status === 'PENDING') {
        exec.status = 'STOPPED';
        exec.error = 'Stopped by user';
        exec.endTime = new Date().toISOString();
        store.upsertExecution(exec);
        broadcast(session.id, { type: 'executionUpdate', execution: exec });
      }
      checkSessionCompletion(session.id);
      continue;
    }

    // Handle item cancellation
    if (exec.status === 'CANCELLED') {
      runQueue.splice(i, 1);
      broadcast(session.id, { type: 'executionUpdate', execution: exec });
      checkSessionCompletion(session.id);
      continue;
    }

    const memStatus = getSystemMemoryStatus(session.options?.batchSize);
    const maxConcurrency = memStatus.effectiveConcurrency;

    if (globalActiveExecutions.size >= maxConcurrency) return;

    let activeSet = activeExecutions.get(session.id);
    const isNewActiveSet = !activeSet;
    if (!activeSet) {
      activeSet = new Set();
      activeExecutions.set(session.id, activeSet);
    }

    if (activeSet.size < maxConcurrency) {
      const now = Date.now();
      const timeSinceLastLaunch = now - lastWorkerLaunchTime;
      if (lastWorkerLaunchTime > 0 && timeSinceLastLaunch < STAGGER_DELAY_MS) {
        setTimeout(processQueue, STAGGER_DELAY_MS - timeSinceLastLaunch);
        return;
      }

      lastWorkerLaunchTime = Date.now();

      if (isNewActiveSet && memStatus.isThrottled) {
        broadcast(session.id, {
          type: 'log',
          executionId: execId,
          text: `[Memory Guard] RAM: ${memStatus.freeMemMB}MB free / ${memStatus.totalMemMB}MB total. Concurrency throttled to ${maxConcurrency} worker(s) (Requested: ${memStatus.requestedBatch}).`
        });
      }

      // Remove exec from queue and add to active set
      runQueue.splice(i, 1);
      activeSet.add(execId);
      globalActiveExecutions.add(execId);

      // Launch single test task asynchronously (does not block loop)
      runSingleTestTask(exec, session);
    } else {
      // Concurrency limit reached for this session, check next item in queue
      i++;
    }
  }
}

async function runSingleTestTask(exec, session) {
  if (session.stopRequested || exec.status === 'STOPPED') {
    exec.status = 'STOPPED';
    exec.error = 'Stopped by user';
    exec.endTime = exec.endTime || new Date().toISOString();
    store.upsertExecution(exec);
    broadcast(session.id, { type: 'executionUpdate', execution: exec });
    const activeSet = activeExecutions.get(session.id);
    globalActiveExecutions.delete(exec.id);
    if (activeSet) {
      activeSet.delete(exec.id);
      if (activeSet.size === 0) activeExecutions.delete(session.id);
    }
    checkSessionCompletion(session.id);
    setImmediate(processQueue);
    return;
  }

  exec.status = 'RUNNING';
  const canonicalSections = ['Application Flow', 'Status Check', 'Contact Us', 'Watch Page'];
  const sessionEnabledSections = session.options && session.options.enabledSections;
  const specSections = new Set(
    sectionDetector.getTestsForSpec(exec.testScript).map((test) => String(test.section || '').toLowerCase())
  );
  // Legacy sessions recorded before section selection existed have no list; they ran every
  // section in the spec, so fall back to the spec's sections instead of an empty selection.
  const enabledSections = Array.isArray(exec.enabledSections)
    ? exec.enabledSections
    : (Array.isArray(sessionEnabledSections) && sessionEnabledSections.length > 0
      ? sessionEnabledSections
      : Array.from(specSections));
  const enabledNames = new Set(enabledSections.map((section) => String(section).toLowerCase()));
  exec.sectionsRun = canonicalSections.filter(
    (section) => enabledNames.has(section.toLowerCase()) && specSections.has(section.toLowerCase())
  );
  // Fingerprint every section as the code stands when this run starts. Status is tracked
  // per test block, so a later edit to one block (e.g. Contact Us) invalidates only that
  // section's evidence - the blocks that did not change keep their green/red verdict.
  try {
    exec.sectionHashes = sectionDetector.hashesForSpec(exec.testScript);
  } catch {
    exec.sectionHashes = {};
  }
  exec.startTime = new Date().toISOString();
  store.upsertExecution(exec);
  broadcast(session.id, { type: 'executionUpdate', execution: exec });

  try {
    await store.flushBeforeExternalSideEffect();
    const result = await runSingleExecution(
      {
        testFile: exec.testScript,
        executionId: exec.id,
        browser: exec.browser,
        device: exec.device,
        retries: exec.retries,
        headless: session.options?.headless,
        enableScreenshotCapture: session.options?.enableScreenshotCapture,
        contactUsEnabled: !!session.options?.contactUsEnabled,
        testOnLogin: !!session.options?.testOnLogin,
        loginAuthMode: session.options?.loginAuthMode || '',
        popupCheckEnabled: !!session.options?.popupCheckEnabled,
        sessionTimestamp: session.options?.sessionTimestamp,
        timeouts: session.options?.timeouts,
        // Prefer the effective sections resolved for this execution's device; fall back to the
        // session-level list for executions created before per-device sections existed.
        disabledSections: exec.disabledSections !== undefined ? exec.disabledSections : session.options?.disabledSections,
        enabledSections: exec.enabledSections !== undefined ? exec.enabledSections : session.options?.enabledSections,
      },
      (evt) => broadcast(session.id, { type: 'log', executionId: exec.id, ...evt })
    );

    const rj = result.resultJson;
    const isStopped = Boolean(session.stopRequested || exec.status === 'STOPPED');
    if (rj) {
      exec.duration = rj.duration || 0;
      exec.paymentUrl = rj.paymentUrl || 'N/A';
      exec.capturedUrls = Array.isArray(rj.capturedUrls) && rj.capturedUrls.length > 0
        ? rj.capturedUrls
        : (exec.paymentUrl && exec.paymentUrl !== 'N/A' ? [exec.paymentUrl] : []);
      exec.urlHistory = Array.isArray(rj.urlHistory) ? rj.urlHistory : [];
      exec.screenshotPath = rj.screenshotPath || 'N/A';
      // Every screenshot captured during the execution (stage shots, direct-URL checks, failure)
      exec.screenshots = Array.isArray(rj.screenshots) && rj.screenshots.length > 0
        ? rj.screenshots
        : (exec.screenshotPath !== 'N/A' ? [exec.screenshotPath] : []);
      // Where the run died + the DOM snapshot of that exact state (used to write the fix)
      exec.failureUrl = rj.failureUrl || 'N/A';
      exec.failureDomPath = rj.failureDomPath || 'N/A';
      exec.contactUsEnabled = !!rj.contactUsEnabled;
      exec.contactUsStatus = rj.contactUsStatus || 'SKIPPED';
      exec.contactUsScreenshot = rj.contactUsScreenshot || 'N/A';
      exec.contactUsReason = rj.contactUsReason || '';
      exec.visaStatusUrl = rj.visaStatusUrl || 'N/A';
      exec.visaStatusScreenshot = rj.visaStatusScreenshot || 'N/A';
      exec.completePartiallyUrl = rj.completePartiallyUrl || 'N/A';
      exec.completePartiallyScreenshot = rj.completePartiallyScreenshot || 'N/A';
      // Per-URL verdicts for /visa-status/ and /complete-partially/ (404 / skipped lookup included)
      exec.directUrlVerifications = Array.isArray(rj.directUrlVerifications) ? rj.directUrlVerifications : [];
      exec.testOnLogin = typeof rj.testOnLogin === 'boolean' ? rj.testOnLogin : !!session.options?.testOnLogin;
      exec.loginAuthMode = rj.loginAuthMode || (exec.testOnLogin ? (session.options?.loginAuthMode || 'credentials') : '');
      exec.loginStatus = rj.loginStatus || (exec.testOnLogin ? 'SKIPPED' : 'SKIPPED');
      exec.loginError = rj.loginError || '';
      exec.popupCheckEnabled = typeof rj.popupCheckEnabled === 'boolean' ? rj.popupCheckEnabled : !!session.options?.popupCheckEnabled;
      exec.popupCheckStatus = rj.popupCheckStatus || 'SKIPPED';
      exec.popupCheckReason = rj.popupCheckReason || '';
      exec.popupCheckResults = Array.isArray(rj.popupCheckResults) ? rj.popupCheckResults : [];
      exec.failedStep = rj.failedStep || '';
      if (rj.testName) exec.testName = rj.testName;
      if (rj.retries !== undefined) exec.retries = rj.retries;
      if (Array.isArray(rj.testBlocks)) exec.testBlocks = rj.testBlocks;
      if (isStopped) {
        exec.status = 'STOPPED';
        exec.error = 'Stopped by user';
      } else {
        exec.status = rj.status || (result.exitCode === 0 ? 'PASS' : 'FAIL');
        exec.error = rj.error || '';
      }
      // Visual comparison happens here, after the test has finished: a missing library, a bad
      // PNG or a dimension mismatch can never touch the Playwright status, the block status or
      // failCount. It only attaches evidence. Only run when screenshots are explicitly enabled
      // and the execution wasn't stopped or skipped.
      const screenshotsEnabled = session.options?.enableScreenshotCapture === true;
      if (screenshotsEnabled && !isStopped && exec.status !== 'SKIPPED') {
        try {
          visualBaselines.evaluateExecution(exec, {
            sessionTimestamp: session.options && session.options.sessionTimestamp,
            enableScreenshotCapture: true,
            testOnLogin: !!session.options?.testOnLogin,
          });
          // A queued update is applied only here, after this run finished and passed: the
          // request was placed by a human click on a mismatched block and never starts a run itself.
          visualBaselineUpdates.applyForExecution(exec);
        } catch (visualError) {
          console.warn('[executionQueue] Visual comparison skipped:', visualError.message);
        }
      } else {
        exec.visualSummary = null;
        if (Array.isArray(exec.testBlocks)) {
          for (const block of exec.testBlocks) {
            if (block && typeof block === 'object') block.visual = null;
          }
        }
      }
      if (rj.passCount !== undefined) exec.passCount = rj.passCount;
      if (rj.failCount !== undefined) exec.failCount = rj.failCount;
      if (rj.skipCount !== undefined) exec.skipCount = rj.skipCount;
    } else {
      exec.status = isStopped ? 'STOPPED' : (result.exitCode === 0 ? 'PASS' : 'FAIL');
      if (isStopped) {
        exec.error = 'Stopped by user';
      } else if (result.exitCode !== 0) {
        const combined = [result.stderr, result.stdout]
          .filter((s) => typeof s === 'string' && s.trim())
          .join('\n')
          .replace(/\x1B\[[0-?]*[ -/]*[@-~]/g, '')
          .trim();
        if (combined) {
          const detailIdx = combined.search(/^\s*(?:1\)\s+\[|Error:|TypeError:|SyntaxError:|ReferenceError:)/m);
          const focused = detailIdx > 0 ? combined.slice(detailIdx).trim() : combined;
          exec.error = focused.length > 4000 ? `${focused.slice(0, 4000)}\n… (truncated)` : focused;
        }
      }
    }
  } catch (err) {
    if (session.stopRequested || exec.status === 'STOPPED') {
      exec.status = 'STOPPED';
      exec.error = 'Stopped by user';
    } else {
      exec.status = 'FAIL';
      exec.error = err.message || 'Execution error';
    }
  } finally {
    if (!exec.endTime || exec.status !== 'STOPPED') {
      exec.endTime = new Date().toISOString();
    }
    store.upsertExecution(exec);
    broadcast(session.id, { type: 'executionUpdate', execution: exec });

    // Clean up active set
    const activeSet = activeExecutions.get(session.id);
    globalActiveExecutions.delete(exec.id);
    if (activeSet) {
      activeSet.delete(exec.id);
      if (activeSet.size === 0) {
        activeExecutions.delete(session.id);
      }
    }

    scheduleReportDiskUpdate(5000);
    checkSessionCompletion(session.id);

    // Immediately trigger processQueue to pull the next test into the freed slot
    setImmediate(processQueue);
  }
}

function checkSessionCompletion(sessionId) {
  const session = store.getSession(sessionId);
  if (!session || session.status !== 'RUNNING') return;

  const execs = store.getExecutionsForSession(sessionId);
  const allTerminal = execs.every((e) =>
    ['PASS', 'FAIL', 'CANCELLED', 'STOPPED', 'RETRY_PASS', 'SKIPPED'].includes(e.status)
  );

  if (allTerminal) {
    session.status = session.stopRequested ? 'STOPPED' : 'COMPLETED';
    session.completedAt = new Date().toISOString();
    store.upsertSession(session);
    updateReportDisk({ immediate: true });
    updateExcelReportDisk().catch((err) => {
      console.warn('[executionQueue] Session end Excel update warning:', err.message);
    });
    broadcast(sessionId, { type: 'sessionDone', session });
  }
}

function cancelExecution(execId) {
  const exec = store.getExecution(execId);
  if (!exec) return { success: false, error: 'Execution not found' };
  if (exec.status !== 'PENDING') {
    return { success: false, error: `Cannot cancel execution in state ${exec.status}` };
  }

  const qIdx = runQueue.indexOf(execId);
  if (qIdx >= 0) {
    runQueue.splice(qIdx, 1);
  }

  exec.status = 'CANCELLED';
  exec.error = 'Cancelled by user';
  exec.endTime = new Date().toISOString();
  store.upsertExecution(exec);
  updateReportDisk();

  broadcast(exec.sessionId, { type: 'executionUpdate', execution: exec });
  checkSessionCompletion(exec.sessionId);
  return { success: true, execution: exec };
}

function stopSession(sessionId) {
  const session = store.getSession(sessionId);
  if (!session) return { success: false, error: 'Session not found' };

  session.stopRequested = true;
  store.upsertSession(session);

  // Kill any currently RUNNING child processes for this session so stop is immediate.
  const activeSet = activeExecutions.get(sessionId);
  if (activeSet) {
    for (const execId of Array.from(activeSet)) {
      try { killExecutionProcess(execId); } catch (e) {}
    }
  }

  // Mark all PENDING executions in this session as STOPPED immediately
  const execs = store.getExecutionsForSession(sessionId);
  for (const exec of execs) {
    if (exec.status === 'PENDING' || exec.status === 'RUNNING') {
      exec.status = 'STOPPED';
      exec.error = 'Stopped by user';
      exec.endTime = new Date().toISOString();
      store.upsertExecution(exec);
      broadcast(sessionId, { type: 'executionUpdate', execution: exec });
    }
  }

  updateReportDisk({ immediate: true });
  updateExcelReportDisk().catch((err) => {
    console.warn('[executionQueue] Stop session Excel update warning:', err.message);
  });
  checkSessionCompletion(sessionId);

  return { success: true, session };
}

function resumePendingExecutions() {
  const sessions = store.getAllSessions();
  let hasPending = false;
  for (const session of sessions) {
    if (session.status === 'RUNNING' && !session.stopRequested) {
      const execs = store.getExecutionsForSession(session.id);
      for (const exec of execs) {
        if (exec.status === 'PENDING' || exec.status === 'RUNNING') {
          exec.status = 'PENDING';
          exec.error = '';
          store.upsertExecution(exec);
          if (!runQueue.includes(exec.id)) {
            runQueue.push(exec.id);
            hasPending = true;
          }
        }
      }
    }
  }
  if (hasPending) {
    setImmediate(processQueue);
  }
}

process.nextTick(resumePendingExecutions);

module.exports = {
  enqueueSession,
  cancelExecution,
  stopSession,
  registerSseClient,
  getSystemMemoryStatus,
};
