/**
 * testRunner.js
 *
 * Spawns Playwright for a SINGLE execution (testFile, browser, device),
 * parses stdout/stderr in real-time, and returns the result JSON written
 * by baseTest.ts.
 */

const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { generateSingleExecutionConfig, writeConfig, cleanupConfig } = require('./configGenerator');
const sectionPolicy = require('./sectionPolicy');

// Track spawned child processes for graceful shutdown
const _children = new Set();
// Map executionId -> child process, so a single running execution can be killed on stop.
const _childByExecution = new Map();
function killAllChildren() {
  for (const c of _children) {
    try { killChild(c); } catch (e) {}
  }
  _children.clear();
  _childByExecution.clear();
}
function killChild(child) {
  if (!child || child.killed) return;
  const pid = child.pid;
  try {
    if (process.platform === 'win32' && pid) {
      const { execSync } = require('child_process');
      try { execSync(`taskkill /PID ${pid} /T /F`, { stdio: 'ignore' }); } catch (_) {}
    } else {
      try { child.kill('SIGKILL'); } catch (_) { try { child.kill('SIGTERM'); } catch (e) {} }
    }
  } catch (e) {}
}
function killExecution(executionId) {
  const child = _childByExecution.get(executionId);
  if (child) {
    killChild(child);
    _childByExecution.delete(executionId);
    _children.delete(child);
    return true;
  }
  return false;
}
module.exports.killAllChildren = killAllChildren;
module.exports.killExecution = killExecution;

function sanitizeExecutionId(executionId) {
  return executionId ? String(executionId).replace(/[^A-Za-z0-9_-]/g, '-') : '';
}

function getTempResultPath(tempDir, testKey, device, browser, safeExecutionId) {
  const filename = safeExecutionId
    ? `${testKey}__${device}__${browser}__${safeExecutionId}.json`
    : `${testKey}__${device}__${browser}.json`;
  return path.join(tempDir, filename);
}

function cleanTempResultForExecution(testKey, device, browser, executionId) {
  const tempDir = path.join(process.cwd(), '.temp-results');
  if (!fs.existsSync(tempDir)) {
    fs.mkdirSync(tempDir, { recursive: true });
    return;
  }
  const safeExecId = sanitizeExecutionId(executionId);
  const targetFile = getTempResultPath(tempDir, testKey, device, browser, safeExecId);
  if (fs.existsSync(targetFile)) {
    try { fs.unlinkSync(targetFile); } catch (_) {}
  }
}

function readResultJsonForExecution(testKey, device, browser, executionId) {
  const tempDir = path.join(process.cwd(), '.temp-results');
  const safeExecId = sanitizeExecutionId(executionId);
  const scopedFile = getTempResultPath(tempDir, testKey, device, browser, safeExecId);
  const legacyFile = getTempResultPath(tempDir, testKey, device, browser, '');
  const targetFile = fs.existsSync(scopedFile)
    ? scopedFile
    : (safeExecId && fs.existsSync(legacyFile) ? legacyFile : null);
  if (!targetFile) return null;

  try {
    const content = fs.readFileSync(targetFile, 'utf8');
    const parsed = JSON.parse(content);
    if (safeExecId && targetFile === scopedFile) {
      try { fs.unlinkSync(targetFile); } catch (_) {}
    }
    return parsed;
  } catch (err) {
    console.error(`[testRunner] Failed to read result JSON for ${testKey}:`, err.message);
    return null;
  }
}

async function runSingleExecution({ testFile, executionId, browser, device, retries = 0, headless = true, enableScreenshotCapture = false, contactUsEnabled = false, testOnLogin = false, loginAuthMode = '', popupCheckEnabled = false, sessionTimestamp, timeouts, disabledSections, enabledSections }, onEvent) {
  const testKey = path.basename(testFile).replace(/\.(spec|test)\.(ts|js)$/, '');
  const safeExecutionId = sanitizeExecutionId(executionId);
  cleanTempResultForExecution(testKey, device, browser, safeExecutionId);

  // Resolve the sections once through the shared policy. Application Flow runs on every
  // browser/device; Contact Us and Watch Page are Chromium Desktop only. There is no
  // fallback to another section when the user's selection leaves nothing runnable.
  const resolved = sectionPolicy.resolveSections({
    specFile: testFile,
    device,
    browser,
    enabledSections,
    disabledSections,
  });
  const effectiveDisabledSections = resolved.effectiveDisabled;
  const effectiveEnabledSections = resolved.effectiveEnabled;

  const specHasEnabledSection = sectionPolicy.isSpecRunnable({
    specFile: testFile,
    device,
    browser,
    enabledSections,
    disabledSections,
  }).runnable;
  if (effectiveEnabledSections.length === 0 || !specHasEnabledSection) {
    // The API should have filtered this execution out; keep a defensive skip so a stale
    // queued execution can never be recorded as an empty pass.
    const ts = new Date().toISOString().replace('T', ' ').substring(0, 19);
    return {
      exitCode: 0,
      stdout: '',
      stderr: '',
      resultJson: {
        testScript: path.basename(testFile),
        testName: path.basename(testFile).replace(/\.(spec|test)\.(ts|js)$/, ''),
        device,
        deviceType: sectionPolicy.isDesktopDevice(device) ? 'Desktop' : 'Mobile',
        browser,
        status: 'SKIPPED',
        duration: 0,
        error: effectiveEnabledSections.length === 0
          ? `No runnable section for ${device}/${browser} with the selected sections on this browser/platform.`
          : `No test block in ${path.basename(testFile)} matches the selected sections for ${device}/${browser}.`,
        startTime: ts,
        endTime: ts,
        testBlocks: [],
      },
    };
  }

  // A run whose only enabled section is "Contact Us" is a reCAPTCHA run: it needs a real
  // visible Chrome and enough time to solve a challenge, or Google rejects it instantly.
  const CONTACT_US_SECTION_RE = /contact\s*us/i;
  const isContactRun = !!contactUsEnabled || effectiveEnabledSections.some((section) => CONTACT_US_SECTION_RE.test(String(section)));
  // The solver extension works in headless Chromium, so the dashboard's headless setting is
  // honoured as-is.
  const effectiveHeadless = headless;

  const configStr = generateSingleExecutionConfig({ testFile, browser, device, retries, headless: effectiveHeadless, timeouts, disabledSections: effectiveDisabledSections, enabledSections: effectiveEnabledSections, contactUs: isContactRun });
  const configFilename = `.temp-run-${Date.now()}-${Math.floor(Math.random() * 10000)}.mjs`;
  const configPath = writeConfig(configStr, configFilename);

  return new Promise((resolve) => {
    const isWindows = process.platform === 'win32';
    let cmd = process.execPath;
    let args = [];
    let useShell = false;

    const pwTestCli = path.join(process.cwd(), 'node_modules', '@playwright/test', 'cli.js');
    const pwCli = path.join(process.cwd(), 'node_modules', 'playwright', 'cli.js');

    if (fs.existsSync(pwTestCli)) {
      args = [pwTestCli, 'test', '--config', configPath];
    } else if (fs.existsSync(pwCli)) {
      args = [pwCli, 'test', '--config', configPath];
    } else if (isWindows) {
      const localCmd = path.join(process.cwd(), 'node_modules', '.bin', 'playwright.cmd');
      if (fs.existsSync(localCmd)) {
        cmd = localCmd;
        args = ['test', '--config', configPath];
        useShell = true;
      } else {
        cmd = 'cmd.exe';
        args = ['/c', 'npx', 'playwright', 'test', '--config', configPath];
        useShell = true;
      }
    } else {
      cmd = 'npx';
      args = ['playwright', 'test', '--config', configPath];
      useShell = true;
    }

    // Section skips are applied as grepInvert inside the generated config. When the skipped
    // sections cover every test in the file (e.g. a watch-page-only spec with its only
    // section disabled), Playwright exits non-zero with "No tests found" and the dashboard
    // reports a failure for a run that was simply asked to do nothing.
    const hasDisabledSections = effectiveDisabledSections.length > 0;
    if (hasDisabledSections) args.push('--pass-with-no-tests');

    console.log(`[testRunner] Spawning single execution for ${testFile} [${device}-${browser}]...`);

    let child;
    try {
      child = spawn(cmd, args, {
        cwd: process.cwd(),
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: useShell,
        env: {
          ...process.env,
          PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH || (fs.existsSync('/ms-playwright') ? '/ms-playwright' : undefined),
          NODE_ENV: 'test',
          ENABLE_SCREENSHOT_CAPTURE: enableScreenshotCapture ? 'true' : 'false',
          CONTACT_US_ENABLED: contactUsEnabled ? 'true' : 'false',
          TEST_ON_LOGIN: testOnLogin ? 'true' : 'false',
          ...(testOnLogin && loginAuthMode ? { PORTAL_AUTH_MODE: String(loginAuthMode) } : {}),
          RUN_POPUP_TEST: popupCheckEnabled ? 'true' : 'false',
          SESSION_TIMESTAMP: sessionTimestamp || new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19),
          CURRENT_SPEC_KEY: testKey,
          // baseTest launches the browser itself (persistent Chromium + solver extension).
          // The Chrome profile must be unique per execution, otherwise two concurrent
          // Playwright processes fight over the same user-data dir and the second one
          // dies with "Target page, context or browser has been closed".
          PLAYWRIGHT_PROFILE_ID: String(executionId || `${testKey}-${Date.now()}`).replace(/[^A-Za-z0-9_-]/g, '-'),
          PLAYWRIGHT_EXECUTION_ID: safeExecutionId,
          PLAYWRIGHT_HEADLESS: effectiveHeadless ? 'true' : 'false',
          DISABLED_SECTIONS: effectiveDisabledSections.join('|||'),
          ENABLED_SECTIONS: effectiveEnabledSections.join('|||'),
          PLAYWRIGHT_TEST_TIMEOUT: String(timeouts?.testTimeout || 300000),
          PLAYWRIGHT_ACTION_TIMEOUT: String(timeouts?.actionTimeout || 15000),
          PLAYWRIGHT_NAVIGATION_TIMEOUT: String(timeouts?.navigationTimeout || 30000),
          PLAYWRIGHT_ASSERTION_TIMEOUT: String(timeouts?.assertionTimeout || 15000),
        },
      });
      if (child) {
        _children.add(child);
        if (executionId) _childByExecution.set(executionId, child);
      }
    } catch (spawnErr) {
      console.error(`[testRunner] Synchronous spawn error for ${testKey}:`, spawnErr.message);
      cleanupConfig(configPath);
      return resolve({
        exitCode: 1,
        stdout: '',
        stderr: `Failed to spawn test process: ${spawnErr.message}`,
        resultJson: null,
      });
    }

    let stdoutData = '';
    let stderrData = '';

    child.stdout.on('data', (chunk) => {
      const text = chunk.toString();
      stdoutData += text;
      if (onEvent) {
        onEvent({ type: 'stdout', text });
      }
    });

    child.stderr.on('data', (chunk) => {
      const text = chunk.toString();
      stderrData += text;
      if (onEvent) {
        onEvent({ type: 'stderr', text });
      }
    });

    let settled = false;
    const finish = (payload) => {
      if (settled) return;
      settled = true;
      if (child) {
        _children.delete(child);
        if (executionId) _childByExecution.delete(executionId);
      }
      cleanupConfig(configPath);
      resolve(payload);
    };

    child.on('close', (code) => {
      const resultJson = readResultJsonForExecution(testKey, device, browser, safeExecutionId);
      finish({
        exitCode: code,
        stdout: stdoutData,
        stderr: stderrData,
        resultJson,
      });
    });

    child.on('error', (err) => {
      finish({
        exitCode: 1,
        stdout: stdoutData,
        stderr: stderrData + '\n' + err.message,
        resultJson: null,
      });
    });
  });
}

module.exports = {
  runSingleExecution,
  killExecution,
  killAllChildren,
};
