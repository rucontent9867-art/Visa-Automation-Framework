/**
 * app.js
 *
 * Frontend script for the VisaCent Test Automation Dashboard.
 * Includes unified button state management, accessibility feedback, and async task tracking.
 */

document.addEventListener('DOMContentLoaded', () => {
  // UI Elements
  const testList = document.getElementById('testList');
  const testCount = document.getElementById('testCount');
  const selectAllBtn = document.getElementById('selectAllBtn');
  const deselectAllBtn = document.getElementById('deselectAllBtn');
  const importUrlBtn = document.getElementById('importUrlBtn');
  const importUrlModal = document.getElementById('importUrlModal');
  const importUrlInput = document.getElementById('importUrlInput');
  const importUrlResults = document.getElementById('importUrlResults');
  const importUrlSummary = document.getElementById('importUrlSummary');
  const importUrlSelectBtn = document.getElementById('importUrlSelectBtn');
  const importUrlAddBtn = document.getElementById('importUrlAddBtn');
  const closeImportUrlModalBtn = document.getElementById('closeImportUrlModalBtn');
  const cancelImportUrlBtn = document.getElementById('cancelImportUrlBtn');
  const testSearch = document.getElementById('testSearch');

  const runSelectedBtn = document.getElementById('runSelectedBtn');
  const runAllBtn = document.getElementById('runAllBtn');
  const rerunFailedBtn = document.getElementById('rerunFailedBtn');
  const actionFailedCount = document.getElementById('actionFailedCount');
  const selectFailedBtn = document.getElementById('selectFailedBtn');
  const selectFailedCount = document.getElementById('selectFailedCount');

  const summaryTests = document.getElementById('summaryTests');
  const summaryBrowsers = document.getElementById('summaryBrowsers');
  const summaryDevices = document.getElementById('summaryDevices');
  const summaryEquation = document.getElementById('summaryEquation');

  const progressPanel = document.getElementById('progressPanel');
  const sessionHeader = document.getElementById('sessionHeader');
  const passCount = document.getElementById('passCount');
  const failCount = document.getElementById('failCount');
  const pendingCount = document.getElementById('pendingCount');
  const completedCount = document.getElementById('completedCount');
  const totalCombinationsCount = document.getElementById('totalCombinationsCount');
  const progressBar = document.getElementById('progressBar');
  const progressFill = document.getElementById('progressFill');
  const progressText = document.getElementById('progressText');
  const resultsList = document.getElementById('resultsList');
  const stopExecutionBtn = document.getElementById('stopExecutionBtn');
  const rerunFailedSessionBtn = document.getElementById('rerunFailedSessionBtn');
  const sessionFailedCount = document.getElementById('sessionFailedCount');

  const reportPanel = document.getElementById('reportPanel');
  const openLatestSessionBtn = document.getElementById('openLatestSessionBtn');
  const openExcelReportBtn = document.getElementById('openExcelReportBtn');
  const viewBackupsBtn = document.getElementById('viewBackupsBtn');
  const openFolderBtn = document.getElementById('openFolderBtn');
  const resetDataBtn = document.getElementById('resetDataBtn');

  // Reset Confirmation & Backup Modal elements
  const resetConfirmModal = document.getElementById('resetConfirmModal');
  const closeResetModalBtn = document.getElementById('closeResetModalBtn');
  const cancelResetModalBtn = document.getElementById('cancelResetModalBtn');
  const confirmResetModalBtn = document.getElementById('confirmResetModalBtn');
  const confirmResetBtnIcon = document.getElementById('confirmResetBtnIcon');
  const confirmResetBtnText = document.getElementById('confirmResetBtnText');
  const backupBeforeClearCheckbox = document.getElementById('backupBeforeClearCheckbox');
  const backupOptionsWrap = document.getElementById('backupOptionsWrap');
  const backupFolderNameInput = document.getElementById('backupFolderNameInput');
  const affectedActionLabel = document.getElementById('affectedActionLabel');

  // Backups List Modal elements
  const backupsListModal = document.getElementById('backupsListModal');
  const closeBackupsModalBtn = document.getElementById('closeBackupsModalBtn');
  const closeBackupsModalFooterBtn = document.getElementById('closeBackupsModalFooterBtn');
  const refreshBackupsBtn = document.getElementById('refreshBackupsBtn');
  const backupsListContainer = document.getElementById('backupsListContainer');
  const toastContainer = document.getElementById('toastContainer');

  // Statistics UI Elements
  const statTotal = document.getElementById('statTotal');
  const statSelected = document.getElementById('statSelected');
  const statFiltered = document.getElementById('statFiltered');
  const statFilteredPill = document.getElementById('statFilteredPill');
  const clearSearchBtn = document.getElementById('clearSearchBtn');

  // Settings UI Elements
  const settingExcludeStopped = document.getElementById('settingExcludeStopped');
  const settingHideIncomplete = document.getElementById('settingHideIncomplete');
  const settingEnableScreenshot = document.getElementById('settingEnableScreenshot');
  const editStatusVerificationsBtn = document.getElementById('editStatusVerificationsBtn');
  const statusVerificationsModal = document.getElementById('statusVerificationsModal');
  const statusVerificationsEditor = document.getElementById('statusVerificationsEditor');
  const statusVerificationsEditorMessage = document.getElementById('statusVerificationsEditorMessage');
  const closeStatusVerificationsModalBtn = document.getElementById('closeStatusVerificationsModalBtn');
  const closeStatusVerificationsFooterBtn = document.getElementById('closeStatusVerificationsFooterBtn');
  const saveStatusVerificationsBtn = document.getElementById('saveStatusVerificationsBtn');

  // Test on Login & Phase 2 Link Popup UI Elements
  const testOnLoginMode = document.getElementById('testOnLoginMode');
  const popupCheckMode = document.getElementById('popupCheckMode');
  const loginConfigStatusBadge = document.getElementById('loginConfigStatusBadge');
  const openLoginConfigBtn = document.getElementById('openLoginConfigBtn');
  const loginConfigModal = document.getElementById('loginConfigModal');
  const closeLoginConfigModalBtn = document.getElementById('closeLoginConfigModalBtn');
  const cancelLoginConfigBtn = document.getElementById('cancelLoginConfigBtn');
  const saveLoginConfigBtn = document.getElementById('saveLoginConfigBtn');
  const loginSharedEmail = document.getElementById('loginSharedEmail');
  const loginSharedPassword = document.getElementById('loginSharedPassword');
  const loginPasswordHint = document.getElementById('loginPasswordHint');
  const clearLoginPasswordBtn = document.getElementById('clearLoginPasswordBtn');
  const loginAutoSaveState = document.getElementById('loginAutoSaveState');
  const loginStorageStateSummary = document.getElementById('loginStorageStateSummary');
  const loginSavedPortalStatesWrap = document.getElementById('loginSavedPortalStatesWrap');
  const loginSavedPortalStatesList = document.getElementById('loginSavedPortalStatesList');
  const loginStorageStateInput = document.getElementById('loginStorageStateInput');
  const clearStorageStateBtn = document.getElementById('clearStorageStateBtn');
  const loginCookiesSummary = document.getElementById('loginCookiesSummary');
  const loginCookiesInput = document.getElementById('loginCookiesInput');
  const clearCookiesBtn = document.getElementById('clearCookiesBtn');
  const loginConfigFeedback = document.getElementById('loginConfigFeedback');
  const loginReadyCountNote = document.getElementById('loginReadyCountNote');
  const loginPortalReadiness = document.getElementById('loginPortalReadiness');
  const loginStorageStateFile = document.getElementById('loginStorageStateFile');
  const loginStorageStateFileBtn = document.getElementById('loginStorageStateFileBtn');
  const loginStorageStateFileName = document.getElementById('loginStorageStateFileName');
  const loginModeTabs = Array.from(document.querySelectorAll('.login-mode-tab'));
  const loginModePanels = {
    credentials: document.getElementById('loginPanelCredentials'),
    storageState: document.getElementById('loginPanelStorageState'),
    cookies: document.getElementById('loginPanelCookies'),
  };

  // State
  let allTests = [];
  let specLoginSupportedMap = {};
  let specDomainsMap = {};
  let currentLoginConfig = null;
  let currentHealthData = null;
  let activeLoginModalMode = 'credentials';
  let selectedTests = new Set();
  let currentSearchTerm = '';
  let currentSessionId = null;
  let currentSessionOptions = null;
  let sseSource = null;
  let sseRetryTimer = null;
  let sseRetryCount = 0;

  // Auto-Identified Test Sections State
  let availableSections = [];
  let enabledSections = new Set();
  // No section is hard-disabled in the UI anymore: Watch Page (and Contact Us) are runnable on
  // desktop and are auto-disabled on non-desktop devices by the runner (testRunner.js).
  const DISABLED_SECTIONS = new Set();
  let specSectionsMap = {};
  // Traffic-light status per spec + section: pass (green), stale (yellow), fail (red), not-run (grey),
  // incomplete (grey + disabled: the script does not walk the whole application flow yet)
  let specStatusMap = {};
  // Per-section compatibility for the current browser/device selection, from /api/compatibility.
  let sectionCompatibility = {};
  let compatibilityTimer = null;
  let compatibilityRequestSeq = 0;

  // Section Filter DOM Elements
  const sectionFilterBar = document.getElementById('sectionFilterBar');
  const sectionCheckboxGroup = document.getElementById('sectionCheckboxGroup');
  const sectionStatusBanner = document.getElementById('sectionStatusBanner');
  const sectionStatusText = document.getElementById('sectionStatusText');
  const selectAllSectionsBtn = document.getElementById('selectAllSectionsBtn');
  const resetSectionsBtn = document.getElementById('resetSectionsBtn');

  // Active operation state flags
  let isRunActive = false;
  let isStartingRun = false;
  let isStoppingRun = false;
  let isResettingData = false;

  const executionMap = new Map();

  function getFailedExecutions() {
    if (executionMap.size > 0) {
      return Array.from(executionMap.values()).filter((e) => e.status === 'FAIL');
    }
    return [];
  }

  // ── Centralized Button State Management ──
  function updateButtonStates() {
    const browsers = getSelectedBrowsers();
    const devices = getSelectedDevices();
    const filteredTests = getFilteredTests();
    const selectedCount = selectedTests.size;
    const selectedRunnableCount = Array.from(selectedTests).filter(isSpecRunnableForCurrentSelection).length;
    const totalCount = allTests.length;
    const hasConfig = browsers.length > 0 && devices.length > 0;

    const failedExecs = getFailedExecutions();
    const failedCountNum = failedExecs.length;
    const failedTestFiles = Array.from(new Set(failedExecs.map((e) => e.testScript)));
    const selectableFailedTestFiles = failedTestFiles.filter(isSpecRunnableForCurrentSelection);

    // 1. Run Selected Button
    if (runSelectedBtn) {
      if (isStartingRun) {
        runSelectedBtn.disabled = true;
        runSelectedBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Starting...';
      } else {
        runSelectedBtn.innerHTML = '<i class="fas fa-play"></i> Run Selected';
        runSelectedBtn.disabled = isRunActive || selectedRunnableCount === 0 || !hasConfig;
      }
    }

    // 2. Run All Button
    if (runAllBtn) {
      if (isStartingRun) {
        runAllBtn.disabled = true;
        runAllBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Starting...';
      } else {
        const hasRunnableTests = allTests.some(isSpecRunnableForCurrentSelection);
        runAllBtn.innerHTML = '<i class="fas fa-forward"></i> Run All';
        runAllBtn.disabled = isRunActive || totalCount === 0 || !hasRunnableTests || !hasConfig;
      }
    }

    // 3. Rerun Failed Button (Action Bar)
    if (rerunFailedBtn) {
      if (actionFailedCount) actionFailedCount.textContent = failedCountNum.toString();
      if (isStartingRun) {
        rerunFailedBtn.disabled = true;
        rerunFailedBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Rerunning...';
      } else {
        rerunFailedBtn.innerHTML = `<i class="fas fa-rotate-right"></i> Rerun Failed (<span id="actionFailedCount">${failedCountNum}</span>)`;
        rerunFailedBtn.disabled = isRunActive || failedCountNum === 0;
      }
    }

    // 4. Rerun Failed Button (Session Header)
    if (rerunFailedSessionBtn) {
      if (sessionFailedCount) sessionFailedCount.textContent = failedCountNum.toString();
      if (failedCountNum > 0 && !isRunActive) {
        rerunFailedSessionBtn.style.display = 'inline-flex';
        rerunFailedSessionBtn.disabled = isStartingRun;
        if (isStartingRun) {
          rerunFailedSessionBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Rerunning...';
        } else {
          rerunFailedSessionBtn.innerHTML = `<i class="fas fa-rotate-right"></i> Rerun Failed (<span id="sessionFailedCount">${failedCountNum}</span>)`;
        }
      } else {
        rerunFailedSessionBtn.style.display = 'none';
      }
    }

    // 5. Select Failed Button (Test Toolbar)
    if (selectFailedBtn) {
      if (selectFailedCount) selectFailedCount.textContent = selectableFailedTestFiles.length.toString();
      if (selectableFailedTestFiles.length > 0 && !isRunActive) {
        selectFailedBtn.style.display = 'inline-flex';
        selectFailedBtn.disabled = isStartingRun;
      } else {
        selectFailedBtn.style.display = 'none';
      }
    }

    // 6. Selection Toolbar Buttons
    if (selectAllBtn) {
      const hasVisibleRunnable = filteredTests.some(isSpecRunnableForCurrentSelection);
      selectAllBtn.disabled = isRunActive || isStartingRun || !hasVisibleRunnable;
    }
    if (deselectAllBtn) {
      deselectAllBtn.disabled = isRunActive || isStartingRun || selectedCount === 0;
    }
    if (importUrlBtn) {
      importUrlBtn.disabled = isRunActive || isStartingRun || totalCount === 0;
    }

    // 7. Stop Execution Button
    if (stopExecutionBtn) {
      if (isStoppingRun) {
        stopExecutionBtn.disabled = true;
        stopExecutionBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Stopping...';
      } else if (isRunActive) {
        stopExecutionBtn.disabled = false;
        stopExecutionBtn.innerHTML = '<i class="fas fa-stop-circle"></i> Stop Execution';
      } else {
        stopExecutionBtn.disabled = true;
        stopExecutionBtn.innerHTML = '<i class="fas fa-stop-circle"></i> Stop Execution';
      }
    }

    // 8. Reset / Clear Reports Button
    if (resetDataBtn) {
      if (isResettingData) {
        resetDataBtn.disabled = true;
        resetDataBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Resetting...';
      } else {
        resetDataBtn.innerHTML = '<i class="fas fa-trash-alt"></i> Clear Reports / Reset Test Data';
        resetDataBtn.disabled = isRunActive || isStartingRun;
      }
    }
  }

  // ── Helpers ──
  function formatTestTitle(filename) {
    // Script name follows the portal domain when we know it (for example
    // saudi-arabia-eta.it.com); the file name stays visible as the sub-label.
    const domains = specDomainsMap[filename];
    if (Array.isArray(domains) && domains.length > 0) return domains[0];
    let name = filename.replace(/\.(spec|test)\.(ts|js)$/i, '');
    name = name.replace(/[-_]/g, ' ');
    return name.split(' ')
      .map(word => word ? word.charAt(0).toUpperCase() + word.slice(1) : '')
      .join(' ');
  }

  function escapeHtml(str) {
    // Coerce first: the report hub passes numbers (run numbers, counts) as well as strings.
    const s = str == null ? '' : String(str);
    return s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeExternalHref(url) {
    const raw = url == null ? '' : String(url).trim();
    return /^https?:\/\//i.test(raw) ? escapeHtml(raw) : '#';
  }

  function highlightText(text, keyword) {
    const escaped = escapeHtml(text);
    if (!keyword || !keyword.trim()) return escaped;

    const searchTerm = keyword.trim();
    const escapedKeyword = searchTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(${escapedKeyword})`, 'gi');

    return escaped.replace(regex, '<mark class="search-highlight">$1</mark>');
  }

  // ── Auto-Identified Sections Helpers ──
  function getDisabledSections() {
    return availableSections
      .filter((s) => !enabledSections.has(s.name))
      .map((s) => s.name);
  }

  // Status Check, Contact Us and Watch Page are Chromium desktop-only. The server enforces
  // this; the dashboard surfaces it so a mobile run does not look like it will execute them.
  function getMobileOnlyNote() {
    const devices = getSelectedDevices();
    const hasMobile = devices.some((d) => String(d).toLowerCase() !== 'desktop');
    if (!hasMobile) return '';
    const desktopOnly = ['Status Check', 'Contact Us', 'Watch Page'].filter((name) => enabledSections.has(name));
    if (desktopOnly.length === 0) return '';
    return `On mobile devices, ${desktopOnly.join(', ')} ${desktopOnly.length === 1 ? 'is' : 'are'} skipped (Chromium Desktop only).`;
  }

  // ── Section compatibility (Application Flow: everywhere; Contact Us/Watch Page: Chromium Desktop) ──
  function getCompatiblePairsForSection(sectionName, browsers, devices) {
    const info = sectionCompatibility[sectionName];
    if (info) {
      if (info.compatible === false) return [];
      if (Array.isArray(info.compatibleTargets) && info.compatibleTargets.length > 0) {
        return info.compatibleTargets;
      }
    }
    // Compatibility has not loaded yet: assume every selected combination until it has.
    return browsers.flatMap((browser) => devices.map((device) => ({ browser, device })));
  }

  // Executions that will actually start: per spec file, the unique browser/device pairs of its
  // selected sections, each section filtered by its own compatibility.
  function getPlannedExecutionCount() {
    const browsers = getSelectedBrowsers();
    const devices = getSelectedDevices();
    if (browsers.length === 0 || devices.length === 0) return 0;

    let total = 0;
    for (const file of selectedTests) {
      const sectionNames = Array.from(new Set((specSectionsMap[file] || []).map((t) => t.section)));
      const pairs = new Set();
      for (const name of sectionNames) {
        if (!enabledSections.has(name)) continue;
        getCompatiblePairsForSection(name, browsers, devices)
          .forEach((target) => pairs.add(`${target.browser}|${target.device}`));
      }
      total += pairs.size;
    }
    return total;
  }

  function getEnabledSections() {
    return Array.from(enabledSections);
  }

  function isTestOnLoginChecked() {
    return Boolean(testOnLoginMode && testOnLoginMode.checked);
  }

  function hasLoginSupportFor(testFile) {
    return Boolean(specLoginSupportedMap[testFile]);
  }

  function getEnabledSectionNames() {
    return availableSections
      .filter((sec) => enabledSections.has(sec.name))
      .map((sec) => sec.name);
  }

  function getSpecSectionInfo(testFile) {
    const specTests = specSectionsMap[testFile] || [];
    const distinctSections = Array.from(new Set(specTests.map((t) => t.section).filter(Boolean)));
    const matchingEnabled = distinctSections.filter((sec) => enabledSections.has(sec));
    const hasTargetConfig = getSelectedBrowsers().length > 0 && getSelectedDevices().length > 0;
    const runnableSections = hasTargetConfig
      ? matchingEnabled.filter((sec) => !(sectionCompatibility[sec] && sectionCompatibility[sec].compatible === false))
      : [];
    const enabledSectionNames = getEnabledSectionNames();
    const nothingToRun = runnableSections.length === 0;
    let blockNote = '';
    if (nothingToRun) {
      if (distinctSections.length === 0) {
        blockNote = 'No test blocks detected — cannot be selected';
      } else if (!hasTargetConfig) {
        blockNote = 'Select at least one browser and platform — cannot be selected';
      } else if (matchingEnabled.length === 0) {
        blockNote = `No ${enabledSectionNames.join(' / ') || 'active section'} block — cannot be selected`;
      } else {
        blockNote = `No ${enabledSectionNames.join(' / ') || 'active section'} block for the selected browser/platform — cannot be selected`;
      }
    }
    return { distinctSections, runnableSections, nothingToRun, blockNote };
  }

  function isSpecRunnableForSections(testFile) {
    return getSpecSectionInfo(testFile).runnableSections.length > 0;
  }

  function isSpecRunnableForCurrentSelection(testFile) {
    if (!isSpecRunnableForSections(testFile)) return false;
    // In Test on Login mode, scripts without a login test cannot be selected or run.
    if (isTestOnLoginChecked() && !hasLoginSupportFor(testFile)) return false;
    return true;
  }

  function getSelectionBlockMessage(testFile) {
    const sectionInfo = getSpecSectionInfo(testFile);
    if (sectionInfo.nothingToRun) {
      return `${sectionInfo.blockNote.replace(' — cannot be selected', '')}.`;
    }
    if (isTestOnLoginChecked() && !hasLoginSupportFor(testFile)) {
      return 'This script has no login test yet. Turn off Test on Login or choose a Login Ready script.';
    }
    return '';
  }

  function pruneUnrunnableSelectedTests() {
    let removed = 0;
    for (const testFile of Array.from(selectedTests)) {
      if (!isSpecRunnableForCurrentSelection(testFile)) {
        selectedTests.delete(testFile);
        removed++;
      }
    }
    return removed;
  }

  function notifyRemovedTests(removed, reason) {
    if (removed > 0) {
      showToast(`${removed} script${removed === 1 ? '' : 's'} removed from selection: ${reason}`, 'info');
    }
  }

  async function refreshCompatibility() {
    const sections = getEnabledSections();
    const browsers = getSelectedBrowsers();
    const devices = getSelectedDevices();
    const requestSeq = ++compatibilityRequestSeq;
    if (sections.length === 0) {
      sectionCompatibility = {};
      renderSectionCheckboxes();
      renderTestGrid();
      updateSummary();
      return;
    }
    try {
      const res = await fetch('/api/compatibility', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sections, browsers, devices }),
      });
      const data = await res.json();
      if (requestSeq !== compatibilityRequestSeq) return;
      const map = {};
      (data.sections || []).forEach((info) => { map[info.name] = info; });
      sectionCompatibility = map;
    } catch (_) {
      if (requestSeq !== compatibilityRequestSeq) return;
      sectionCompatibility = {};
    }
    const removed = pruneUnrunnableSelectedTests();
    // Always repaint cards: section/browser changes can add or clear blocked cards even when
    // no selected script was removed.
    renderTestGrid();
    renderSectionCheckboxes();
    updateSummary();
    notifyRemovedTests(removed, 'no compatible test blocks for the active sections.');
  }

  function scheduleCompatibilityRefresh() {
    if (compatibilityTimer) clearTimeout(compatibilityTimer);
    compatibilityTimer = setTimeout(() => {
      compatibilityTimer = null;
      refreshCompatibility();
    }, 120);
  }

  function defaultEnabledSections() {
    const set = new Set();
    const appFlow = availableSections.find((s) => /application/i.test(s.name) && !DISABLED_SECTIONS.has(s.name));
    if (appFlow) set.add(appFlow.name);
    // Only Application Flow is active on load. Contact Us, Status Check and Watch Page
    // must be explicitly ticked by the user before they run.
    if (set.size > 0) return set;
    {
      const first = availableSections.find((s) => !DISABLED_SECTIONS.has(s.name));
      if (first) set.add(first.name);
    }
    if (set.size === 0 && availableSections.length > 0) {
      set.add(availableSections[0].name);
    }
    return set;
  }

  let isBrowserDeviceLocked = false;
  let savedBrowserDeviceState = null;

  function updateBrowserDeviceLockState() {
    const restrictedSections = ['Status Check', 'Contact Us', 'Watch Page'];
    const hasRestricted = restrictedSections.some(sec => enabledSections.has(sec));

    const browserChromium = document.getElementById('browser-chromium');
    const browserFirefox = document.getElementById('browser-firefox');
    const browserWebkit = document.getElementById('browser-webkit');
    const deviceDesktop = document.getElementById('device-desktop');
    const deviceAndroid = document.getElementById('device-android');
    const deviceIos = document.getElementById('device-ios');
    const warningBanner = document.getElementById('configWarningBanner');

    if (hasRestricted) {
      if (!isBrowserDeviceLocked) {
        savedBrowserDeviceState = {
          chromium: browserChromium ? browserChromium.checked : true,
          firefox: browserFirefox ? browserFirefox.checked : false,
          webkit: browserWebkit ? browserWebkit.checked : false,
          desktop: deviceDesktop ? deviceDesktop.checked : true,
          android: deviceAndroid ? deviceAndroid.checked : false,
          ios: deviceIos ? deviceIos.checked : false,
        };
        isBrowserDeviceLocked = true;
      }
      if (browserChromium) { browserChromium.checked = true; browserChromium.disabled = true; }
      if (browserFirefox) { browserFirefox.checked = false; browserFirefox.disabled = true; }
      if (browserWebkit) { browserWebkit.checked = false; browserWebkit.disabled = true; }
      if (deviceDesktop) { deviceDesktop.checked = true; deviceDesktop.disabled = true; }
      if (deviceAndroid) { deviceAndroid.checked = false; deviceAndroid.disabled = true; }
      if (deviceIos) { deviceIos.checked = false; deviceIos.disabled = true; }
      if (warningBanner) { warningBanner.classList.remove('hidden'); }
    } else {
      if (browserChromium) { browserChromium.disabled = false; }
      if (browserFirefox) { browserFirefox.disabled = false; }
      if (browserWebkit) { browserWebkit.disabled = false; }
      if (deviceDesktop) { deviceDesktop.disabled = false; }
      if (deviceAndroid) { deviceAndroid.disabled = false; }
      if (deviceIos) { deviceIos.disabled = false; }
      if (isBrowserDeviceLocked && savedBrowserDeviceState) {
        if (browserChromium) browserChromium.checked = savedBrowserDeviceState.chromium;
        if (browserFirefox) browserFirefox.checked = savedBrowserDeviceState.firefox;
        if (browserWebkit) browserWebkit.checked = savedBrowserDeviceState.webkit;
        if (deviceDesktop) deviceDesktop.checked = savedBrowserDeviceState.desktop;
        if (deviceAndroid) deviceAndroid.checked = savedBrowserDeviceState.android;
        if (deviceIos) deviceIos.checked = savedBrowserDeviceState.ios;
        savedBrowserDeviceState = null;
      }
      isBrowserDeviceLocked = false;
      if (warningBanner) { warningBanner.classList.add('hidden'); }
    }
  }

  function toggleSection(sectionName) {
    if (DISABLED_SECTIONS.has(sectionName)) {
      showToast('This section is disabled and cannot be run.', 'warning');
      return;
    }
    if (enabledSections.has(sectionName)) {
      if (enabledSections.size === 1) {
        showToast('At least one section must remain enabled to run tests.', 'warning');
        return;
      }
      enabledSections.delete(sectionName);
    } else {
      enabledSections.add(sectionName);
    }
    updateBrowserDeviceLockState();
    const removed = pruneUnrunnableSelectedTests();
    renderSectionCheckboxes();
    renderTestGrid();
    updateSummary();
    scheduleCompatibilityRefresh();
    notifyRemovedTests(removed, 'no blocks in the active sections.');
    try { localStorage.setItem('enabledSections', JSON.stringify(Array.from(enabledSections))); } catch (_) {}
  }

  function selectAllSections() {
    availableSections.forEach((s) => {
      if (!DISABLED_SECTIONS.has(s.name)) enabledSections.add(s.name);
    });
    updateBrowserDeviceLockState();
    const removed = pruneUnrunnableSelectedTests();
    renderSectionCheckboxes();
    renderTestGrid();
    updateSummary();
    scheduleCompatibilityRefresh();
    notifyRemovedTests(removed, 'no compatible test blocks for the active sections.');
    try { localStorage.setItem('enabledSections', JSON.stringify(Array.from(enabledSections))); } catch (_) {}
  }

  function resetSections() {
    enabledSections = defaultEnabledSections();
    updateBrowserDeviceLockState();
    const removed = pruneUnrunnableSelectedTests();
    renderSectionCheckboxes();
    renderTestGrid();
    updateSummary();
    scheduleCompatibilityRefresh();
    notifyRemovedTests(removed, 'no blocks in the active sections.');
    try { localStorage.setItem('enabledSections', JSON.stringify(Array.from(enabledSections))); } catch (_) {}
  }

  function renderSectionCheckboxes() {
    if (!sectionCheckboxGroup) return;

    if (!availableSections || availableSections.length === 0) {
      sectionCheckboxGroup.innerHTML = '<span class="section-pills-loading">No sections detected</span>';
      if (sectionStatusBanner) sectionStatusBanner.classList.add('hidden');
      return;
    }

    sectionCheckboxGroup.innerHTML = availableSections.map((sec) => {
      const isDisabled = DISABLED_SECTIONS.has(sec.name);
      const isChecked = !isDisabled && enabledSections.has(sec.name);
      const compat = sectionCompatibility[sec.name];
      // A selected section with no compatible browser/platform combination is skipped; a
      // partially compatible one runs only on its supported combinations.
      const isIncompatible = isChecked && compat && compat.compatible === false;
      const isPartial = isChecked && compat && compat.compatible === true
        && Array.isArray(compat.skippedTargets) && compat.skippedTargets.length > 0;
      const compatClass = isIncompatible ? ' incompatible' : (isPartial ? ' partial' : '');
      const compatTitle = (isIncompatible || isPartial) && compat.reason ? ` — ${compat.reason}` : '';
      const compatNote = isIncompatible
        ? `<span class="section-pill-note">skipped</span>`
        : (isPartial ? `<span class="section-pill-note">limited</span>` : '');
      const baseTitle = isDisabled
        ? 'This section is disabled and cannot be run'
        : (isChecked ? 'Click to skip this section\'s test() blocks' : 'Click to run this section\'s test() blocks');
      return `
        <label class="section-checkbox-pill ${isDisabled ? 'disabled' : (isChecked ? 'active' : 'inactive')}${compatClass}" 
               data-section="${escapeHtml(sec.name)}" 
               title="${escapeHtml(baseTitle + compatTitle)}"
               ${isDisabled ? 'aria-disabled="true" style="opacity:0.5;cursor:not-allowed;pointer-events:none;"' : ''}>
          <input type="checkbox" value="${escapeHtml(sec.name)}" ${isChecked ? 'checked' : ''} ${isDisabled ? 'disabled' : ''}>
          <span class="section-check-icon"><i class="fas ${isDisabled ? 'fa-ban' : (isChecked ? (isIncompatible ? 'fa-forward' : 'fa-check') : 'fa-ban')}"></i></span>
          <span class="section-pill-label">${escapeHtml(sec.name)}</span>
          ${compatNote}
          <span class="section-pill-count" title="${sec.count} test() blocks across ${sec.specCount} spec file(s)">${sec.count}</span>
        </label>
      `;
    }).join('');

    // Attach click listeners to section pills
    sectionCheckboxGroup.querySelectorAll('.section-checkbox-pill').forEach((pill) => {
      pill.addEventListener('click', (e) => {
        e.preventDefault();
        const secName = pill.getAttribute('data-section');
        if (secName) toggleSection(secName);
      });
    });

    // Update status banner
    if (sectionStatusBanner && sectionStatusText) {
      const disabled = getDisabledSections();
      const mobileNote = getMobileOnlyNote();
      const compatNotes = availableSections
        .filter((sec) => enabledSections.has(sec.name))
        .map((sec) => sectionCompatibility[sec.name])
        .filter((info) => info && info.reason)
        .map((info) => `${info.name}: ${info.reason}`);
      if (disabled.length > 0 || mobileNote || compatNotes.length > 0) {
        sectionStatusBanner.classList.remove('hidden', 'all-active');
        const skipPart = disabled.length > 0
          ? `<strong>Skipping ${disabled.length} Section${disabled.length === 1 ? '' : 's'}:</strong> ${escapeHtml(disabled.join(', '))} — its test() blocks are skipped; all remaining test() blocks run normally.`
          : '';
        const compatPart = compatNotes.length > 0
          ? `<strong>Browser/platform limits:</strong> ${escapeHtml(compatNotes.join(' '))}`
          : '';
        sectionStatusText.innerHTML = skipPart + compatPart + (mobileNote ? `<span class="section-mobile-note">${escapeHtml(mobileNote)}</span>` : '');
      } else {
        sectionStatusBanner.classList.add('hidden');
      }
    }
  }

  // ── Traffic-light dots: pass / stale (code changed) / fail / not run ──
  // The ledger may still record finer reasons ("partial", "incomplete"), which map to the
  // four UI dot states (partial is amber like stale; incomplete falls back to not-run).
  const STATUS_DOT_STATE = { partial: 'stale', incomplete: 'not-run' };

  function paintStatusDots() {
    if (!testList) return;
    testList.querySelectorAll('.test-card').forEach((card) => {
      const testFile = card.getAttribute('data-file');
      const statuses = specStatusMap[testFile] || {};
      card.querySelectorAll('.test-section-tag').forEach((tag) => {
        const sec = tag.getAttribute('data-section');
        const status = statuses[sec] || { state: 'not-run', detail: 'Not run yet' };
        const dot = tag.querySelector('.status-dot');
        if (!dot) return;
        const state = STATUS_DOT_STATE[status.state] || status.state;
        dot.className = `status-dot status-dot-${state}`;
        // Keep the browser/platform limit visible when the 20s status poll repaints the dots.
        const compat = sectionCompatibility[sec];
        const title = `${sec}: ${status.detail}${compat && compat.reason ? ` — ${compat.reason}` : ''}`;
        dot.title = title;
        tag.title = title;
      });
    });
  }

  async function refreshStatuses() {
    try {
      const res = await fetch('/api/tests');
      const data = await res.json();
      specStatusMap = data.statuses || {};
      paintStatusDots();
    } catch (err) {
      /* keep the last known dots on a transient failure */
    }
  }

  // ── Fetch tests & detected sections from API ──
  async function loadTests() {
    try {
      const res = await fetch('/api/tests');
      const data = await res.json();
      allTests = data.tests || [];
      availableSections = data.sections || [];
      specSectionsMap = data.specMap || {};
      specDomainsMap = data.domains || {};
      specLoginSupportedMap = data.loginSupported || {};
      if (isTestOnLoginChecked()) pruneUnrunnableSelectedTests();
      specStatusMap = data.statuses || {};
      if (data.loginConfig) {
        currentLoginConfig = data.loginConfig;
        updateLoginStatusBadge();
      }
      // Restore previously chosen sections from localStorage when still valid, otherwise default
      // to Application Flow only.
      let restored = false;
      try {
        const saved = JSON.parse(localStorage.getItem('enabledSections') || 'null');
        if (Array.isArray(saved) && saved.length > 0 && availableSections.length > 0) {
          // Only Application Flow is restored on load; Contact Us, Status Check and Watch Page
        // must be (re)selected by the user each session.
        const valid = saved.filter((name) => availableSections.some((s) => s.name === name) && /application/i.test(name));
          if (valid.length > 0) {
            valid.forEach((name) => enabledSections.add(name));
            restored = true;
          }
        }
      } catch (_) {}
      if (!restored && enabledSections.size === 0 && availableSections.length > 0) {
        defaultEnabledSections().forEach((s) => enabledSections.add(s));
      } else {
        // If new sections were discovered, activate only Application Flow (if not manually cleared)
        availableSections.forEach((s) => {
          if (!enabledSections.has(s.name) && !DISABLED_SECTIONS.has(s.name) && /application/i.test(s.name)) {
            // Only Application Flow is auto-activated for newly discovered sections;
            // Contact Us, Status Check and Watch Page stay off until the user ticks them.
            enabledSections.add(s.name);
          }
        });
      }

      updateBrowserDeviceLockState();
      renderSectionCheckboxes();
      renderTestGrid();
      updateSummary();
      refreshCompatibility();
    } catch (err) {
      console.error('Failed to load tests:', err);
      if (testList) {
        testList.innerHTML = `<div class="error-state"><p>Error loading tests: ${escapeHtml(err.message)}</p></div>`;
      }
    } finally {
      updateButtonStates();
    }
  }

  function getFilteredTests() {
    if (!currentSearchTerm.trim()) return allTests;
    const term = currentSearchTerm.toLowerCase().trim();
    return allTests.filter(test => {
      const title = formatTestTitle(test).toLowerCase();
      const filename = test.toLowerCase();
      return title.includes(term) || filename.includes(term);
    });
  }

  function renderTestGrid() {
    if (!testList) return;

    const filteredTests = getFilteredTests();

    // Update statistics
    if (statTotal) statTotal.textContent = allTests.length.toString();
    if (statSelected) statSelected.textContent = selectedTests.size.toString();

    if (currentSearchTerm.trim()) {
      if (statFiltered) statFiltered.textContent = filteredTests.length.toString();
      if (statFilteredPill) statFilteredPill.classList.remove('hidden');
      if (clearSearchBtn) clearSearchBtn.classList.remove('hidden');
    } else {
      if (statFilteredPill) statFilteredPill.classList.add('hidden');
      if (clearSearchBtn) clearSearchBtn.classList.add('hidden');
    }

    if (allTests.length === 0) {
      testList.innerHTML = '<div class="empty-state"><i class="fas fa-folder-open"></i><p>No spec files found in configured test directory</p></div>';
      updateButtonStates();
      return;
    }

    if (filteredTests.length === 0) {
      testList.innerHTML = `
        <div class="no-results-state">
          <div class="no-results-icon"><i class="fas fa-search-minus"></i></div>
          <h4>No tests found</h4>
          <p>No matching test scripts found for "<strong>${escapeHtml(currentSearchTerm)}</strong>".</p>
          <button class="btn btn-sm btn-secondary" id="resetSearchBtn"><i class="fas fa-undo"></i> Clear Filter</button>
        </div>
      `;
      const resetBtn = document.getElementById('resetSearchBtn');
      if (resetBtn) {
        resetBtn.addEventListener('click', () => {
          if (testSearch) testSearch.value = '';
          currentSearchTerm = '';
          renderTestGrid();
        });
      }
      updateButtonStates();
      return;
    }

    testList.innerHTML = filteredTests.map(test => {
      const isSelected = selectedTests.has(test);
      const titleFormatted = formatTestTitle(test);
      const titleHighlighted = highlightText(titleFormatted, currentSearchTerm);
      const filenameHighlighted = highlightText(test, currentSearchTerm);

      // Distinct sections inside this spec file. Only the enabled sections' test blocks run.
      // A spec with none of them cannot be selected, so its card says why.
      const { distinctSections, nothingToRun, blockNote } = getSpecSectionInfo(test);
      let sectionBadgesHtml = '';
      if (distinctSections.length > 0) {
        sectionBadgesHtml = `
          <div class="section-badges-container">
            ${distinctSections.map(sec => {
              const isEnabled = enabledSections.has(sec);
              const info = sectionCompatibility[sec];
              // Selected but no selected browser/platform can run it: skip with the reason.
              const isIncompatible = isEnabled && info && info.compatible === false;
              const isLimited = isEnabled && !isIncompatible && info && info.reason;
              const status = (specStatusMap[test] || {})[sec] || { state: 'not-run', detail: 'Not run yet' };
              // Four states only: pass / stale (code changed) / fail / not run.
              const state = STATUS_DOT_STATE[status.state] || status.state;
              const compatNote = (isIncompatible || isLimited) && info.reason ? ` — ${info.reason}` : '';
              const statusTitle = `${sec}: ${isIncompatible ? `Skipped — ${info.reason}` : status.detail}${compatNote && !isIncompatible ? compatNote : ''}`;
              // The icon describes the section's state, not merely that it is enabled:
              // a tick used to be printed for unrun/failing sections, which read as "passed".
              const stateIcon = !isEnabled || isIncompatible
                ? 'fa-forward'
                : state === 'pass'
                  ? 'fa-check'
                  : state === 'fail'
                    ? 'fa-xmark'
                    : state === 'stale'
                      ? 'fa-clock-rotate-left'
                      : 'fa-minus';
              return `<span class="test-section-tag ${isEnabled && !isIncompatible ? 'active' : 'skipped'}" data-section="${escapeHtml(sec)}" title="${escapeHtml(statusTitle)}">
                <span class="status-dot status-dot-${state}" title="${escapeHtml(statusTitle)}"></span>
                <i class="fas ${stateIcon}"></i> ${escapeHtml(sec)}${isEnabled && !isIncompatible ? '' : ' (Skipped)'}
              </span>`;
            }).join('')}
          </div>
        `;
      }

      const isLoginModeChecked = isTestOnLoginChecked();
      const hasLoginSupport = hasLoginSupportFor(test);
      const loginBlocked = isLoginModeChecked && !hasLoginSupport && !nothingToRun;
      const cardBlocked = nothingToRun || loginBlocked;

      return `
        <div class="test-card ${isSelected ? 'selected' : ''}${nothingToRun ? ' no-runnable' : ''}${loginBlocked ? ' login-blocked' : ''}" 
             data-file="${escapeHtml(test)}" 
             role="checkbox" 
             aria-checked="${isSelected}" 
             aria-disabled="${cardBlocked}" 
             tabindex="0"
             title="${escapeHtml(titleFormatted)} (${escapeHtml(test)})">
          <div class="test-card-checkbox">
            <i class="fas ${isSelected ? 'fa-check' : ''}"></i>
          </div>
          <div class="test-card-content">
            <div class="test-card-title">${titleHighlighted}${hasLoginSupport ? '<span class="login-ready-badge" title="This website has a login step ready for Test on Login"><i class="fas fa-user-check"></i> Login Ready</span>' : ''}</div>
            <div class="test-card-filename"><i class="far fa-file-code"></i> ${filenameHighlighted}</div>
            ${sectionBadgesHtml}
            ${nothingToRun
              ? `<div class="test-card-note"><i class="fas fa-circle-info"></i> ${escapeHtml(blockNote)}</div>`
              : loginBlocked
                ? `<div class="test-card-note login-pending-note"><i class="fas fa-user-slash"></i> Login not set up yet — cannot be selected with Test on Login</div>`
                : ''}
          </div>
        </div>
      `;
    }).join('');

    // Attach click & keyboard listeners to test cards
    testList.querySelectorAll('.test-card').forEach(card => {
      const testFile = card.getAttribute('data-file');

      const toggleCard = () => {
        if (selectedTests.has(testFile)) {
          selectedTests.delete(testFile);
        } else {
          if (!isSpecRunnableForCurrentSelection(testFile)) {
            showToast(getSelectionBlockMessage(testFile), 'info');
            return;
          }
          selectedTests.add(testFile);
        }
        renderTestGrid();
        updateSummary();
      };

      card.addEventListener('click', toggleCard);

      card.addEventListener('keydown', (e) => {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          toggleCard();
        }
      });
    });

    updateButtonStates();
  }

  // ── Search filter listener ──
  if (testSearch) {
    testSearch.addEventListener('input', (e) => {
      currentSearchTerm = e.target.value;
      renderTestGrid();
    });
  }

  if (clearSearchBtn) {
    clearSearchBtn.addEventListener('click', () => {
      if (testSearch) testSearch.value = '';
      currentSearchTerm = '';
      renderTestGrid();
    });
  }

  // ── Selection Buttons ──
  if (selectAllBtn) {
    selectAllBtn.addEventListener('click', () => {
      if (isRunActive || isStartingRun) return;
      const visibleTests = getFilteredTests();
      const selectableTests = visibleTests.filter(isSpecRunnableForCurrentSelection);
      selectableTests.forEach(t => selectedTests.add(t));
      const blockedByLogin = isTestOnLoginChecked()
        ? visibleTests.filter((t) => isSpecRunnableForSections(t) && !hasLoginSupportFor(t)).length
        : 0;
      const blockedBySection = visibleTests.filter((t) => !isSpecRunnableForSections(t)).length;
      renderTestGrid();
      updateSummary();
      const skippedParts = [];
      if (blockedByLogin > 0) skippedParts.push(`${blockedByLogin} without login`);
      if (blockedBySection > 0) skippedParts.push(`${blockedBySection} with no matching section blocks`);
      if (skippedParts.length > 0) {
        showToast(`Select All skipped ${skippedParts.join(' and ')}.`, 'info');
      }
    });
  }

  if (deselectAllBtn) {
    deselectAllBtn.addEventListener('click', () => {
      if (isRunActive || isStartingRun) return;
      selectedTests.clear();
      renderTestGrid();
      updateSummary();
    });
  }

  // ── Import from URL ──
  function normalizeImportHost(value) {
    let s = String(value || '').trim().toLowerCase();
    if (!s || s.startsWith('#')) return '';
    s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/^\/\//, '');
    s = s.split(/[/?#]/)[0];
    s = s.replace(/^www\./, '').replace(/:\d+$/, '');
    if (!s || !/^[a-z0-9.-]+$/.test(s)) return '';
    return s;
  }

  function importDomainMatches(domain, token) {
    if (!domain || !token) return false;
    // Exact host, or short text as a prefix (lao-evisa -> lao-evisa.com).
    if (domain === token || domain.startsWith(token)) return true;
    // A full domain also matches a subdomain host (djibouti-evisa.com -> online.djibouti-evisa.com).
    if (token.includes('.') && domain.endsWith('.' + token)) return true;
    return false;
  }

  function getImportUrlMatches() {
    const rawText = importUrlInput ? importUrlInput.value : '';
    // One per line, but pasted lists with commas or extra spaces work too.
    const rawTokens = rawText.split(/[\s,;]+/);
    const tokens = [];
    const seen = new Set();
    for (const raw of rawTokens) {
      const token = normalizeImportHost(raw);
      if (!token || seen.has(token)) continue;
      seen.add(token);
      tokens.push(token);
    }
    const matchedMap = new Map();
    const unmatched = [];
    for (const token of tokens) {
      let hits = 0;
      for (const test of allTests) {
        const domains = specDomainsMap[test] || [];
        if (domains.some((d) => importDomainMatches(d, token))) {
          hits++;
          if (!matchedMap.has(test)) matchedMap.set(test, []);
          matchedMap.get(test).push(token);
        }
      }
      if (hits === 0) unmatched.push(token);
    }
    const matchedTests = allTests.filter((t) => matchedMap.has(t));
    return { tokens, matchedTests, matchedMap, unmatched };
  }

  function renderImportUrlResults() {
    if (!importUrlResults || !importUrlSummary) return;
    const { tokens, matchedTests, matchedMap, unmatched } = getImportUrlMatches();
    const runnableTests = matchedTests.filter(isSpecRunnableForCurrentSelection);
    const alreadySelectedCount = runnableTests.filter((t) => selectedTests.has(t)).length;
    const newCount = runnableTests.length - alreadySelectedCount;
    const setButtons = () => {
      if (importUrlSelectBtn) {
        importUrlSelectBtn.disabled = isRunActive || isStartingRun || runnableTests.length === 0;
        importUrlSelectBtn.innerHTML = `<i class="fas fa-check"></i> Replace Selection${runnableTests.length ? ` (${runnableTests.length})` : ''}`;
      }
      if (importUrlAddBtn) {
        importUrlAddBtn.disabled = isRunActive || isStartingRun || newCount === 0;
        importUrlAddBtn.title = newCount === 0 && runnableTests.length > 0
          ? 'All matched runnable scripts are already selected'
          : 'Add matched scripts to the current selection';
        importUrlAddBtn.innerHTML = `<i class="fas fa-plus"></i> Add to Selection${newCount ? ` (${newCount})` : ''}`;
      }
    };
    if (tokens.length === 0) {
      importUrlSummary.textContent = 'Paste URLs on the left to see matching scripts.';
      importUrlResults.innerHTML = '<div class="import-url-empty"><i class="fas fa-arrow-left"></i> Paste a list of URLs or domains to match scripts.</div>';
      setButtons();
      return;
    }
    importUrlSummary.textContent = `${matchedTests.length} script${matchedTests.length === 1 ? '' : 's'} matched · ${runnableTests.length} runnable · ${alreadySelectedCount} already selected · ${tokens.length - unmatched.length}/${tokens.length} URL${tokens.length === 1 ? '' : 's'} matched`;
    let html = '';
    if (matchedTests.length === 0) {
      html += '<div class="import-url-empty"><i class="fas fa-circle-info"></i> No script matches these URLs.</div>';
    } else {
      html += matchedTests.map((test) => {
        const domains = specDomainsMap[test] || [];
        const matchedTokens = matchedMap.get(test) || [];
        const runnable = isSpecRunnableForCurrentSelection(test);
        const isSelected = runnable && selectedTests.has(test);
        let badge = '';
        if (!runnable) {
          const reason = isTestOnLoginChecked() && !hasLoginSupportFor(test)
            ? 'Skipped: login not ready'
            : 'Skipped: no runnable section for current selection';
          badge = `<span class="import-url-item-badge skipped">${escapeHtml(reason)}</span>`;
        } else if (isSelected) {
          badge = '<span class="import-url-item-badge selected">✓ Already selected</span>';
        } else {
          badge = '<span class="import-url-item-badge new">New</span>';
        }
        return `<div class="import-url-item${runnable ? '' : ' skipped'}${isSelected ? ' already-selected' : ''}">
          <div class="import-url-item-title">${escapeHtml(formatTestTitle(test))}${badge}</div>
          <div class="import-url-item-file"><i class="far fa-file-code"></i> ${escapeHtml(test)}</div>
          <div class="import-url-item-meta"><span class="import-url-domain">${escapeHtml(domains.join(', ') || 'no domain')}</span> · matched: ${escapeHtml(matchedTokens.join(', '))}</div>
        </div>`;
      }).join('');
    }
    if (unmatched.length) {
      html += `<div class="import-url-unmatched"><i class="fas fa-exclamation-triangle"></i> No script found for: ${escapeHtml(unmatched.join(', '))}</div>`;
    }
    importUrlResults.innerHTML = html;
    setButtons();
  }

  function openImportUrlModal() {
    if (!importUrlModal) return;
    if (isRunActive || isStartingRun) {
      showToast('Wait for the current run to finish before changing the selection.', 'info');
      return;
    }
    if (importUrlInput) importUrlInput.value = '';
    renderImportUrlResults();
    importUrlModal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    setTimeout(() => { if (importUrlInput) importUrlInput.focus(); }, 0);
  }

  function closeImportUrlModal() {
    if (!importUrlModal) return;
    importUrlModal.classList.add('hidden');
    document.body.style.overflow = '';
  }

  if (importUrlBtn) importUrlBtn.addEventListener('click', openImportUrlModal);
  if (closeImportUrlModalBtn) closeImportUrlModalBtn.addEventListener('click', closeImportUrlModal);
  if (cancelImportUrlBtn) cancelImportUrlBtn.addEventListener('click', closeImportUrlModal);
  if (importUrlModal) {
    importUrlModal.addEventListener('click', (e) => {
      if (e.target === importUrlModal) closeImportUrlModal();
    });
  }
  if (importUrlInput) importUrlInput.addEventListener('input', renderImportUrlResults);

  function applyImportUrlMatches(mode) {
    if (isRunActive || isStartingRun) return;
    const { matchedTests, unmatched } = getImportUrlMatches();
    if (matchedTests.length === 0) return;
    if (mode === 'replace') selectedTests.clear();
    let added = 0;
    let already = 0;
    let blocked = 0;
    for (const test of matchedTests) {
      if (!isSpecRunnableForCurrentSelection(test)) {
        blocked++;
      } else if (selectedTests.has(test)) {
        already++;
      } else {
        selectedTests.add(test);
        added++;
      }
    }
    closeImportUrlModal();
    renderTestGrid();
    updateSummary();
    const parts = [mode === 'replace'
      ? `${added} script${added === 1 ? '' : 's'} selected from URL list (replaced selection)`
      : `${added} script${added === 1 ? '' : 's'} added from URL list`];
    if (mode !== 'replace' && already > 0) parts.push(`${already} already selected`);
    if (blocked > 0) parts.push(`${blocked} skipped (no runnable section or login not ready)`);
    if (unmatched.length > 0) parts.push(`${unmatched.length} URL${unmatched.length === 1 ? '' : 's'} matched no script`);
    showToast(parts.join(' · '), added > 0 ? 'success' : 'info');
  }

  if (importUrlSelectBtn) {
    importUrlSelectBtn.addEventListener('click', () => applyImportUrlMatches('replace'));
  }
  if (importUrlAddBtn) {
    importUrlAddBtn.addEventListener('click', () => applyImportUrlMatches('add'));
  }

  if (selectAllSectionsBtn) {
    selectAllSectionsBtn.addEventListener('click', (e) => {
      e.preventDefault();
      selectAllSections();
    });
  }

  if (resetSectionsBtn) {
    resetSectionsBtn.addEventListener('click', (e) => {
      e.preventDefault();
      resetSections();
    });
  }

  function getBrowserUnavailableMessage(browserName, health) {
    const name = String(browserName || '');
    if (!health || health.apiReachable === false) {
      return `${name} engine status cannot be checked because the backend is unreachable.`;
    }
    if (name === 'Chromium' && !health.chromiumInstalled) {
      return 'Chromium engine is not installed. Install it with: npx playwright install chromium';
    }
    if (name === 'Firefox' && !health.firefoxInstalled) {
      return 'Firefox engine is not installed. Install it with: npx playwright install firefox';
    }
    if (name === 'WebKit' && !health.webkitInstalled) {
      return 'WebKit engine is not installed. Install it with: npx playwright install webkit';
    }
    return '';
  }

  function updateEngineAvailabilityUI(health) {
    document.querySelectorAll('.browser-checkbox').forEach((cb) => {
      const label = cb.closest('.checkbox-label');
      if (!label) return;
      const msg = getBrowserUnavailableMessage(cb.value, health);
      let badge = label.querySelector('.engine-missing-badge');
      if (msg) {
        label.classList.add('engine-unavailable');
        label.title = msg;
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'engine-missing-badge';
          label.appendChild(badge);
        }
        badge.textContent = 'Not installed';
      } else {
        label.classList.remove('engine-unavailable');
        label.removeAttribute('title');
        if (badge) badge.remove();
      }
    });
  }

  // Listen to configuration checkboxes
  document.querySelectorAll('.browser-checkbox, .device-checkbox').forEach(cb => {
    cb.addEventListener('change', async () => {
      if (cb.classList.contains('browser-checkbox') && cb.checked) {
        let health = currentHealthData;
        if (!health) {
          try {
            const res = await fetch('/api/health-check');
            if (res.ok) {
              health = await res.json();
              renderHealthStatus(health);
            }
          } catch (_) {}
        }
        const unavailableMsg = getBrowserUnavailableMessage(cb.value, health);
        if (unavailableMsg) {
          cb.checked = false;
          showToast(unavailableMsg, 'error');
          updateSummary();
          return;
        }
      }
      const removed = pruneUnrunnableSelectedTests();
      renderTestGrid();
      updateSummary();
      scheduleCompatibilityRefresh();
      notifyRemovedTests(removed, 'no compatible test blocks for the active sections.');
    });
  });

  function getSelectedBrowsers() {
    return Array.from(document.querySelectorAll('.browser-checkbox:checked')).map(cb => cb.value);
  }

  function getSelectedDevices() {
    return Array.from(document.querySelectorAll('.device-checkbox:checked')).map(cb => cb.value);
  }

  function updateSummary() {
    const browsers = getSelectedBrowsers();
    const devices = getSelectedDevices();
    const testCountNum = selectedTests.size;

    if (summaryTests) summaryTests.textContent = `${testCountNum} Test${testCountNum === 1 ? '' : 's'}`;
    // Long name lists collapse to "N selected" (names in the tooltip) so the bar stays one row.
    const formatSelection = (names) => {
      if (names.length === 0) return 'None';
      const joined = names.join(', ');
      return joined.length <= 18 ? `${names.length} (${joined})` : `${names.length} selected`;
    };
    if (summaryBrowsers) {
      summaryBrowsers.textContent = formatSelection(browsers);
      summaryBrowsers.title = browsers.join(', ') || 'None selected';
    }
    if (summaryDevices) {
      summaryDevices.textContent = formatSelection(devices);
      summaryDevices.title = devices.join(', ') || 'None selected';
    }

    // Count only executions with a compatible browser/platform for each section, so the
    // equation never promises Contact Us runs on Firefox/Android.
    const totalExecs = getPlannedExecutionCount();
    const disabledList = getDisabledSections();
    if (summaryEquation) {
      const incompatibleNames = availableSections
        .filter((sec) => enabledSections.has(sec.name) && sectionCompatibility[sec.name] && sectionCompatibility[sec.name].compatible === false)
        .map((sec) => sec.name);
      // Structured equation: numbers accent-coloured, the total in a pill that stays glued to the "=".
      const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      const part = (value, label) => `<span><span class="eq-num">${value}</span> ${label}</span>`;
      summaryEquation.innerHTML =
        part(testCountNum, testCountNum === 1 ? 'Test' : 'Tests') +
        `<span class="eq-op">×</span>${part(browsers.length, browsers.length === 1 ? 'Engine' : 'Engines')}` +
        `<span class="eq-op">×</span>${part(devices.length, devices.length === 1 ? 'Platform' : 'Platforms')}` +
        `<span class="eq-result"><span class="eq-op">=</span><span class="eq-total">${totalExecs} ${totalExecs === 1 ? 'Execution' : 'Executions'}</span></span>`;

      // Notes stay short chips beside the title; the wording behind them lives in the tooltip.
      const summaryNote = document.getElementById('summaryNote');
      if (summaryNote) {
        const chips = [];
        if (disabledList.length > 0) {
          chips.push(`<span class="target-note" title="Skipped sections: ${esc(disabledList.join(', '))}">${disabledList.length} section${disabledList.length === 1 ? '' : 's'} off</span>`);
        }
        if (incompatibleNames.length > 0) {
          chips.push(`<span class="target-note target-note-muted" title="${esc(incompatibleNames.join(', '))} — not supported on the selected browsers">${incompatibleNames.length} skipped</span>`);
        }
        summaryNote.innerHTML = chips.join('');
      }

      // Tests picked but nothing schedulable is a conflict worth warning about; an empty
      // selection is simply the initial state.
      const targetPanel = document.getElementById('summaryTargetPanel');
      if (targetPanel) targetPanel.classList.toggle('target-empty', testCountNum > 0 && totalExecs === 0);
    }

    updateButtonStates();
  }

  // ── Helper to read current Timeout Settings ──
  function getTimeoutSettings() {
    // 1. Test Timeout
    const testPreset = document.getElementById('testTimeoutPreset')?.value;
    let testTimeout = 300000;
    if (testPreset === 'custom') {
      const customSec = parseFloat(document.getElementById('testTimeoutCustom')?.value || '300');
      testTimeout = Math.max(5000, isNaN(customSec) ? 300000 : Math.round(customSec * 1000));
    } else if (testPreset) {
      testTimeout = parseInt(testPreset, 10) || 300000;
    }

    // 2. Action Timeout
    const actionPreset = document.getElementById('actionTimeoutPreset')?.value;
    let actionTimeout = 15000;
    if (actionPreset === 'custom') {
      const customSec = parseFloat(document.getElementById('actionTimeoutCustom')?.value || '15');
      actionTimeout = Math.max(1000, isNaN(customSec) ? 15000 : Math.round(customSec * 1000));
    } else if (actionPreset) {
      actionTimeout = parseInt(actionPreset, 10) || 15000;
    }

    // 3. Navigation Timeout
    const navPreset = document.getElementById('navigationTimeoutPreset')?.value;
    let navigationTimeout = 30000;
    if (navPreset === 'custom') {
      const customSec = parseFloat(document.getElementById('navigationTimeoutCustom')?.value || '30');
      navigationTimeout = Math.max(1000, isNaN(customSec) ? 30000 : Math.round(customSec * 1000));
    } else if (navPreset) {
      navigationTimeout = parseInt(navPreset, 10) || 30000;
    }

    // 4. Assertion Timeout
    const assertPreset = document.getElementById('assertionTimeoutPreset')?.value;
    let assertionTimeout = 15000;
    if (assertPreset === 'custom') {
      const customSec = parseFloat(document.getElementById('assertionTimeoutCustom')?.value || '15');
      assertionTimeout = Math.max(500, isNaN(customSec) ? 15000 : Math.round(customSec * 1000));
    } else if (assertPreset) {
      assertionTimeout = parseInt(assertPreset, 10) || 15000;
    }

    return {
      testTimeout,
      actionTimeout,
      navigationTimeout,
      assertionTimeout,
    };
  }

  function setupTimeoutControls() {
    const configs = [
      {
        selectId: 'testTimeoutPreset',
        wrapId: 'testTimeoutCustomWrap',
        inputId: 'testTimeoutCustom',
        badgeId: 'testTimeoutBadge',
        formatBadge: (val, isCustom) => {
          if (isCustom) return `${val}s (Custom)`;
          const ms = parseInt(val, 10);
          const min = Math.round(ms / 60000);
          return min >= 1 && ms % 60000 === 0 ? `${min} min` : `${Math.round(ms / 1000)}s`;
        }
      },
      {
        selectId: 'actionTimeoutPreset',
        wrapId: 'actionTimeoutCustomWrap',
        inputId: 'actionTimeoutCustom',
        badgeId: 'actionTimeoutBadge',
        formatBadge: (val, isCustom) => {
          if (isCustom) return `${val}s (Custom)`;
          return `${Math.round(parseInt(val, 10) / 1000)}s`;
        }
      },
      {
        selectId: 'navigationTimeoutPreset',
        wrapId: 'navigationTimeoutCustomWrap',
        inputId: 'navigationTimeoutCustom',
        badgeId: 'navigationTimeoutBadge',
        formatBadge: (val, isCustom) => {
          if (isCustom) return `${val}s (Custom)`;
          return `${Math.round(parseInt(val, 10) / 1000)}s`;
        }
      },
      {
        selectId: 'assertionTimeoutPreset',
        wrapId: 'assertionTimeoutCustomWrap',
        inputId: 'assertionTimeoutCustom',
        badgeId: 'assertionTimeoutBadge',
        formatBadge: (val, isCustom) => {
          if (isCustom) return `${val}s (Custom)`;
          return `${Math.round(parseInt(val, 10) / 1000)}s`;
        }
      },
    ];

    configs.forEach(cfg => {
      const select = document.getElementById(cfg.selectId);
      const wrap = document.getElementById(cfg.wrapId);
      const input = document.getElementById(cfg.inputId);
      const badge = document.getElementById(cfg.badgeId);
      if (!select || !wrap || !input || !badge) return;

      const updateState = () => {
        if (select.value === 'custom') {
          wrap.classList.remove('hidden');
          const val = input.value || '0';
          badge.textContent = cfg.formatBadge(val, true);
        } else {
          wrap.classList.add('hidden');
          badge.textContent = cfg.formatBadge(select.value, false);
        }
      };

      select.addEventListener('change', () => {
        updateState();
        if (select.value === 'custom') {
          input.focus();
          input.select();
        }
      });

      input.addEventListener('input', () => {
        if (select.value === 'custom') {
          badge.textContent = cfg.formatBadge(input.value || '0', true);
        }
      });

      updateState();
    });
  }

  // ── Start Execution ──
  async function startRun(rawTestFiles) {
    if (isRunActive || isStartingRun || !rawTestFiles || rawTestFiles.length === 0) return;
    const testFiles = rawTestFiles.filter(isSpecRunnableForCurrentSelection);
    if (testFiles.length === 0) {
      const blockedByLogin = isTestOnLoginChecked() && rawTestFiles.some((f) => isSpecRunnableForSections(f) && !hasLoginSupportFor(f));
      showToast(blockedByLogin
        ? 'None of the selected scripts have a login test yet. Turn off Test on Login or select Login Ready scripts.'
        : 'No test scripts contain blocks for the currently selected sections.', 'warning');
      return;
    }

    isStartingRun = true;
    updateButtonStates();

    const browsers = getSelectedBrowsers();
    const devices = getSelectedDevices();
    const unavailableBrowserMsg = browsers.map((b) => getBrowserUnavailableMessage(b, currentHealthData)).find(Boolean);
    if (unavailableBrowserMsg) {
      isStartingRun = false;
      updateButtonStates();
      showToast(unavailableBrowserMsg, 'error');
      return;
    }
    const rawRetries = parseInt(document.getElementById('retryCount')?.value ?? '0', 10);
    const retries = Number.isNaN(rawRetries) ? 0 : Math.min(10, Math.max(0, rawRetries));
    const rawBatchSize = parseInt(document.getElementById('batchSize')?.value || '5', 10);
    const batchSize = isNaN(rawBatchSize) ? 5 : Math.min(10, Math.max(1, rawBatchSize));
    const headless = document.getElementById('headlessMode')?.checked ?? true;
    const testOnLogin = Boolean(testOnLoginMode?.checked);
    const popupCheckEnabled = Boolean(popupCheckMode?.checked);
    // Contact Us is a run section ("Test Sections" -> Contact Us), not a config switch: the
    // inline after-run submission this flag used to trigger is gone.
    const contactUsEnabled = false;
    const timeouts = getTimeoutSettings();

    if (testOnLogin && currentLoginConfig && !currentLoginConfig.configured) {
      isStartingRun = false;
      updateButtonStates();
      showToast('Please configure Login Settings before running with Test on Login enabled.', 'warning');
      openLoginConfigModal();
      return;
    }

    try {
      const res = await fetch('/api/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          testFiles,
          browsers,
          devices,
          retries,
          headless,
          contactUsEnabled,
          testOnLogin,
          popupCheckEnabled,
          batchSize,
          timeouts,
          disabledSections: getDisabledSections(),
          enabledSections: getEnabledSections(),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        showToast('Failed to start run: ' + (data.error || `HTTP ${res.status}`), 'error');
        if (data.code === 'LOGIN_NOT_CONFIGURED') {
          openLoginConfigModal();
        }
        isStartingRun = false;
        updateButtonStates();
        return;
      }

      const sectionSkips = Array.isArray(data.sectionSkips) ? data.sectionSkips : [];
      if (sectionSkips.length > 0) {
        showToast(
          sectionSkips.map((s) => `Skipped: ${s.reason}`).join(' '),
          'warning'
        );
      }

      const skippedScripts = Array.isArray(data.skipped) ? data.skipped : [];
      if (skippedScripts.length > 0) {
        showToast(
          `${skippedScripts.length} script${skippedScripts.length === 1 ? '' : 's'} skipped: ${skippedScripts.map((s) => s.testScript).join(', ')}`,
          'info'
        );
      }

      currentSessionId = data.sessionId;
      currentSessionOptions = {
        headless,
        contactUsEnabled,
        testOnLogin,
        loginAuthMode: data.loginAuthMode || '',
        popupCheckEnabled,
        batchSize,
        retries,
        timeouts,
        enabledSections: getEnabledSections(),
        disabledSections: getDisabledSections(),
      };
      isRunActive = true;
      showProgressPanel(data.sessionId, data.runNumber, data.totalExecutions, batchSize);
      connectSse(data.sessionId);
    } catch (err) {
      console.error('Error starting run:', err);
      showToast('Network error starting run: ' + err.message, 'error');
    } finally {
      isStartingRun = false;
      updateButtonStates();
    }
  }

  if (runSelectedBtn) {
    runSelectedBtn.addEventListener('click', () => {
      startRun(Array.from(selectedTests));
    });
  }

  if (runAllBtn) {
    runAllBtn.addEventListener('click', () => {
      startRun(allTests.filter(isSpecRunnableForCurrentSelection));
    });
  }

  // ── Helper to read current UI Settings ──
  function getCurrentUiSettings() {
    const rawBatchSize = parseInt(document.getElementById('batchSize')?.value || '5', 10);
    const batchSize = isNaN(rawBatchSize) ? 5 : Math.min(10, Math.max(1, rawBatchSize));
    const rawRetries = parseInt(document.getElementById('retryCount')?.value ?? '0', 10);
    const retries = Number.isNaN(rawRetries) ? 0 : Math.min(10, Math.max(0, rawRetries));
    const headless = document.getElementById('headlessMode')?.checked ?? true;
    const testOnLogin = Boolean(testOnLoginMode?.checked);
    const popupCheckEnabled = Boolean(popupCheckMode?.checked);
    // Contact Us is a run section ("Test Sections" -> Contact Us), not a config switch: the
    // inline after-run submission this flag used to trigger is gone.
    const contactUsEnabled = false;
    const timeouts = getTimeoutSettings();
    return {
      headless: !!headless,
      contactUsEnabled: !!contactUsEnabled,
      testOnLogin: !!testOnLogin,
      popupCheckEnabled: !!popupCheckEnabled,
      batchSize,
      retries,
      timeouts,
      enabledSections: getEnabledSections(),
      disabledSections: getDisabledSections(),
    };
  }

  // ── Rerun Failed Confirmation Modal Elements ──
  const rerunSettingsModal = document.getElementById('rerunSettingsModal');
  const closeRerunModalBtn = document.getElementById('closeRerunModalBtn');
  const cancelRerunModalBtn = document.getElementById('cancelRerunModalBtn');
  const useOriginalSettingsBtn = document.getElementById('useOriginalSettingsBtn');
  const useCurrentSettingsBtn = document.getElementById('useCurrentSettingsBtn');
  const rerunModalFailCount = document.getElementById('rerunModalFailCount');

  const origValHeadless = document.getElementById('origValHeadless');
  const origValBatch = document.getElementById('origValBatch');
  const origValRetries = document.getElementById('origValRetries');

  const updatedValHeadless = document.getElementById('updatedValHeadless');
  const updatedValBatch = document.getElementById('updatedValBatch');
  const updatedValRetries = document.getElementById('updatedValRetries');

  let pendingRerunData = null;

  function openRerunSettingsModal(origSettings, currentSettings, failedExecs) {
    if (!rerunSettingsModal) return;
    pendingRerunData = { origSettings, currentSettings, failedExecs };

    if (rerunModalFailCount) {
      const count = failedExecs.length;
      rerunModalFailCount.textContent = `${count} failed test combination${count === 1 ? '' : 's'}`;
    }

    // Populate original settings values
    if (origValHeadless) {
      origValHeadless.innerHTML = origSettings.headless
        ? '<i class="fas fa-check-circle" style="color: #16a34a;"></i> Enabled (Headless)'
        : '<i class="fas fa-desktop" style="color: #2563eb;"></i> Disabled (Headed)';
    }
    if (origValBatch) {
      origValBatch.innerHTML = `<strong>${origSettings.batchSize}</strong> Worker${origSettings.batchSize === 1 ? '' : 's'}`;
    }
    if (origValRetries) {
      origValRetries.innerHTML = `<strong>${origSettings.retries}</strong> Retr${origSettings.retries === 1 ? 'y' : 'ies'}`;
    }

    // Populate current/updated settings values with visual diff indicators
    if (updatedValHeadless) {
      const isChanged = currentSettings.headless !== origSettings.headless;
      updatedValHeadless.innerHTML = (currentSettings.headless
        ? '<i class="fas fa-check-circle" style="color: #16a34a;"></i> Enabled (Headless)'
        : '<i class="fas fa-desktop" style="color: #2563eb;"></i> Disabled (Headed)') +
        (isChanged ? ' <span class="rerun-diff-pill pill-modified">Changed</span>' : '');
    }
    if (updatedValBatch) {
      const isChanged = currentSettings.batchSize !== origSettings.batchSize;
      updatedValBatch.innerHTML = `<strong>${currentSettings.batchSize}</strong> Worker${currentSettings.batchSize === 1 ? '' : 's'}` +
        (isChanged ? ' <span class="rerun-diff-pill pill-modified">Changed</span>' : '');
    }
    if (updatedValRetries) {
      const isChanged = currentSettings.retries !== origSettings.retries;
      updatedValRetries.innerHTML = `<strong>${currentSettings.retries}</strong> Retr${currentSettings.retries === 1 ? 'y' : 'ies'}` +
        (isChanged ? ' <span class="rerun-diff-pill pill-modified">Changed</span>' : '');
    }

    rerunSettingsModal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeRerunSettingsModal() {
    if (!rerunSettingsModal) return;
    rerunSettingsModal.classList.add('hidden');
    document.body.style.overflow = '';
    pendingRerunData = null;
  }

  if (closeRerunModalBtn) {
    closeRerunModalBtn.addEventListener('click', closeRerunSettingsModal);
  }
  if (cancelRerunModalBtn) {
    cancelRerunModalBtn.addEventListener('click', closeRerunSettingsModal);
  }
  if (rerunSettingsModal) {
    rerunSettingsModal.addEventListener('click', (e) => {
      if (e.target === rerunSettingsModal) closeRerunSettingsModal();
    });
  }

  if (useOriginalSettingsBtn) {
    useOriginalSettingsBtn.addEventListener('click', async () => {
      if (!pendingRerunData) return;
      const { origSettings, failedExecs } = pendingRerunData;
      closeRerunSettingsModal();
      await executeRerunFailed(origSettings, failedExecs);
    });
  }

  if (useCurrentSettingsBtn) {
    useCurrentSettingsBtn.addEventListener('click', async () => {
      if (!pendingRerunData) return;
      const { currentSettings, failedExecs } = pendingRerunData;
      closeRerunSettingsModal();
      await executeRerunFailed(currentSettings, failedExecs);
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && rerunSettingsModal && !rerunSettingsModal.classList.contains('hidden')) {
      closeRerunSettingsModal();
    }
  });

  // ── Dispatch execution for failed tests ──
  async function executeRerunFailed(chosenSettings, failedExecs) {
    if (isRunActive || isStartingRun || !failedExecs || failedExecs.length === 0) return;

    isStartingRun = true;
    updateButtonStates();

    const targets = failedExecs.map((e) => ({
      testScript: e.testScript,
      browser: e.browser,
      device: e.device,
    }));

    const chosenEnabledSections = Array.isArray(chosenSettings.enabledSections)
      ? chosenSettings.enabledSections
      : getEnabledSections();
    const chosenDisabledSections = Array.isArray(chosenSettings.disabledSections)
      ? chosenSettings.disabledSections
      : getDisabledSections();
    const chosenTimeouts = chosenSettings.timeouts || getTimeoutSettings();

    try {
      const res = await fetch('/api/run-failed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: currentSessionId,
          retries: chosenSettings.retries,
          headless: chosenSettings.headless,
          contactUsEnabled: !!chosenSettings.contactUsEnabled,
          testOnLogin: !!chosenSettings.testOnLogin,
          popupCheckEnabled: !!chosenSettings.popupCheckEnabled,
          batchSize: chosenSettings.batchSize,
          timeouts: chosenTimeouts,
          targets,
          disabledSections: chosenDisabledSections,
          enabledSections: chosenEnabledSections,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        showToast('Failed to rerun failed tests: ' + (data.error || `HTTP ${res.status}`), 'error');
        if (data.code === 'LOGIN_NOT_CONFIGURED') {
          openLoginConfigModal();
        }
        isStartingRun = false;
        updateButtonStates();
        return;
      }

      currentSessionId = data.sessionId;
      currentSessionOptions = {
        headless: chosenSettings.headless,
        contactUsEnabled: !!chosenSettings.contactUsEnabled,
        testOnLogin: !!chosenSettings.testOnLogin,
        popupCheckEnabled: !!chosenSettings.popupCheckEnabled,
        batchSize: chosenSettings.batchSize,
        retries: chosenSettings.retries,
        timeouts: chosenTimeouts,
        enabledSections: chosenEnabledSections,
        disabledSections: chosenDisabledSections,
      };
      isRunActive = true;
      showProgressPanel(data.sessionId, data.runNumber, data.totalExecutions, chosenSettings.batchSize);
      connectSse(data.sessionId);
    } catch (err) {
      console.error('Error rerunning failed tests:', err);
      showToast('Network error rerunning failed tests: ' + err.message, 'error');
    } finally {
      isStartingRun = false;
      updateButtonStates();
    }
  }

  // ── Rerun Failed Tests Trigger ──
  async function startRerunFailed() {
    if (isRunActive || isStartingRun) return;
    const failedExecs = getFailedExecutions();
    if (failedExecs.length === 0) {
      showToast('No failed test cases found to rerun.', 'info');
      return;
    }

    const currentSettings = getCurrentUiSettings();

    // Determine original settings for current session
    let origSettings = currentSessionOptions;
    if (!origSettings) {
      if (currentSessionId) {
        try {
          const res = await fetch(`/api/sessions/${currentSessionId}`);
          const data = await res.json();
          if (data && data.session && data.session.options) {
            origSettings = {
              headless: data.session.options.headless !== undefined ? !!data.session.options.headless : true,
              batchSize: data.session.options.batchSize ? parseInt(data.session.options.batchSize, 10) : 5,
              retries: data.session.options.retries !== undefined ? parseInt(data.session.options.retries, 10) : 0,
              timeouts: data.session.options.timeouts || null,
              enabledSections: Array.isArray(data.session.options.enabledSections) ? data.session.options.enabledSections : null,
              disabledSections: Array.isArray(data.session.options.disabledSections) ? data.session.options.disabledSections : null,
            };
            currentSessionOptions = origSettings;
          }
        } catch (e) {
          console.warn('Could not fetch original session options:', e);
        }
      }
    }

    if (!origSettings) {
      origSettings = { ...currentSettings };
    }

    const normalizeTimeoutObj = (t) => t ? JSON.stringify({
      testTimeout: Number(t.testTimeout) || 300000,
      actionTimeout: Number(t.actionTimeout) || 15000,
      navigationTimeout: Number(t.navigationTimeout) || 30000,
      assertionTimeout: Number(t.assertionTimeout) || 15000,
    }) : '';
    const normalizeSectionList = (arr) => Array.isArray(arr)
      ? JSON.stringify(arr.map((s) => String(s).trim().toLowerCase()).filter(Boolean).sort())
      : '';

    // Check if any setting changed between original run and live UI
    const hasChanges = (
      currentSettings.headless !== origSettings.headless ||
      currentSettings.batchSize !== origSettings.batchSize ||
      currentSettings.retries !== origSettings.retries ||
      (origSettings.timeouts && normalizeTimeoutObj(currentSettings.timeouts) !== normalizeTimeoutObj(origSettings.timeouts)) ||
      (origSettings.enabledSections && normalizeSectionList(currentSettings.enabledSections) !== normalizeSectionList(origSettings.enabledSections))
    );

    if (hasChanges) {
      // Show responsive comparison popup
      openRerunSettingsModal(origSettings, currentSettings, failedExecs);
    } else {
      // Run immediately with current settings (no popup required)
      await executeRerunFailed(currentSettings, failedExecs);
    }
  }

  if (rerunFailedBtn) {
    rerunFailedBtn.addEventListener('click', startRerunFailed);
  }

  if (rerunFailedSessionBtn) {
    rerunFailedSessionBtn.addEventListener('click', startRerunFailed);
  }

  if (selectFailedBtn) {
    selectFailedBtn.addEventListener('click', () => {
      const failedExecs = getFailedExecutions();
      const failedTestFiles = Array.from(new Set(failedExecs.map((e) => e.testScript)))
        .filter(isSpecRunnableForCurrentSelection);
      if (failedTestFiles.length > 0) {
        selectedTests = new Set(failedTestFiles);
        renderTestGrid();
        updateSummary();
        updateButtonStates();
      } else {
        showToast(isTestOnLoginChecked()
          ? 'None of the failed scripts can be selected: they have no login or no matching section blocks.'
          : 'None of the failed scripts have blocks in the active sections.', 'info');
      }
    });
  }

  window.retrySingleExec = async function(execId) {
    if (isRunActive || isStartingRun) return;
    const btn = document.getElementById(`retry-btn-${execId}`);
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Rerunning...';
    }

    isStartingRun = true;
    updateButtonStates();

    try {
      const res = await fetch(`/api/executions/${execId}/retry`, { method: 'POST' });
      const data = await res.json();
      if (!data.success) {
        showToast('Failed to retry test: ' + (data.error || 'Unknown error'), 'error');
        isStartingRun = false;
        updateButtonStates();
        return;
      }

      currentSessionId = data.sessionId;
      isRunActive = true;
      showProgressPanel(data.sessionId, data.runNumber, data.totalExecutions, 1);
      connectSse(data.sessionId);
    } catch (err) {
      console.error('Error retrying execution:', err);
      showToast('Network error retrying execution: ' + err.message, 'error');
    } finally {
      isStartingRun = false;
      updateButtonStates();
    }
  };

  if (stopExecutionBtn) {
    stopExecutionBtn.addEventListener('click', async () => {
      if (!currentSessionId || !isRunActive || isStoppingRun) return;
      isStoppingRun = true;
      updateButtonStates();
      try {
        await fetch(`/api/sessions/${currentSessionId}/stop`, { method: 'POST' });
      } catch (err) {
        console.error('Error stopping session:', err);
      } finally {
        isStoppingRun = false;
        updateButtonStates();
      }
    });
  }

  function showProgressPanel(sessionId, runNumber, totalExecs, batchSize = 5) {
    if (progressPanel) progressPanel.style.display = 'block';
    const isLoggedIn = Boolean(currentSessionOptions && currentSessionOptions.testOnLogin);
    const isPopupCheck = Boolean(currentSessionOptions && currentSessionOptions.popupCheckEnabled);
    const modeLabel = (currentSessionOptions && currentSessionOptions.loginAuthMode) || (currentLoginConfig && currentLoginConfig.authMode) || 'credentials';
    if (sessionHeader) {
      sessionHeader.textContent = `Live Execution Session #${runNumber}${isLoggedIn ? ` · Logged In (${modeLabel})` : ''}${isPopupCheck ? ' · Link Popup Check' : ''}`;
    }
    const sessionSubtext = document.getElementById('sessionSubtext');
    if (sessionSubtext) {
      sessionSubtext.textContent = `Target: ${totalExecs} Executions | Batch Size: ${batchSize} Simultaneous${isLoggedIn ? ' | Mode: Logged In' : ''}${isPopupCheck ? ' | Link Popup: On' : ''}`;
    }
    if (totalCombinationsCount) totalCombinationsCount.textContent = totalExecs.toString();
    if (resultsList) resultsList.innerHTML = '';
    updateProgressUI(0, 0, totalExecs, 0, totalExecs, 0);
  }

  function updateProgressUI(passed, failed, pending, completed, total, skipped = 0) {
    if (passCount) passCount.textContent = passed.toString();
    if (failCount) failCount.textContent = failed.toString();
    if (pendingCount) pendingCount.textContent = pending.toString();
    if (completedCount) completedCount.textContent = completed.toString();
    const skippedCountEl = document.getElementById('skippedCount');
    if (skippedCountEl) skippedCountEl.textContent = skipped.toString();

    const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
    if (progressFill) progressFill.style.width = `${pct}%`;
    if (progressText) progressText.textContent = `${pct}%`;
  }

  // ── SSE Connection ──
  function connectSse(sessionId) {
    if (sseRetryTimer) { clearTimeout(sseRetryTimer); sseRetryTimer = null; }
    if (sseSource) sseSource.close();

    sseSource = new EventSource(`/api/sessions/${sessionId}/events`);

    sseSource.onmessage = (event) => {
      try {
        sseRetryCount = 0;
        const data = JSON.parse(event.data);
        handleSseEvent(data);
      } catch (err) {
        console.error('Error parsing SSE data:', err);
      }
    };

    // A dropped stream used to leave the dashboard frozen mid-run (no updates, no completion).
    // Reconnect with a small capped backoff while checking whether the session has already settled.
    sseSource.onerror = (err) => {
      console.warn('SSE connection error (will check session):', err);
      if (sseSource) {
        sseSource.close();
        sseSource = null;
      }
      if (!isRunActive || sseRetryTimer) return;
      sseRetryCount += 1;
      const delay = Math.min(15000, 1000 * sseRetryCount);
      sseRetryTimer = setTimeout(async () => {
        sseRetryTimer = null;
        if (!isRunActive) return;
        try {
          const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}`);
          if (res.status === 404) {
            isRunActive = false;
            updateButtonStates();
            loadTests();
            return;
          }
          if (res.ok) {
            const payload = await res.json().catch(() => ({}));
            const sess = payload && payload.session;
            if (sess) {
              if (Array.isArray(sess.executions)) {
                renderExecutions(sess.executions);
              }
              if (/^(COMPLETED|STOPPED)$/i.test(String(sess.status || ''))) {
                isRunActive = false;
                if (sessionHeader) sessionHeader.textContent = sessionHeader.textContent.replace(/^Live\s+/, '');
                updateButtonStates();
                checkReportAvailable();
                loadTests();
                return;
              }
            }
          }
        } catch {}
        connectSse(sessionId);
      }, delay);
    };
  }

  function handleSseEvent(data) {
    if (data.type === 'snapshot') {
      renderExecutions(data.executions);
    } else if (data.type === 'executionUpdate') {
      upsertExecutionItem(data.execution);
    } else if (data.type === 'sessionDone') {
      if (sseRetryTimer) { clearTimeout(sseRetryTimer); sseRetryTimer = null; }
      if (sseSource) sseSource.close();
      isRunActive = false;
      // The run is over: the panel keeps its results, but it is no longer a live session.
      if (sessionHeader) sessionHeader.textContent = sessionHeader.textContent.replace(/^Live\s+/, '');
      updateButtonStates();
      checkReportAvailable();
      loadTests();
    }
  }

  function renderExecutions(executions) {
    executionMap.clear();
    if (resultsList) resultsList.innerHTML = '';
    let passed = 0, failed = 0, pending = 0, completed = 0;
    let hasActive = false;

    let skipped = 0;
    for (const exec of executions) {
      executionMap.set(exec.id, exec);
      if (exec.status === 'PASS' || exec.status === 'RETRY_PASS') passed++;
      else if (exec.status === 'FAIL') failed++;
      else if (exec.status === 'SKIPPED') skipped++;
      else if (exec.status === 'PENDING') pending++;

      if (['RUNNING', 'PENDING'].includes(exec.status)) {
        hasActive = true;
      }

      if (['PASS', 'FAIL', 'CANCELLED', 'STOPPED', 'RETRY_PASS', 'SKIPPED'].includes(exec.status)) {
        completed++;
      }

      appendOrUpdateExecRow(exec);
    }

    isRunActive = hasActive;
    if (executions.length > 0 && completed === executions.length && sessionHeader) {
      sessionHeader.textContent = sessionHeader.textContent.replace(/^Live\s+/, '');
    }
    updateButtonStates();
    updateProgressUI(passed, failed, pending, completed, executions.length, skipped);
  }

  function upsertExecutionItem(exec) {
    executionMap.set(exec.id, exec);
    appendOrUpdateExecRow(exec);

    let passed = 0, failed = 0, pending = 0, completed = 0, skipped = 0;
    let hasActive = false;

    for (const e of executionMap.values()) {
      if (e.status === 'PASS' || e.status === 'RETRY_PASS') passed++;
      else if (e.status === 'FAIL') failed++;
      else if (e.status === 'SKIPPED') skipped++;
      else if (e.status === 'PENDING') pending++;

      if (['RUNNING', 'PENDING'].includes(e.status)) {
        hasActive = true;
      }

      if (['PASS', 'FAIL', 'CANCELLED', 'STOPPED', 'RETRY_PASS', 'SKIPPED'].includes(e.status)) {
        completed++;
      }
    }

    isRunActive = hasActive;
    if (executionMap.size > 0 && completed === executionMap.size && sessionHeader) {
      sessionHeader.textContent = sessionHeader.textContent.replace(/^Live\s+/, '');
    }
    updateButtonStates();
    updateProgressUI(passed, failed, pending, completed, executionMap.size, skipped);
  }

  function getStatusBadgeHtml(status) {
    switch (status) {
      case 'PASS':
        return `<span class="status-badge status-PASS"><i class="fas fa-check-circle"></i> PASS</span>`;
      case 'RETRY_PASS':
        return `<span class="status-badge status-PASS"><i class="fas fa-check-circle"></i> RETRY PASS</span>`;
      case 'FAIL':
        return `<span class="status-badge status-FAIL"><i class="fas fa-times-circle"></i> FAIL</span>`;
      case 'RUNNING':
        return `<span class="status-badge status-RUNNING"><i class="fas fa-spinner fa-spin"></i> RUNNING</span>`;
      case 'PENDING':
        return `<span class="status-badge status-PENDING"><i class="fas fa-clock"></i> PENDING</span>`;
      case 'CANCELLED':
        return `<span class="status-badge status-CANCELLED"><i class="fas fa-ban"></i> CANCELLED</span>`;
      case 'STOPPED':
        return `<span class="status-badge status-STOPPED"><i class="fas fa-stop-circle"></i> STOPPED</span>`;
      case 'SKIPPED':
        return `<span class="status-badge status-SKIPPED"><i class="fas fa-forward"></i> SKIPPED</span>`;
      default:
        return `<span class="status-badge status-PENDING">${escapeHtml(status || 'UNKNOWN')}</span>`;
    }
  }

  function getPopupCheckBadgeHtml(exec) {
    if (!exec || !exec.popupCheckEnabled) return '';
    const state = String(exec.popupCheckStatus || 'SKIPPED').toUpperCase();
    const cls = state === 'PASS' ? 'status-PASS' : state === 'FAIL' ? 'status-FAIL' : 'status-SKIPPED';
    const icon = state === 'PASS' ? 'fa-check-circle' : state === 'FAIL' ? 'fa-times-circle' : 'fa-forward';
    const reason = exec.popupCheckReason ? ` title="${escapeHtml(exec.popupCheckReason)}"` : '';
    return `<div style="margin-top:5px"><span class="status-badge ${cls}" style="font-size:10px;padding:3px 8px"${reason}><i class="fas fa-shield-halved"></i> Link Popup: ${escapeHtml(state)}</span></div>`;
  }

  function getDeviceIcon(device) {
    if (/android/i.test(device)) return 'fa-android';
    if (/ios/i.test(device)) return 'fa-apple';
    return 'fa-desktop';
  }

  function getBrowserIcon(browser) {
    if (/firefox/i.test(browser)) return 'fa-firefox-browser';
    if (/webkit|safari/i.test(browser)) return 'fa-safari';
    return 'fa-chrome';
  }

  // ─── Modal Management ───
  const errorModal = document.getElementById('errorModal');
  const errorModalTitle = document.getElementById('errorModalTitle');
  const errorModalMeta = document.getElementById('errorModalMeta');
  const errorModalTrace = document.getElementById('errorModalTrace');
  const errorModalCloseBtn = document.getElementById('errorModalCloseBtn');
  const errorModalOkBtn = document.getElementById('errorModalOkBtn');
  const errorModalCopyBtn = document.getElementById('errorModalCopyBtn');
  const executionErrorStore = new Map();

  window.openErrorModal = function(execId) {
    const errorData = executionErrorStore.get(execId);
    if (!errorData || !errorModal) return;

    if (errorModalTitle) {
      errorModalTitle.innerHTML = '<i class="fas fa-exclamation-triangle" style="color: var(--danger);"></i> Execution Error &amp; Details';
    }

    let blocksHtml = '';
    if (Array.isArray(errorData.testBlocks) && errorData.testBlocks.length > 1) {
      blocksHtml = `
        <div class="modal-test-blocks-table" style="margin-top: 10px; margin-bottom: 12px; border: 1px solid var(--border); border-radius: 6px; overflow: hidden;">
          <div style="font-size: 11.5px; font-weight: 700; color: var(--text-primary); background: #f8fafc; padding: 6px 10px; border-bottom: 1px solid var(--border);">
            <i class="fas fa-list-check"></i> Test Blocks in this File (${errorData.testBlocks.length})
          </div>
          <table style="width: 100%; border-collapse: collapse; font-size: 11.5px;">
            <tbody>
              ${errorData.testBlocks.map(b => {
                const isPass = b.status === 'PASS' || b.status === 'RETRY_PASS';
                const isSkip = b.status === 'SKIPPED';
                const color = isPass ? 'var(--success)' : (isSkip ? 'var(--text-muted)' : 'var(--danger)');
                const icon = isPass ? 'fa-check-circle' : (isSkip ? 'fa-forward' : 'fa-times-circle');
                return `
                  <tr style="border-bottom: 1px solid var(--border); background: #fff;">
                    <td style="padding: 6px 10px; font-weight: 600; color: var(--text-primary);">${escapeHtml(b.title)}</td>
                    <td style="padding: 6px 10px; color: ${color}; font-weight: 700; width: 100px;">
                      <i class="fas ${icon}"></i> ${escapeHtml(b.status)}
                    </td>
                    <td style="padding: 6px 10px; color: var(--text-muted); width: 60px; text-align: right;">${b.duration != null ? b.duration + 's' : '—'}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    let failureContext = '';
    if (errorData.failureUrl && errorData.failureUrl !== 'N/A') {
      failureContext += `<div style="margin-top:6px;font-size:11.5px;color:var(--text-muted);"><strong>Failed at:</strong> <a href="${safeExternalHref(errorData.failureUrl)}" target="_blank" rel="noopener noreferrer" style="color:#0284c7;text-decoration:underline;">${escapeHtml(errorData.failureUrl)}</a></div>`;
    }
    if (errorData.failureDomPath && errorData.failureDomPath !== 'N/A') {
      failureContext += `<div style="margin-top:2px;font-size:11.5px;color:var(--text-muted);"><strong>DOM snapshot:</strong> <a href="${escapeHtml(errorData.failureDomPath)}" target="_blank" rel="noopener noreferrer" style="color:#0284c7;text-decoration:underline;">open HTML</a></div>`;
    }
    if (errorData.failureScreenshot && errorData.failureScreenshot !== 'N/A') {
      failureContext += `<div style="margin-top:2px;font-size:11.5px;color:var(--text-muted);"><strong>Failure screenshot:</strong> <a href="${escapeHtml(errorData.failureScreenshot)}" target="_blank" rel="noopener noreferrer" style="color:#0284c7;text-decoration:underline;">view image</a></div>`;
    }
    if (errorModalMeta) {
      errorModalMeta.innerHTML = `
        <strong>${escapeHtml(errorData.title)}</strong> &bull; 
        <span>${escapeHtml(errorData.device)} / ${escapeHtml(errorData.browser)}</span>
        ${failureContext}
        ${blocksHtml}
      `;
    }
    if (errorModalTrace) {
      errorModalTrace.textContent = errorData.error;
    }

    errorModal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  };

  function closeErrorModal() {
    if (!errorModal) return;
    errorModal.classList.add('hidden');
    document.body.style.overflow = '';
    // Clear previous execution's error details while preserving the static modal header.
    const meta = document.getElementById('errorModalMeta');
    const trace = document.getElementById('errorModalTrace');
    if (meta) meta.innerHTML = '';
    if (trace) trace.textContent = '';
  }

  if (errorModalCloseBtn) errorModalCloseBtn.addEventListener('click', closeErrorModal);
  if (errorModalOkBtn) errorModalOkBtn.addEventListener('click', closeErrorModal);

  if (errorModal) {
    errorModal.addEventListener('click', (e) => {
      if (e.target === errorModal) closeErrorModal();
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (errorModal && !errorModal.classList.contains('hidden')) {
        closeErrorModal();
      }
      if (urlsModal && !urlsModal.classList.contains('hidden')) {
        closeUrlsModal();
      }
      if (testBlocksModal && !testBlocksModal.classList.contains('hidden')) {
        closeTestBlocksModal();
      }
      if (resetConfirmModal && !resetConfirmModal.classList.contains('hidden') && !isResettingData) {
        closeResetModal();
      }
      if (backupsListModal && !backupsListModal.classList.contains('hidden')) {
        closeBackupsModal();
      }
      if (importUrlModal && !importUrlModal.classList.contains('hidden')) {
        closeImportUrlModal();
      }
      if (statusVerificationsModal && !statusVerificationsModal.classList.contains('hidden')) {
        closeStatusVerificationsModal();
      }
      if (scriptGeneratorModal && !scriptGeneratorModal.classList.contains('hidden')) {
        closeGeneratorModal();
      }
    }
  });

  if (errorModalCopyBtn) {
    errorModalCopyBtn.addEventListener('click', () => {
      if (errorModalTrace && errorModalTrace.textContent) {
        errorModalCopyBtn.disabled = true;
        navigator.clipboard.writeText(errorModalTrace.textContent).then(() => {
          const origText = errorModalCopyBtn.innerHTML;
          errorModalCopyBtn.innerHTML = '<i class="fas fa-check"></i> Copied!';
          setTimeout(() => {
            errorModalCopyBtn.innerHTML = origText;
            errorModalCopyBtn.disabled = false;
          }, 2000);
        }).catch(err => {
          console.error('Failed to copy error:', err);
          errorModalCopyBtn.disabled = false;
        });
      }
    });
  }

  // ─── Captured URLs Modal Management ───
  const urlsModal = document.getElementById('urlsModal');
  const urlsModalMeta = document.getElementById('urlsModalMeta');
  const urlsModalCount = document.getElementById('urlsModalCount');
  const urlsModalList = document.getElementById('urlsModalList');
  const urlsModalCloseBtn = document.getElementById('urlsModalCloseBtn');
  const urlsModalOkBtn = document.getElementById('urlsModalOkBtn');
  const urlsModalCopyAllBtn = document.getElementById('urlsModalCopyAllBtn');

  const executionUrlsStore = new Map();

  window.openUrlsModal = function(execId) {
    const urlData = executionUrlsStore.get(execId);
    if (!urlData || !urlsModal) return;

    if (urlsModalCount) urlsModalCount.textContent = urlData.urls.length;
    if (urlsModalMeta) {
      urlsModalMeta.innerHTML = `
        <strong>${escapeHtml(urlData.title)}</strong> &bull; 
        <span>${escapeHtml(urlData.device)} / ${escapeHtml(urlData.browser)}</span>
      `;
    }

    if (urlsModalList) {
      let itemsHtml = '';
      const history = (urlData.history && urlData.history.length > 0)
        ? urlData.history
        : urlData.urls.map((u, i) => ({ url: u, timestamp: '', label: `Step ${i + 1}` }));

      history.forEach((h, index) => {
        const stepNum = index + 1;
        const label = h.label || `Step ${stepNum}`;
        const timeStr = h.timestamp ? `<span class="url-history-time"><i class="fas fa-clock"></i> ${escapeHtml(h.timestamp)}</span>` : '';
        const titleStr = h.title ? `<div style="font-size: 11.5px; color: var(--text-secondary);"><i class="fas fa-heading"></i> ${escapeHtml(h.title)}</div>` : '';

        itemsHtml += `
          <div class="url-history-item">
            <div class="url-history-header">
              <div class="url-history-label"><span class="url-step-badge">#${stepNum}</span> ${escapeHtml(label)}</div>
              ${timeStr}
            </div>
            ${titleStr}
            <div class="url-history-box">${escapeHtml(h.url)}</div>
            <div class="url-history-actions">
              <button type="button" class="btn-table btn-table-icon js-copy-url" data-copy-url="${escapeHtml(h.url)}" title="Copy URL">
                <i class="fas fa-copy"></i> Copy
              </button>
            </div>
          </div>
        `;
      });
      urlsModalList.innerHTML = itemsHtml;
    }

    urlsModal.setAttribute('data-active-exec', execId);
    urlsModal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  };

  function closeUrlsModal() {
    if (!urlsModal) return;
    urlsModal.classList.add('hidden');
    document.body.style.overflow = '';
    urlsModal.removeAttribute('data-active-exec');
    // Clear the closed modal so reopening it never flashes the previous execution's URLs.
    const meta = document.getElementById('urlsModalMeta');
    const list = document.getElementById('urlsModalList');
    const count = document.getElementById('urlsModalCount');
    if (meta) meta.innerHTML = '';
    if (list) list.innerHTML = '';
    if (count) count.textContent = '0';
  }

  window.copySingleUrl = function(urlText, btn) {
    if (!urlText) return;
    navigator.clipboard.writeText(urlText).then(() => {
      if (btn) {
        const orig = btn.innerHTML;
        btn.innerHTML = '<i class="fas fa-check" style="color: #10b981;"></i> Copied';
        setTimeout(() => { btn.innerHTML = orig; }, 1800);
      }
    });
  };

  const handleDelegatedUrlCopy = (event) => {
    const btn = event.target.closest('button[data-copy-url]');
    if (!btn) return;
    const urlText = btn.getAttribute('data-copy-url');
    if (urlText) window.copySingleUrl(urlText, btn);
  };
  if (urlsModalList) urlsModalList.addEventListener('click', handleDelegatedUrlCopy);
  if (resultsList) resultsList.addEventListener('click', handleDelegatedUrlCopy);

  if (urlsModalCloseBtn) urlsModalCloseBtn.addEventListener('click', closeUrlsModal);
  if (urlsModalOkBtn) urlsModalOkBtn.addEventListener('click', closeUrlsModal);
  if (urlsModal) {
    urlsModal.addEventListener('click', (e) => {
      if (e.target === urlsModal) closeUrlsModal();
    });
  }
  if (urlsModalCopyAllBtn) {
    urlsModalCopyAllBtn.addEventListener('click', () => {
      const activeExecId = urlsModal.getAttribute('data-active-exec');
      const data = executionUrlsStore.get(activeExecId);
      if (data && data.urls && data.urls.length > 0) {
        navigator.clipboard.writeText(data.urls.join('\n')).then(() => {
          showToast(`Copied ${data.urls.length} URLs to clipboard`, 'success');
        });
      }
    });
  }

  const testBlocksModal = document.getElementById('testBlocksModal');
  const testBlocksModalMeta = document.getElementById('testBlocksModalMeta');
  const testBlocksModalCount = document.getElementById('testBlocksModalCount');
  const testBlocksModalList = document.getElementById('testBlocksModalList');
  const testBlocksModalCloseBtn = document.getElementById('testBlocksModalCloseBtn');
  const testBlocksModalOkBtn = document.getElementById('testBlocksModalOkBtn');

  const executionTestBlocksStore = new Map();

  // Queue a one-time baseline update for the mismatched block. This never starts a test: the
  // request is applied by the next run the user starts, and only if that block passes.
  if (testBlocksModalList) {
    testBlocksModalList.addEventListener('click', async (event) => {
      const btn = event.target.closest('[data-baseline-update]');
      if (!btn || btn.disabled) return;
      const executionId = btn.getAttribute('data-exec');
      const blockTitle = btn.getAttribute('data-block') || '';
      const original = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Queuing…';
      try {
        const res = await fetch('/api/visual-baselines/queue', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ executionId, blockTitle }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Could not queue the update');
        btn.innerHTML = '<i class="fas fa-check"></i> Queued for next run';
        showToast('Baseline update queued — it applies on the next run you start', 'success');
      } catch (err) {
        btn.disabled = false;
        btn.innerHTML = original;
        showToast(err.message, 'error');
      }
    });
  }

  window.openTestBlocksModal = function(execId) {
    const data = executionTestBlocksStore.get(execId);
    if (!data || !testBlocksModal) return;

    const blocks = data.testBlocks || [];
    if (testBlocksModalCount) testBlocksModalCount.textContent = blocks.length;
    if (testBlocksModalMeta) {
      testBlocksModalMeta.innerHTML = `
        <strong>${escapeHtml(data.title)}</strong> <span style="font-family:monospace;font-size:12px;color:var(--text-muted);">(${escapeHtml(data.testScript)})</span> &bull; 
        <span>${escapeHtml(data.device)} / ${escapeHtml(data.browser)}</span> &bull;
        <span>Overall: ${getStatusBadgeHtml(data.status)}</span>
      `;
    }

    if (testBlocksModalList) {
      let itemsHtml = '';
      blocks.forEach((b, idx) => {
        const num = idx + 1;
        const isPass = b.status === 'PASS' || b.status === 'RETRY_PASS';
        const isSkip = b.status === 'SKIPPED';
        const statusClass = isPass ? 'status-PASS' : (isSkip ? 'status-PENDING' : 'status-FAIL');
        const statusIcon = isPass ? 'fa-check-circle' : (isSkip ? 'fa-forward' : 'fa-times-circle');
        const durStr = b.duration != null ? `${b.duration}s` : '—';

        let errorBox = '';
        if (b.error && b.error.trim()) {
          errorBox = `
            <div style="margin-top: 8px; padding: 10px 12px; background: #1e293b; border-radius: 6px; font-family: monospace; font-size: 11.5px; color: #f87171; white-space: pre-wrap; word-break: break-all; border: 1px solid #334155;">
              ${escapeHtml(b.error)}
            </div>
          `;
        }

        let screenshotLink = '';
        if (b.screenshotPath && b.screenshotPath !== 'N/A') {
          screenshotLink = `<a href="${escapeHtml(b.screenshotPath)}" target="_blank" class="btn-table btn-table-screenshot" style="padding: 4px 10px; font-size: 11px;"><i class="fas fa-image"></i> Screenshot</a>`;
        }

        // Visual evidence is informational: amber only when a reviewed baseline differs.
        let visualBox = '';
        const visual = b.visual;
        if (visual && visual.status === 'MISMATCH') {
          const items = (visual.items || []).filter((i) => i.status === 'MISMATCH');
          const first = items[0] || {};
          const pct = ((Number(first.ratio) || 0) * 100).toFixed(2);
          const px = Number(first.changedPixels || 0).toLocaleString();
          const links = [
            first.baselineUrl ? `<a href="${escapeHtml(first.baselineUrl)}" target="_blank" rel="noopener">baseline</a>` : '',
            first.diffUrl ? `<a href="${escapeHtml(first.diffUrl)}" target="_blank" rel="noopener">diff</a>` : '',
          ].filter(Boolean).join(' · ');
          visualBox = `
            <div class="visual-diff-box">
              <div class="visual-diff-line"><i class="fas fa-triangle-exclamation"></i>
                Visual difference — ${items.length} capture${items.length === 1 ? '' : 's'} differ (${escapeHtml(px)} px, ${escapeHtml(pct)}%)${links ? ' · ' + links : ''}
              </div>
              <button type="button" class="btn btn-sm btn-amber" data-baseline-update
                data-exec="${escapeHtml(execId)}" data-block="${escapeHtml(b.title)}">
                <i class="fas fa-camera"></i> Update baselines on next run
              </button>
            </div>`;
        } else if (visual && visual.status === 'COMPARE_ERROR') {
          const reason = (visual.items || []).find((i) => i.reason);
          visualBox = `<div class="visual-note">Visual comparison unavailable${reason ? ' — ' + escapeHtml(reason.reason) : ''}</div>`;
        } else if (visual && (visual.status === 'CREATED' || Number(visual.created) > 0)) {
          const n = Number(visual.created) || (visual.items || []).filter((i) => i.status === 'CREATED').length || 1;
          visualBox = `<div class="visual-note" style="color: #1d4ed8;"><i class="fas fa-image"></i> Automatically created ${n} baseline image${n === 1 ? '' : 's'} — future runs will compare against ${n === 1 ? 'it' : 'them'} until updated.</div>`;
        }

        itemsHtml += `
          <div style="background: var(--bg-primary); border: 1px solid var(--border); border-radius: var(--radius-sm); padding: 14px; display: flex; flex-direction: column; gap: 8px;">
            <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px;">
              <div style="font-weight: 600; font-size: 13.5px; color: var(--text-primary); display: flex; align-items: center; gap: 8px;">
                <span style="background: #e0e7ff; color: #4338ca; padding: 2px 7px; border-radius: 4px; font-size: 11px; font-weight: 700;">#${num}</span>
                ${escapeHtml(b.title)}
              </div>
              <div style="display: flex; align-items: center; gap: 8px;">
                <span class="duration-badge">${escapeHtml(durStr)}</span>
                ${screenshotLink}
                <span class="status-badge ${statusClass}"><i class="fas ${statusIcon}"></i> ${escapeHtml(b.status)}</span>
              </div>
            </div>
            ${b.failedStep ? `<div style="font-size: 12px; color: var(--text-muted);"><i class="fas fa-step-forward" style="color:var(--danger);"></i> Failed at step: <strong style="color:var(--text-primary);">${escapeHtml(b.failedStep)}</strong></div>` : ''}
            ${errorBox}
            ${visualBox}
          </div>
        `;
      });
      testBlocksModalList.innerHTML = itemsHtml;
    }

    testBlocksModal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  };

  function closeTestBlocksModal() {
    if (!testBlocksModal) return;
    testBlocksModal.classList.add('hidden');
    document.body.style.overflow = '';
    // Clear the closed modal so reopening it never flashes the previous spec's test cases.
    const meta = document.getElementById('testBlocksModalMeta');
    const list = document.getElementById('testBlocksModalList');
    const count = document.getElementById('testBlocksModalCount');
    if (meta) meta.innerHTML = '';
    if (list) list.innerHTML = '';
    if (count) count.textContent = '0';
  }

  if (testBlocksModalCloseBtn) testBlocksModalCloseBtn.addEventListener('click', closeTestBlocksModal);
  if (testBlocksModalOkBtn) testBlocksModalOkBtn.addEventListener('click', closeTestBlocksModal);
  if (testBlocksModal) {
    testBlocksModal.addEventListener('click', (e) => {
      if (e.target === testBlocksModal) closeTestBlocksModal();
    });
  }

  function appendOrUpdateExecRow(exec) {
    if (!resultsList) return;
    const formattedTitle = formatTestTitle(exec.testScript);
    let row = document.getElementById(`exec-row-${exec.id}`);
    if (!row) {
      row = document.createElement('tr');
      row.id = `exec-row-${exec.id}`;
      row.className = 'exec-tr-row';
      resultsList.appendChild(row);
    }

    let actionBtnHtml = '<span class="empty-cell">—</span>';
    if (exec.status === 'PENDING') {
      actionBtnHtml = `<button id="cancel-btn-${escapeHtml(exec.id)}" class="btn-table btn-table-cancel" onclick="cancelExec('${escapeHtml(exec.id)}')"><i class="fas fa-ban"></i> Cancel</button>`;
    } else if (exec.status === 'FAIL') {
      actionBtnHtml = `<button id="retry-btn-${escapeHtml(exec.id)}" class="btn-table btn-table-retry" onclick="retrySingleExec('${escapeHtml(exec.id)}')" title="Rerun this failed test case" ${isRunActive ? 'disabled' : ''}><i class="fas fa-rotate-right"></i> Rerun</button>`;
    }

    const attempts = exec.retries != null ? (exec.retries + 1) : 1;
    const attemptBadge = `<span class="exec-attempts">Attempt #${attempts}</span>`;

    // Journey URLs only: unique, without the entry (application/apply) form and Contact Us pages
    const isContactPageUrl = (u) => /\/contact(?:-?us)?\//i.test(u);
    const isEntryFormUrl = (u) => /\/(?:application|apply|apply-now|apply-visa)\/?$/i.test(u);
    const isPaymentPageUrl = (u) => /\/(?:visa-)?payment\//i.test(u);

    const rawCapturedUrls = [];
    if (Array.isArray(exec.capturedUrls) && exec.capturedUrls.length > 0) {
      for (const u of exec.capturedUrls) {
        const uStr = typeof u === 'string' ? u : (u && u.url);
        if (uStr && uStr !== 'N/A') rawCapturedUrls.push(uStr);
      }
    }
    if (rawCapturedUrls.length === 0 && exec.paymentUrl && exec.paymentUrl !== 'N/A') {
      rawCapturedUrls.push(exec.paymentUrl);
    }

    const capturedList = [];
    const seenCapturedUrls = new Set();
    for (const u of rawCapturedUrls) {
      if (seenCapturedUrls.has(u)) continue;
      seenCapturedUrls.add(u);
      if (isContactPageUrl(u) || isEntryFormUrl(u)) continue;
      capturedList.push(u);
    }

    // No URL to show for a read-only Status Check run: its only captures are the lookup page
    // and placeholder pages (about:blank). Mixed application runs keep every journey URL.
    const isStatusLookupUrl = (u) => /(?:visa|application)[-_]?status|status[-_]lookup|\/status\//i.test(u);
    const isPlaceholderUrl = (u) => /^(?:about:|data:|chrome-error:|blob:)/i.test(u);
    const meaningfulUrls = capturedList.filter((u) => !isPlaceholderUrl(u));
    const statusOnlyUrls =
      meaningfulUrls.length === 0 || meaningfulUrls.every((u) => isStatusLookupUrl(u));
    const shownUrls = statusOnlyUrls ? [] : capturedList;

    // Latest is always the payment page URL when the run reached it
    const paymentPageUrl = shownUrls.slice().reverse().find((u) => isPaymentPageUrl(u)) || '';
    const latestJourneyUrl = paymentPageUrl || shownUrls[shownUrls.length - 1] || '';

    if (shownUrls.length > 0) {
      const shownUrlSet = new Set(shownUrls);
      executionUrlsStore.set(exec.id, {
        title: formattedTitle || exec.testScript,
        device: exec.device,
        browser: exec.browser,
        urls: shownUrls,
        history: (() => { const seen = new Set(); return (Array.isArray(exec.urlHistory) ? exec.urlHistory : []).filter((h) => h && shownUrlSet.has(h.url) && !seen.has(h.url) && seen.add(h.url)); })()
      });
    }

    if (Array.isArray(exec.testBlocks) && exec.testBlocks.length > 0) {
      executionTestBlocksStore.set(exec.id, {
        title: formattedTitle || exec.testScript,
        testScript: exec.testScript,
        device: exec.device,
        browser: exec.browser,
        status: exec.status,
        duration: exec.duration,
        testBlocks: exec.testBlocks,
      });
    }

    let payUrlHtml = '<span class="empty-cell">—</span>';
    if (shownUrls.length === 1) {
      const singleUrl = shownUrls[0];
      payUrlHtml = `
        <div class="url-cell-wrapper">
          <button type="button" class="btn-table btn-table-url-single" onclick="openUrlsModal('${escapeHtml(exec.id)}')" title="View captured URL details">
            <i class="fas fa-link"></i> 1 URL
          </button>
          <button type="button" class="btn-table-icon js-copy-url" data-copy-url="${escapeHtml(singleUrl)}" title="Copy URL">
            <i class="fas fa-copy"></i>
          </button>
        </div>
      `;
    } else if (shownUrls.length > 1) {
      const latestUrl = latestJourneyUrl;
      payUrlHtml = `
        <div class="url-cell-wrapper">
          <button type="button" class="btn-table btn-table-url-multiple" onclick="openUrlsModal('${escapeHtml(exec.id)}')" title="View all ${shownUrls.length} captured URLs during application">
            <i class="fas fa-layer-group"></i> ${shownUrls.length} URLs
          </button>

        </div>
      `;
    }

    // The screenshot column shows the page that actually ran: the payment page for a full
    // application flow, Contact Us or Watch Page when only that section ran.
    const allShots = [];
    const pushShot = (shot) => {
      if (!shot || shot === 'N/A') return;
      const value = String(shot);
      if (!allShots.includes(value)) allShots.push(value);
    };
    if (Array.isArray(exec.screenshots)) exec.screenshots.forEach(pushShot);
    for (const block of (Array.isArray(exec.testBlocks) ? exec.testBlocks : [])) {
      if (Array.isArray(block.screenshots)) block.screenshots.forEach(pushShot);
      pushShot(block.screenshotPath);
    }
    pushShot(exec.contactUsScreenshot);
    pushShot(exec.screenshotPath);

    const shotKinds = [
      { label: 'Payment Page', test: /payment/i },
      { label: 'Contact Us', test: /contact/i },
      { label: 'Watch Page', test: /watch|comment/i },
    ];
    let shotPath = '';
    let shotLabel = 'Screenshot';
    if (/^FAIL/i.test(String(exec.status || ''))) {
      const failedShot = allShots.find((shot) => /-failed\.png$/i.test(String(shot)));
      if (failedShot) {
        shotPath = failedShot;
        shotLabel = 'Failure Screenshot';
      }
    }
    if (!shotPath) {
      for (const kind of shotKinds) {
        const hit = allShots.find((shot) => kind.test.test(shot));
        if (hit) {
          shotPath = hit;
          shotLabel = kind.label;
          break;
        }
      }
    }
    if (!shotPath && allShots.length > 0) shotPath = allShots[allShots.length - 1];

    // A Status Check run is read-only lookups: its captures belong in the execution report,
    // not in this column, so leave the cell empty instead of linking a blank final landing.
    const statusOnly =
      allShots.some((shot) => /status[-_]/i.test(String(shot))) &&
      allShots.every((shot) => /status[-_]|final-landing/i.test(String(shot)));

    const screenshotHtml = statusOnly
      ? '<span class="empty-cell">—</span>'
      : shotPath
        ? `<a href="${escapeHtml(shotPath)}" target="_blank" class="btn-table btn-table-screenshot" title="Open the ${escapeHtml(shotLabel)} screenshot"><i class="fas fa-image"></i> ${escapeHtml(shotLabel)}</a>`
        : '<span class="empty-cell">—</span>';

    const statusBadge = getStatusBadgeHtml(exec.status);
    const popupCheckBadge = getPopupCheckBadgeHtml(exec);
    const sectionsRun = Array.isArray(exec.sectionsRun)
      ? exec.sectionsRun
      : (Array.isArray(exec.sectionStatuses)
          ? exec.sectionStatuses.filter((s) => s && s.status && s.status !== 'N/A').map((s) => s.section)
          : (Array.isArray(exec.enabledSections) ? exec.enabledSections : []));
    const sectionsHtml = sectionsRun.length
      ? sectionChipsHtml(sectionsRun, exec.sectionStatuses)
      : '<span class="empty-cell">—</span>';
    const durationText = exec.duration != null ? `${exec.duration}s` : '—';

    let errorHtml = '<span class="empty-cell">—</span>';
    if (exec.error && exec.error.trim()) {
      const failedShot = (Array.isArray(exec.screenshots) ? exec.screenshots : [])
        .find((s) => /-failed\.png$/i.test(String(s)))
        || (/-failed\.png$/i.test(String(exec.screenshotPath || '')) ? exec.screenshotPath : '');
      executionErrorStore.set(exec.id, {
        title: formattedTitle || exec.testScript,
        device: exec.device,
        browser: exec.browser,
        error: exec.error,
        testBlocks: exec.testBlocks || [],
        failureUrl: exec.failureUrl || 'N/A',
        failureDomPath: exec.failureDomPath || 'N/A',
        failureScreenshot: failedShot || 'N/A',
      });

      const shortErr = exec.error.length > 35 ? exec.error.substring(0, 35) + '…' : exec.error;
      errorHtml = `
        <div class="error-cell-wrapper">
          <span class="error-preview" title="${escapeHtml(exec.error)}">${escapeHtml(shortErr)}</span>
          <button type="button" class="btn-table btn-table-details" onclick="openErrorModal('${escapeHtml(exec.id)}')">
            <i class="fas fa-external-link-alt"></i> View Details
          </button>
        </div>
      `;
    }

    let testBlocksBadge = '';
    if (Array.isArray(exec.testBlocks) && exec.testBlocks.length > 1) {
      const pCount = exec.passCount ?? exec.testBlocks.filter(b => b.status === 'PASS' || b.status === 'RETRY_PASS').length;
      const fCount = exec.failCount ?? exec.testBlocks.filter(b => b.status === 'FAIL').length;
      const sCount = exec.skipCount ?? exec.testBlocks.filter(b => b.status === 'SKIPPED').length;
      testBlocksBadge = `
        <div class="test-blocks-summary-wrapper">
          <button type="button" class="btn-test-blocks" onclick="openTestBlocksModal('${escapeHtml(exec.id)}')" title="Inspect all ${exec.testBlocks.length} test cases in this spec">
            <span class="tb-count-badge"><i class="fas fa-list-check"></i> ${exec.testBlocks.length} Tests:</span>
            ${pCount > 0 ? `<span class="block-pill block-pill-pass"><i class="fas fa-check"></i> ${pCount} passed</span>` : ''}
            ${fCount > 0 ? `<span class="block-pill block-pill-fail"><i class="fas fa-times"></i> ${fCount} failed</span>` : ''}
            ${sCount > 0 ? `<span class="block-pill block-pill-skip"><i class="fas fa-forward"></i> ${sCount} skipped</span>` : ''}
          </button>
        </div>
      `;
    }

    // Contact Us pass/fail is intentionally not shown in the execution session row
    let contactUsBadge = '';
    if (false && exec.contactUsEnabled && exec.contactUsStatus && exec.contactUsStatus !== 'SKIPPED') {
      const cuPass = exec.contactUsStatus === 'PASS';
      const cuBlocked = exec.contactUsStatus === 'CAPTCHA_BLOCKED';
      const cuColor = cuPass ? '#16a34a' : cuBlocked ? '#d97706' : '#dc2626';
      const cuLabel = cuPass ? 'Contact Us: PASS' : cuBlocked ? 'Contact Us: CAPTCHA' : 'Contact Us: FAIL';
      const cuLink = (exec.contactUsScreenshot && exec.contactUsScreenshot !== 'N/A')
        ? ` <a href="${escapeHtml(exec.contactUsScreenshot)}" target="_blank" style="color:inherit;text-decoration:underline;margin-left:4px;">Shot</a>`
        : '';
      contactUsBadge = `<div class="contact-us-badge" title="${escapeHtml(exec.contactUsReason || cuLabel)}" style="margin-top:4px;font-size:11px;font-weight:600;color:${cuColor};"><i class="fas fa-envelope"></i> ${cuLabel}${cuLink}</div>`;
    }

    row.innerHTML = `
      <td>
        <div class="test-script-cell">
          <strong class="test-title">${escapeHtml(formattedTitle)}</strong>
          <span class="test-file">${escapeHtml(exec.testScript)}</span>
          ${testBlocksBadge}
          ${contactUsBadge}
        </div>
      </td>
      <td>
        <div class="env-cell">
          <span class="platform-chip"><i class="${exec.device === 'Android' ? 'fab' : exec.device === 'iOS' ? 'fab' : 'fas'} ${getDeviceIcon(exec.device)}"></i> ${escapeHtml(exec.device)}</span>
          <span class="engine-chip"><i class="fab ${getBrowserIcon(exec.browser)}"></i> ${escapeHtml(exec.browser)}</span>
        </div>
      </td>
      <td>${sectionsHtml}</td>
      <td>${statusBadge}${popupCheckBadge}</td>
      <td>${attemptBadge}</td>
      <td>${payUrlHtml}</td>
      <td>${screenshotHtml}</td>
      <td><span class="duration-badge">${escapeHtml(durationText)}</span></td>
      <td>${errorHtml}</td>
      <td>${actionBtnHtml}</td>
    `;
  }

  window.cancelExec = async function(execId) {
    const btn = document.getElementById(`cancel-btn-${execId}`);
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Cancelling...';
    }
    try {
      await fetch(`/api/executions/${execId}/cancel`, { method: 'POST' });
    } catch (err) {
      console.error('Error cancelling execution:', err);
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-ban"></i> Cancel';
      }
    }
  };

  async function loadLatestSession() {
    try {
      const res = await fetch('/api/sessions');
      const data = await res.json();
      const sessions = data.sessions || [];
      if (sessions.length === 0) {
        isRunActive = false;
        updateButtonStates();
        return;
      }

      const latest = sessions[sessions.length - 1];
      if (!latest || !latest.executions) {
        isRunActive = false;
        updateButtonStates();
        return;
      }

      currentSessionId = latest.id;
      currentSessionOptions = latest.options ? {
        headless: latest.options.headless !== undefined ? !!latest.options.headless : true,
        batchSize: latest.options.batchSize ? parseInt(latest.options.batchSize, 10) : 5,
        retries: latest.options.retries !== undefined ? parseInt(latest.options.retries, 10) : 0,
        timeouts: latest.options.timeouts || null,
        enabledSections: Array.isArray(latest.options.enabledSections) ? latest.options.enabledSections : null,
        disabledSections: Array.isArray(latest.options.disabledSections) ? latest.options.disabledSections : null,
        testOnLogin: !!latest.options.testOnLogin,
        loginAuthMode: latest.options.loginAuthMode || '',
        popupCheckEnabled: !!latest.options.popupCheckEnabled,
      } : null;
      showProgressPanel(
        latest.id,
        latest.runNumber,
        latest.executions.length,
        latest.options?.batchSize || 5
      );
      renderExecutions(latest.executions);

      if (latest.status === 'RUNNING' || latest.status === 'PENDING') {
        connectSse(latest.id);
      }
    } catch (err) {
      console.error('Failed to load session history:', err);
      isRunActive = false;
      updateButtonStates();
    }
  }

  async function checkReportAvailable() {
    try {
      const res = await fetch('/api/report');
      const data = await res.json();
      if (reportPanel) {
        reportPanel.style.display = 'block';
      }
      // The report body is never rendered inline: the hub only shows numbers and opens
      // each session report in its own tab.
      loadReportHub();

      // Check session history to properly manage action button states
      try {
        const sessRes = await fetch('/api/sessions');
        const sessData = await sessRes.json();
        const hasData = Array.isArray(sessData.sessions) && sessData.sessions.length > 0;
        if (openLatestSessionBtn) openLatestSessionBtn.disabled = !hasData;
        if (openFolderBtn) openFolderBtn.disabled = !hasData;
        if (openExcelReportBtn) openExcelReportBtn.disabled = !hasData;
        if (resetDataBtn) resetDataBtn.disabled = !hasData || isRunActive || isStartingRun || isResettingData;
      } catch (e) {
        if (openLatestSessionBtn) openLatestSessionBtn.disabled = !data.exists;
        if (openFolderBtn) openFolderBtn.disabled = !data.exists;
      }
    } catch (err) {
      console.error('Error checking report:', err);
    }
  }

  // ── Report hub ─────────────────────────────────────────────────────
  // Tiles + the newest sessions, each with a button that opens the rich report page in a
  // new tab (/reports/session/<id>). Nothing is embedded in the dashboard itself.
  let reportHubData = null;

  // ── Report rows ────────────────────────────────────────────────────
  // The layout is the familiar session table (script / environment / status / attempts /
  // captured URLs / screenshot / duration / error). Rows are read-only: the full detail lives in
  // the session report, opened from "Full report" or from a row's "Open report" button.
  function fmtDur(ms) {
    const s = Math.max(0, Math.round((Number(ms) || 0) / 1000));
    if (s < 60) return s + 's';
    const m = Math.floor(s / 60);
    return m + 'm ' + String(s % 60).padStart(2, '0') + 's';
  }

  function envPill(icon, label) {
    if (!label) return '';
    return `<span class="rs-env-pill"><i class="${icon}"></i> ${escapeHtml(label)}</span>`;
  }

  function scriptTitle(script) {
    return String(script || '')
      .replace(/\.spec\.ts$/, '')
      .replace(/[-_]/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }

  // Section chips are green when the section passed and red when it failed.
  function sectionChipsHtml(sectionsRun, statuses) {
    const list = Array.isArray(sectionsRun) ? sectionsRun : [];
    if (!list.length) return '';
    const map = new Map((Array.isArray(statuses) ? statuses : [])
      .filter((s) => s && s.section)
      .map((s) => [String(s.section).toLowerCase(), s]));
    return list.map((section) => {
      const entry = map.get(String(section).toLowerCase());
      const state = String(entry && entry.status || '').toUpperCase();
      const cls = state === 'PASS' || state === 'RETRY_PASS' ? ' pass' : state === 'FAIL' ? ' fail' : '';
      const title = entry ? `${section}: ${entry.label || entry.detail || entry.status}` : String(section);
      return `<span class="section-chip${cls}" title="${escapeHtml(title)}">${escapeHtml(section)}</span>`;
    }).join(' ');
  }

  function renderReportSession(s) {
    const when = s.createdAt ? new Date(s.createdAt).toLocaleString() : '';
    const rows = (Array.isArray(s.scripts) ? s.scripts : [])
      .map((r) => {
        const state = String(r.status || '').toUpperCase();
        const stateClass = /PASS|COMPLETED/.test(state) ? 'ok' : /FAIL|ERROR/.test(state) ? 'bad' : '';
        return `<tr class="rs-row">
          <td class="rs-script">
            <strong>${escapeHtml(scriptTitle(r.script))}</strong>
            <div class="rs-file">${escapeHtml(r.script)}</div>
            <div class="rs-tests">
              <span class="rs-pill info"><i class="fas fa-list-check"></i> ${r.tests} Test${r.tests === 1 ? '' : 's'}${r.pass ? ` · <span class="rs-inline-ok">✓ ${r.pass} passed</span>` : ''}${r.fail ? ` · <span class="rs-inline-bad">✗ ${r.fail} failed</span>` : ''}</span>
            </div>
          </td>
          <td class="rs-env"><div class="rs-env-stack">${envPill('fas fa-desktop', r.device) || envPill('fas fa-desktop', 'Desktop')}${envPill('fab fa-chrome', r.browser) || envPill('fab fa-chrome', 'Chromium')}</div></td>
          <td>${Array.isArray(r.sectionsRun) && r.sectionsRun.length
            ? sectionChipsHtml(r.sectionsRun, r.sectionStatuses)
            : '<span class="rs-dash">—</span>'}</td>
          <td><span class="rs-state-wrap"><span class="rs-state ${stateClass}">${stateClass === 'ok' ? '✓' : stateClass === 'bad' ? '✗' : '•'} ${escapeHtml(state || 'UNKNOWN')}</span>${(Number(r.visualMismatches) || 0) > 0 ? `<a class="rs-visual-dot" href="/reports/session/${encodeURIComponent(s.id)}#exec-${encodeURIComponent(r.executionId)}" target="session-report-${escapeHtml(s.id)}" rel="noopener noreferrer" title="${escapeHtml(`${Number(r.visualMismatches)} screenshot${Number(r.visualMismatches) === 1 ? '' : 's'} failed visual comparison — click to inspect`)}" aria-label="${escapeHtml(`${Number(r.visualMismatches)} screenshot comparison failure${Number(r.visualMismatches) === 1 ? '' : 's'}`)}"><span>${Number(r.visualMismatches)}</span></a>` : ''}${r.popupCheckEnabled ? `<span class="rs-state ${String(r.popupCheckStatus || 'SKIPPED').toUpperCase() === 'PASS' ? 'ok' : String(r.popupCheckStatus || 'SKIPPED').toUpperCase() === 'FAIL' ? 'bad' : ''}" title="${escapeHtml(r.popupCheckReason || 'Link credential popup check')}"><i class="fas fa-shield-halved"></i> Link Popup: ${escapeHtml(String(r.popupCheckStatus || 'SKIPPED').toUpperCase())}</span>` : ''}</span></td>
          <td><span class="rs-attempt">Attempt #${escapeHtml(r.attempts || 1)}</span></td>
          <td class="rs-pay">${r.paymentUrl
            ? `<a href="${safeExternalHref(r.paymentUrl)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(r.paymentUrl)}"><i class="fas fa-link"></i> ${escapeHtml(r.paymentUrl.replace(/^https?:\/\//, ''))}</a>`
            : '<span class="rs-dash">—</span>'}</td>
          <td class="rs-shots">${r.statusOnly
            ? '<span class="rs-dash">—</span>'
            : r.shot
              ? `<a class="rs-shot-link" href="${escapeHtml(r.shot)}" target="_blank" rel="noopener" title="Open the ${escapeHtml(r.shotKind || 'screenshot')} screenshot"><i class="fas fa-image"></i> ${escapeHtml(r.shotKind || 'Screenshot')}</a>`
              : `<span class="rs-shots"><i class="fas fa-image"></i> ${r.screenshots} capture${r.screenshots === 1 ? '' : 's'}</span>`}</td>
          <td class="rs-dur">${r.durationMs ? fmtDur(r.durationMs) : '—'}</td>
          <td class="rs-err">${r.error ? `<a class="rs-err-badge" href="/reports/session/${encodeURIComponent(s.id)}#exec-${encodeURIComponent(r.executionId)}" target="session-report-${escapeHtml(s.id)}" rel="noopener" title="Inspect error details in the session report">View error</a>` : '—'}</td>
          <td class="rs-chev">
            <a class="btn-table btn-table-report" href="/reports/session/${encodeURIComponent(s.id)}#exec-${encodeURIComponent(r.executionId)}" target="session-report-${escapeHtml(s.id)}" rel="noopener" title="Open this script's section in the session report (reuses one tab)">
              <i class="fas fa-file-lines"></i> Open report
            </a>
          </td>
        </tr>`;
      })
      .join('');

    return `<div class="rs-card">
      <div class="rs-card-head">
        <div class="rs-card-title"><i class="fas fa-layer-group"></i> ${/^(RUNNING|QUEUED|PENDING|PAUSED)$/.test(String(s.status || '').toUpperCase()) ? 'Live Execution Session' : 'Execution Session'} #${escapeHtml(s.runNumber != null ? s.runNumber : '—')}${s.testOnLogin ? `<span class="rs-login-badge" title="Logged-In Mode (${escapeHtml(s.loginAuthMode || 'credentials')})"><i class="fas fa-user-check"></i> Logged In</span>` : ''}${s.popupCheckEnabled ? `<span class="rs-login-badge" title="Private Link Credential Popup Check enabled"><i class="fas fa-shield-halved"></i> Link Popup</span>` : ''}</div>
        <div class="rs-card-meta">
          <span><i class="far fa-clock"></i> ${escapeHtml(when)}</span>
          <span><i class="fas fa-list-ul"></i> Total Executions: ${s.tests}</span>
          <span>Status: <b>${escapeHtml(s.status || 'UNKNOWN')}</b></span>
          <a class="rs-open" href="/reports/session/${encodeURIComponent(s.id)}" target="_blank" rel="noopener">Full report ↗</a>
        </div>
      </div>
      <div class="rs-table-wrap">
        <table class="rs-table">
          <thead><tr>
            <th>Test Script</th><th>Environment</th><th>Sections</th><th>Status</th><th>Attempts</th>
            <th>URL</th><th>Screenshot</th><th>Duration</th><th>Error details</th><th>Report</th>
          </tr></thead>
          <tbody>${rows || '<tr><td colspan="10" class="muted">No executions in this session.</td></tr>'}</tbody>
        </table>
      </div>
    </div>`;
  }

  function wireReportRows(container) {
    // Row "Open report" is now a real anchor that reuses one named tab per session and jumps
    // to that script's section (#exec-<id>) in the session report. Nothing to wire here.
  }

  // ── Date tabs (Today / Yesterday / older days) ──────────────────────
  function localDateKey(value) {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function dateTabLabel(key) {
    const parts = String(key || '').split('-').map(Number);
    if (parts.length !== 3 || parts.some((n) => !n)) return key;
    const [y, m, d] = parts;
    const dt = new Date(y, m - 1, d);
    const now = new Date();
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const month = dt.toLocaleString('en-US', { month: 'short' });
    if (key === localDateKey(now)) return `Today (${month} ${d})`;
    if (key === localDateKey(yesterday)) return `Yesterday (${month} ${d})`;
    return `${month} ${d}, ${y}`;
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

  function renderDateTabs(dates, activeDate) {
    const container = document.getElementById('dateTabsContainer');
    if (!container) return;
    container.innerHTML = dates
      .map((key) => `<button type="button" class="date-tab${key === activeDate ? ' active' : ''}" data-date-key="${escapeHtml(key)}"><i class="far fa-calendar-check"></i> ${escapeHtml(dateTabLabel(key))}</button>`)
      .join('');
    container.querySelectorAll('.date-tab').forEach((btn) => {
      btn.addEventListener('click', () => loadReportHub(btn.dataset.dateKey));
    });
    const active = container.querySelector('.date-tab.active');
    if (active) active.scrollIntoView({ block: 'nearest', inline: 'center' });
    updateTabScrollButtons();
  }

  async function loadReportHub(date = '') {
    const tiles = {
      sessions: document.getElementById('tileSessions'),
      executions: document.getElementById('tileExecutions'),
      pass: document.getElementById('tilePass'),
      fail: document.getElementById('tileFail'),
      shots: document.getElementById('tileShots'),
      urls: document.getElementById('tileUrls'),
    };
    const list = document.getElementById('reportSessions');
    const updated = document.getElementById('reportUpdatedAt');
    try {
      const res = await fetch('/api/report/hub' + (date ? '?date=' + encodeURIComponent(date) : ''));
      if (!res.ok) throw new Error('hub ' + res.status);
      const hub = await res.json();
      reportHubData = hub;
      const sessionDates = Array.isArray(hub.availableDates) ? hub.availableDates : [];
      const todayKey = localDateKey(new Date());
      // First load: always open today so the current date is active. Older days stay
      // available as tabs and in the date search box.
      if (!date) {
        return loadReportHub(todayKey);
      }
      // Today is always a tab, even before the first run of the day, so the strip never looks
      // like it is stuck on yesterday.
      const dates = [...new Set([todayKey, ...sessionDates])].sort().reverse();
      renderDateTabs(dates, date);
      const t = hub.totals || {};
      if (tiles.sessions) tiles.sessions.textContent = t.sessions ?? 0;
      if (tiles.executions) tiles.executions.textContent = t.executions ?? 0;
      if (tiles.pass) tiles.pass.textContent = t.pass ?? 0;
      if (tiles.fail) tiles.fail.textContent = t.fail ?? 0;
      if (tiles.shots) tiles.shots.textContent = t.screenshots ?? 0;
      if (tiles.urls) tiles.urls.textContent = t.urls ?? 0;
      if (openLatestSessionBtn) openLatestSessionBtn.disabled = !t.latestSessionId;
      if (updated) {
        updated.textContent = hub.reportUpdatedAt
          ? 'archive updated ' + new Date(hub.reportUpdatedAt).toLocaleString()
          : '';
      }

      const recent = Array.isArray(hub.recent) ? hub.recent : [];
      const picker = document.getElementById('reportDatePicker');
      const clearBtn = document.getElementById('clearReportDateBtn');
      const hint = document.getElementById('reportFilterHint');
      if (picker && picker.value !== date) picker.value = date;
      if (clearBtn) clearBtn.classList.toggle('is-visible', !!date);
      if (hint) {
        hint.textContent = date
          ? `${recent.length} session${recent.length === 1 ? '' : 's'} on ${escapeHtml(date)}`
          : '';
      }
      if (!list) return;
      if (!recent.length) {
        list.innerHTML = date
          ? `<div class="report-session-empty">No sessions recorded on ${escapeHtml(date)}.</div>`
          : '<div class="report-session-empty">No sessions recorded yet — run a test to populate the reports.</div>';
        return;
      }
      list.innerHTML = recent.map(renderReportSession).join('');
      wireReportRows(list);
    } catch (err) {
      console.error('Failed to load report hub:', err);
      if (list) list.innerHTML = '<div class="report-session-empty">Could not load the report hub.</div>';
    }
  }

  // Date search + tab scrolling. Clearing the picker returns to the newest day, as before.
  const reportDatePicker = document.getElementById('reportDatePicker');
  if (reportDatePicker) {
    reportDatePicker.addEventListener('change', () => loadReportHub(reportDatePicker.value || ''));
  }
  const clearReportDateBtn = document.getElementById('clearReportDateBtn');
  if (clearReportDateBtn) {
    clearReportDateBtn.addEventListener('click', () => {
      if (reportDatePicker) reportDatePicker.value = '';
      loadReportHub();
    });
  }
  const tabScrollLeft = document.getElementById('tabScrollLeft');
  if (tabScrollLeft) {
    tabScrollLeft.addEventListener('click', () => {
      const c = document.getElementById('dateTabsContainer');
      if (c) c.scrollBy({ left: -220, behavior: 'smooth' });
    });
  }
  const tabScrollRight = document.getElementById('tabScrollRight');
  if (tabScrollRight) {
    tabScrollRight.addEventListener('click', () => {
      const c = document.getElementById('dateTabsContainer');
      if (c) c.scrollBy({ left: 220, behavior: 'smooth' });
    });
  }
  window.addEventListener('resize', updateTabScrollButtons);

  // One report button: the newest session, in the current layout. The legacy all-dates file
  // (reports/execution-report.html) is still on disk and still served, it just is not linked here.
  if (openLatestSessionBtn) {
    openLatestSessionBtn.addEventListener('click', () => {
      const id = reportHubData && reportHubData.totals && reportHubData.totals.latestSessionId;
      if (id) window.open('/reports/session/' + encodeURIComponent(id), '_blank');
      else showToast('No session report yet — run a test first.', 'info');
    });
  }

  if (openFolderBtn) {
    openFolderBtn.addEventListener('click', () => {
      window.open('/reports/execution-report.html', '_blank');
    });
  }

  // ── Generic In-Page Confirmation Modal ──
  const appConfirmModal = document.getElementById('appConfirmModal');
  const appConfirmTitle = document.getElementById('appConfirmTitle');
  const appConfirmMessage = document.getElementById('appConfirmMessage');
  const appConfirmCloseBtn = document.getElementById('appConfirmCloseBtn');
  const appConfirmCancelBtn = document.getElementById('appConfirmCancelBtn');
  const appConfirmOkBtn = document.getElementById('appConfirmOkBtn');
  let activeConfirmResolver = null;

  function resolveConfirmModal(accepted) {
    if (appConfirmModal) appConfirmModal.classList.add('hidden');
    if (activeConfirmResolver) {
      const done = activeConfirmResolver;
      activeConfirmResolver = null;
      done(Boolean(accepted));
    }
  }

  function showConfirmModal({ title = 'Confirm Action', message = '', confirmText = 'Confirm', danger = false } = {}) {
    if (!appConfirmModal || !appConfirmMessage || !appConfirmOkBtn) {
      return Promise.resolve(true);
    }
    if (activeConfirmResolver) resolveConfirmModal(false);
    if (appConfirmTitle) {
      appConfirmTitle.innerHTML = `<i class="fas ${danger ? 'fa-triangle-exclamation' : 'fa-circle-question'}" style="color: ${danger ? 'var(--danger)' : 'var(--accent)'};"></i> ${escapeHtml(title)}`;
    }
    appConfirmMessage.textContent = String(message || '');
    appConfirmOkBtn.textContent = confirmText;
    appConfirmOkBtn.className = `btn btn-sm ${danger ? 'btn-danger' : 'btn-primary'}`;
    appConfirmModal.classList.remove('hidden');
    appConfirmOkBtn.focus();
    return new Promise((resolve) => {
      activeConfirmResolver = resolve;
    });
  }

  if (appConfirmCloseBtn) appConfirmCloseBtn.addEventListener('click', () => resolveConfirmModal(false));
  if (appConfirmCancelBtn) appConfirmCancelBtn.addEventListener('click', () => resolveConfirmModal(false));
  if (appConfirmOkBtn) appConfirmOkBtn.addEventListener('click', () => resolveConfirmModal(true));
  if (appConfirmModal) {
    appConfirmModal.addEventListener('click', (e) => {
      if (e.target === appConfirmModal) resolveConfirmModal(false);
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && appConfirmModal && !appConfirmModal.classList.contains('hidden')) {
      resolveConfirmModal(false);
    }
  });

  // ── Toast Notifications ──
  function showToast(message, type = 'info') {
    if (!toastContainer) return;
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    const icon =
      type === 'success' ? 'fa-check-circle'
        : type === 'error' ? 'fa-exclamation-circle'
        : type === 'warning' ? 'fa-exclamation-triangle'
        : 'fa-info-circle';
    toast.innerHTML = `<i class="fas ${icon}"></i> <span>${escapeHtml(message)}</span>`;
    toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.style.transition = 'opacity 0.3s ease, transform 0.3s ease';
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px)';
      setTimeout(() => toast.remove(), 300);
    }, 4500);
  }

  function getDefaultBackupName() {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const hh = String(now.getHours()).padStart(2, '0');
    const min = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    return `backup-${yyyy}-${mm}-${dd}_${hh}-${min}-${ss}`;
  }

  // ── Reset & Backup Modal Management ──
  function openResetModal() {
    if (isRunActive || isResettingData) return;
    if (backupBeforeClearCheckbox) {
      backupBeforeClearCheckbox.checked = true;
    }
    if (backupOptionsWrap) {
      backupOptionsWrap.style.display = 'flex';
    }
    if (backupFolderNameInput) {
      backupFolderNameInput.value = getDefaultBackupName();
    }
    if (affectedActionLabel) {
      affectedActionLabel.textContent = 'backed up & deleted';
    }
    if (confirmResetBtnText) {
      confirmResetBtnText.textContent = 'Create Backup & Clear Everything';
    }
    if (confirmResetBtnIcon) {
      confirmResetBtnIcon.className = 'fas fa-shield-alt';
    }
    if (confirmResetModalBtn) {
      confirmResetModalBtn.disabled = false;
      confirmResetModalBtn.innerHTML = '<i class="fas fa-shield-alt" id="confirmResetBtnIcon"></i> <span id="confirmResetBtnText">Create Backup & Clear Everything</span>';
    }
    if (resetConfirmModal) {
      resetConfirmModal.classList.remove('hidden');
      document.body.style.overflow = 'hidden';
    }
  }

  function closeResetModal() {
    if (resetConfirmModal) {
      resetConfirmModal.classList.add('hidden');
      document.body.style.overflow = '';
    }
  }

  if (backupBeforeClearCheckbox) {
    backupBeforeClearCheckbox.addEventListener('change', () => {
      const willBackup = backupBeforeClearCheckbox.checked;
      if (backupOptionsWrap) {
        backupOptionsWrap.style.display = willBackup ? 'flex' : 'none';
      }
      if (affectedActionLabel) {
        affectedActionLabel.textContent = willBackup ? 'backed up & deleted' : 'permanently deleted (no backup)';
      }
      const btnSpan = document.getElementById('confirmResetBtnText');
      const btnIcon = document.getElementById('confirmResetBtnIcon');
      if (btnSpan) {
        btnSpan.textContent = willBackup ? 'Create Backup & Clear Everything' : 'Clear Everything Without Backup';
      }
      if (btnIcon) {
        btnIcon.className = willBackup ? 'fas fa-shield-alt' : 'fas fa-trash-alt';
      }
    });
  }

  if (closeResetModalBtn) closeResetModalBtn.addEventListener('click', closeResetModal);
  if (cancelResetModalBtn) cancelResetModalBtn.addEventListener('click', closeResetModal);
  if (resetConfirmModal) {
    resetConfirmModal.addEventListener('click', (e) => {
      if (e.target === resetConfirmModal && !isResettingData) closeResetModal();
    });
  }

  if (resetDataBtn) {
    resetDataBtn.addEventListener('click', () => {
      if (isRunActive || isResettingData) return;
      openResetModal();
    });
  }

  if (confirmResetModalBtn) {
    confirmResetModalBtn.addEventListener('click', async () => {
      if (isRunActive || isResettingData) return;
      isResettingData = true;
      confirmResetModalBtn.disabled = true;
      if (cancelResetModalBtn) cancelResetModalBtn.disabled = true;
      if (closeResetModalBtn) closeResetModalBtn.disabled = true;

      const shouldBackup = backupBeforeClearCheckbox ? backupBeforeClearCheckbox.checked : true;
      const backupName = backupFolderNameInput ? backupFolderNameInput.value.trim() : '';

      confirmResetModalBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> ' + (shouldBackup ? 'Backing up & clearing...' : 'Clearing data...');
      updateButtonStates();

      try {
        const res = await fetch('/api/reset', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ backup: shouldBackup, backupName })
        });
        const data = await res.json();

        if (data.success) {
          closeResetModal();
          executionMap.clear();
          executionErrorStore.clear();
          if (progressPanel) progressPanel.style.display = 'none';
          if (resultsList) resultsList.innerHTML = '';
          currentSessionId = null;
          isRunActive = false;
          updateButtonStates();
          checkReportAvailable();

          if (data.backupCreated && data.backup) {
            showToast(`Cleared successfully! Backup saved to ${data.backup.folderName} (${data.backup.screenshotsCount} screenshots, Excel & HTML reports)`, 'success');
          } else {
            showToast('All reports, Excel files, execution history, and screenshots have been cleared.', 'info');
          }
        } else {
          showToast('Failed to clear data: ' + (data.error || 'Unknown error'), 'error');
        }
      } catch (err) {
        console.error('Error during reset/backup:', err);
        showToast('Error resetting data: ' + err.message, 'error');
      } finally {
        isResettingData = false;
        confirmResetModalBtn.disabled = false;
        if (cancelResetModalBtn) cancelResetModalBtn.disabled = false;
        if (closeResetModalBtn) closeResetModalBtn.disabled = false;
        updateButtonStates();
      }
    });
  }

  // ── Open Excel Report Handler ──
  if (openExcelReportBtn) {
    openExcelReportBtn.addEventListener('click', async () => {
      try {
        openExcelReportBtn.disabled = true;
        const origHtml = openExcelReportBtn.innerHTML;
        openExcelReportBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Loading Excel...';
        const res = await fetch('/api/report/excel');
        const data = await res.json();
        if (res.ok && data.exists && data.path) {
          window.open(data.path + '?t=' + Date.now(), '_blank');
        } else {
          showToast(data.error || 'No Excel report generated yet. Run a test session first.', 'warning');
        }
      } catch (err) {
        showToast('Error opening Excel report: ' + err.message, 'error');
      } finally {
        openExcelReportBtn.disabled = false;
        openExcelReportBtn.innerHTML = '<i class="fas fa-file-excel" style="color: #107c41;"></i> Open Excel Report (.xlsx)';
      }
    });
  }

  // ── Backups List Modal Management ──
  const deleteAllBackupsWrap = document.getElementById('deleteAllBackupsWrap');
  let confirmingDeleteBackup = null;
  let confirmingDeleteAllBackups = false;
  let cachedBackupsList = [];

  function renderDeleteAllToolbar() {
    if (!deleteAllBackupsWrap) return;
    if (cachedBackupsList.length < 2) {
      confirmingDeleteAllBackups = false;
      deleteAllBackupsWrap.style.display = 'none';
      deleteAllBackupsWrap.classList.add('hidden');
      return;
    }
    deleteAllBackupsWrap.classList.remove('hidden');
    deleteAllBackupsWrap.style.display = 'flex';
    if (confirmingDeleteAllBackups) {
      deleteAllBackupsWrap.innerHTML = `
        <span style="font-size: 12px; color: var(--danger); font-weight: 600;">Delete all ${cachedBackupsList.length}?</span>
        <button type="button" class="btn btn-danger btn-sm" data-backup-action="confirm-delete-all">
          <i class="fas fa-check"></i> Yes, Delete All
        </button>
        <button type="button" class="btn btn-secondary btn-sm" data-backup-action="cancel-delete-all">
          Cancel
        </button>
      `;
    } else {
      deleteAllBackupsWrap.innerHTML = `
        <button type="button" class="btn btn-danger-outline btn-sm" data-backup-action="ask-delete-all" style="margin-left: 0;" title="Delete all saved backup archives">
          <i class="fas fa-trash-alt"></i> Delete All
        </button>
      `;
    }
  }

  function renderBackupsList() {
    if (!backupsListContainer) return;
    renderDeleteAllToolbar();

    if (cachedBackupsList.length === 0) {
      backupsListContainer.innerHTML = `
        <div style="text-align: center; padding: 36px 16px; background: var(--bg-tertiary); border: 1px dashed var(--border); border-radius: 8px; color: var(--text-muted);">
          <i class="fas fa-box-open fa-2x" style="margin-bottom: 8px; opacity: 0.5;"></i>
          <p style="margin: 0; font-size: 13.5px; font-weight: 600;">No Backups Found</p>
          <p style="margin: 4px 0 0 0; font-size: 12px;">When you click "Clear Reports / Reset Test Data", you can choose to create a full backup archive.</p>
        </div>
      `;
      return;
    }

    backupsListContainer.innerHTML = cachedBackupsList.map(b => {
      const folderName = String(b.folderName || '');
      const encodedName = encodeURIComponent(folderName);
      const dateFormatted = b.createdAt ? new Date(b.createdAt).toLocaleString() : folderName;
      const screenshots = b.screenshotsCount || 0;
      const size = b.totalSizeFormatted || 'N/A';
      const sessions = b.sessionsCount != null ? b.sessionsCount : '—';
      const execs = b.executionsCount != null ? b.executionsCount : '—';
      const isConfirming = confirmingDeleteBackup === folderName;

      const actionsHtml = isConfirming
        ? `
          <span style="font-size: 12px; color: var(--danger); font-weight: 600;">Delete archive?</span>
          <button type="button" class="btn btn-danger btn-sm" data-backup-action="confirm-delete" data-backup-name="${escapeHtml(folderName)}">
            <i class="fas fa-trash-alt"></i> Confirm
          </button>
          <button type="button" class="btn btn-secondary btn-sm" data-backup-action="cancel-delete" data-backup-name="${escapeHtml(folderName)}">
            Cancel
          </button>
        `
        : `
          <a href="/backups/${encodedName}/reports/execution-report.html" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm" style="text-decoration: none;" title="Open the archived HTML execution report snapshot in a new tab">
            <i class="fas fa-external-link-alt"></i> View Report
          </a>
          <a href="/backups/${encodedName}/README.txt" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm" style="text-decoration: none;" title="Open the plain-text backup summary and restore instructions">
            <i class="fas fa-file-lines"></i> Manifest
          </a>
          <button type="button" class="btn btn-danger-outline btn-sm" style="margin-left: 0;" data-backup-action="ask-delete" data-backup-name="${escapeHtml(folderName)}" title="Permanently delete this backup archive">
            <i class="fas fa-trash-alt"></i> Delete
          </button>
        `;

      return `
        <div style="background: var(--bg-secondary); border: 1px solid ${isConfirming ? '#fecaca' : 'var(--border)'}; border-radius: 8px; padding: 12px 16px; display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;">
          <div style="display: flex; flex-direction: column; gap: 3px;">
            <div style="display: flex; align-items: center; gap: 8px;">
              <i class="fas fa-archive" style="color: var(--accent);"></i>
              <strong style="font-family: monospace; font-size: 13px; color: var(--text-primary);">${escapeHtml(folderName)}</strong>
            </div>
            <div style="font-size: 11.5px; color: var(--text-muted);">
              Created: ${escapeHtml(dateFormatted)} &bull; ${escapeHtml(size)} &bull; ${escapeHtml(sessions)} sessions (${escapeHtml(execs)} runs) &bull; ${escapeHtml(screenshots)} screenshots
            </div>
          </div>
          <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
            ${actionsHtml}
          </div>
        </div>
      `;
    }).join('');
  }

  async function loadBackupsList() {
    if (!backupsListContainer) return;
    confirmingDeleteBackup = null;
    confirmingDeleteAllBackups = false;
    backupsListContainer.innerHTML = '<div style="text-align: center; padding: 24px; color: var(--text-muted);"><i class="fas fa-spinner fa-spin fa-2x"></i><p style="margin-top: 8px;">Loading backups...</p></div>';

    try {
      const res = await fetch('/api/backups');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      cachedBackupsList = data.backups || [];
      renderBackupsList();
    } catch (err) {
      console.error('Failed to load backups:', err);
      cachedBackupsList = [];
      renderDeleteAllToolbar();
      backupsListContainer.innerHTML = `<div style="color: var(--danger); padding: 16px; font-size: 13px;">Error loading backups: ${escapeHtml(err.message)}</div>`;
    }
  }

  async function performDeleteBackup(folderName, triggerBtn) {
    if (!folderName) return;
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Deleting...';
    }
    try {
      const res = await fetch(`/api/backups/${encodeURIComponent(folderName)}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || `Failed to delete backup (HTTP ${res.status})`);
      }
      confirmingDeleteBackup = null;
      cachedBackupsList = cachedBackupsList.filter(b => b.folderName !== folderName);
      renderBackupsList();
      showToast(`Deleted backup ${folderName}`, 'success');
    } catch (err) {
      console.error('Failed to delete backup:', err);
      showToast(err.message || 'Failed to delete backup', 'error');
      confirmingDeleteBackup = null;
      renderBackupsList();
    }
  }

  async function performDeleteAllBackups(triggerBtn) {
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Deleting...';
    }
    try {
      const res = await fetch('/api/backups', { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || `Failed to delete backups (HTTP ${res.status})`);
      }
      confirmingDeleteAllBackups = false;
      confirmingDeleteBackup = null;
      cachedBackupsList = [];
      renderBackupsList();
      showToast(data.message || 'All backups deleted', 'success');
    } catch (err) {
      console.error('Failed to delete all backups:', err);
      showToast(err.message || 'Failed to delete backups', 'error');
      confirmingDeleteAllBackups = false;
      renderDeleteAllToolbar();
    }
  }

  if (backupsListContainer) {
    backupsListContainer.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-backup-action]');
      if (!btn) return;
      const action = btn.dataset.backupAction;
      const folderName = btn.dataset.backupName;
      if (action === 'ask-delete' && folderName) {
        confirmingDeleteAllBackups = false;
        confirmingDeleteBackup = folderName;
        renderBackupsList();
      } else if (action === 'cancel-delete') {
        confirmingDeleteBackup = null;
        renderBackupsList();
      } else if (action === 'confirm-delete' && folderName) {
        performDeleteBackup(folderName, btn);
      }
    });
  }

  if (deleteAllBackupsWrap) {
    deleteAllBackupsWrap.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-backup-action]');
      if (!btn) return;
      const action = btn.dataset.backupAction;
      if (action === 'ask-delete-all') {
        confirmingDeleteBackup = null;
        confirmingDeleteAllBackups = true;
        renderBackupsList();
      } else if (action === 'cancel-delete-all') {
        confirmingDeleteAllBackups = false;
        renderDeleteAllToolbar();
      } else if (action === 'confirm-delete-all') {
        performDeleteAllBackups(btn);
      }
    });
  }

  function openBackupsModal() {
    if (!backupsListModal) return;
    backupsListModal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    loadBackupsList();
  }

  function closeBackupsModal() {
    if (!backupsListModal) return;
    confirmingDeleteBackup = null;
    confirmingDeleteAllBackups = false;
    backupsListModal.classList.add('hidden');
    document.body.style.overflow = '';
  }

  if (viewBackupsBtn) viewBackupsBtn.addEventListener('click', openBackupsModal);
  if (closeBackupsModalBtn) closeBackupsModalBtn.addEventListener('click', closeBackupsModal);
  if (closeBackupsModalFooterBtn) closeBackupsModalFooterBtn.addEventListener('click', closeBackupsModal);
  if (refreshBackupsBtn) refreshBackupsBtn.addEventListener('click', loadBackupsList);
  if (backupsListModal) {
    backupsListModal.addEventListener('click', (e) => {
      if (e.target === backupsListModal) closeBackupsModal();
    });
  }

  async function loadSettings() {
    try {
      const res = await fetch('/api/settings');
      const data = await res.json();
      if (data.settings) {
        if (settingExcludeStopped) settingExcludeStopped.checked = !!data.settings.excludeStoppedSessions;
        if (settingHideIncomplete) settingHideIncomplete.checked = !!data.settings.hideIncompleteTests;
        if (settingEnableScreenshot) settingEnableScreenshot.checked = !!data.settings.enableScreenshotCapture;
      }
    } catch (err) {
      console.error('Failed to load settings:', err);
    }
  }

  async function updateSettings() {
    try {
      const scrollPos = window.scrollY;
      const payload = {
        excludeStoppedSessions: settingExcludeStopped ? settingExcludeStopped.checked : false,
        hideIncompleteTests: settingHideIncomplete ? settingHideIncomplete.checked : false,
        enableScreenshotCapture: settingEnableScreenshot ? settingEnableScreenshot.checked : false,
      };
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        if (typeof loadReportHub === 'function') {
          await loadReportHub();
        }
        window.scrollTo({ top: scrollPos, behavior: 'instant' });
      }
    } catch (err) {
      console.error('Failed to update settings:', err);
    }
  }

  if (settingExcludeStopped) {
    settingExcludeStopped.addEventListener('change', updateSettings);
  }
  if (settingHideIncomplete) {
    settingHideIncomplete.addEventListener('change', updateSettings);
  }
  if (settingEnableScreenshot) {
    settingEnableScreenshot.addEventListener('change', updateSettings);
  }

  function setStatusVerificationsMessage(message, isError = false) {
    if (!statusVerificationsEditorMessage) return;
    statusVerificationsEditorMessage.textContent = message;
    statusVerificationsEditorMessage.style.color = isError ? 'var(--danger)' : 'var(--text-secondary)';
  }

  async function readStatusVerificationsResponse(response) {
    const contentType = response.headers.get('content-type') || '';
    if (!/application\/json/i.test(contentType)) {
      if (response.status === 404) {
        throw new Error('The dashboard server has not loaded this editor API yet. Restart the server, refresh the dashboard, and try again.');
      }
      throw new Error(`Unexpected server response (${response.status}; ${contentType || 'unknown content type'}).`);
    }

    const data = await response.json();
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
    return data;
  }

  async function loadStatusVerifications() {
    if (!statusVerificationsEditor || !saveStatusVerificationsBtn) return;
    statusVerificationsEditor.disabled = true;
    saveStatusVerificationsBtn.disabled = true;
    setStatusVerificationsMessage('Loading tests/status-verifications.json...');
    try {
      const response = await fetch('/api/status-verifications');
      const data = await readStatusVerificationsResponse(response);
      if (typeof data.content !== 'string') throw new Error('The server response did not include the JSON file contents.');
      statusVerificationsEditor.value = data.content;
      statusVerificationsEditor.disabled = false;
      saveStatusVerificationsBtn.disabled = false;
      setStatusVerificationsMessage(`Loaded ${data.path}.`);
    } catch (err) {
      setStatusVerificationsMessage(`Could not load the JSON file: ${err.message}`, true);
    }
  }

  function openStatusVerificationsModal() {
    if (!statusVerificationsModal) return;
    statusVerificationsModal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    loadStatusVerifications();
  }

  function closeStatusVerificationsModal() {
    if (!statusVerificationsModal) return;
    statusVerificationsModal.classList.add('hidden');
    document.body.style.overflow = '';
  }

  async function saveStatusVerifications() {
    if (!statusVerificationsEditor || !saveStatusVerificationsBtn) return;
    let parsed;
    try {
      parsed = JSON.parse(statusVerificationsEditor.value);
    } catch (err) {
      setStatusVerificationsMessage(`Invalid JSON: ${err.message}`, true);
      return;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) ||
        !parsed.portals || typeof parsed.portals !== 'object' || Array.isArray(parsed.portals)) {
      setStatusVerificationsMessage('The file must contain a top-level "portals" object.', true);
      return;
    }

    saveStatusVerificationsBtn.disabled = true;
    setStatusVerificationsMessage('Saving tests/status-verifications.json...');
    try {
      const response = await fetch('/api/status-verifications', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: statusVerificationsEditor.value }),
      });
      const data = await readStatusVerificationsResponse(response);
      if (!data.success) throw new Error(data.error || 'The server did not confirm the save.');
      setStatusVerificationsMessage(`Saved ${data.path}.`);
    } catch (err) {
      setStatusVerificationsMessage(`Could not save the JSON file: ${err.message}`, true);
    } finally {
      saveStatusVerificationsBtn.disabled = false;
    }
  }

  if (editStatusVerificationsBtn) editStatusVerificationsBtn.addEventListener('click', openStatusVerificationsModal);
  if (closeStatusVerificationsModalBtn) closeStatusVerificationsModalBtn.addEventListener('click', closeStatusVerificationsModal);
  if (closeStatusVerificationsFooterBtn) closeStatusVerificationsFooterBtn.addEventListener('click', closeStatusVerificationsModal);
  if (saveStatusVerificationsBtn) saveStatusVerificationsBtn.addEventListener('click', saveStatusVerifications);
  if (statusVerificationsModal) {
    statusVerificationsModal.addEventListener('click', (event) => {
      if (event.target === statusVerificationsModal) closeStatusVerificationsModal();
    });
  }

  // ── Help Guide Modal ──
  const helpGuideBtn = document.getElementById('helpGuideBtn');
  const helpGuideModal = document.getElementById('helpGuideModal');
  const helpGuideModalCloseBtn = document.getElementById('helpGuideModalCloseBtn');
  const helpGuideOkBtn = document.getElementById('helpGuideOkBtn');

  function openHelpGuideModal() {
    if (helpGuideModal) helpGuideModal.classList.remove('hidden');
  }

  function closeHelpGuideModal() {
    if (helpGuideModal) helpGuideModal.classList.add('hidden');
  }

  if (helpGuideBtn) {
    helpGuideBtn.addEventListener('click', openHelpGuideModal);
  }
  if (helpGuideModalCloseBtn) {
    helpGuideModalCloseBtn.addEventListener('click', closeHelpGuideModal);
  }
  if (helpGuideOkBtn) {
    helpGuideOkBtn.addEventListener('click', closeHelpGuideModal);
  }

  if (helpGuideModal) {
    helpGuideModal.addEventListener('click', (e) => {
      if (e.target === helpGuideModal) closeHelpGuideModal();
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && helpGuideModal && !helpGuideModal.classList.contains('hidden')) {
      closeHelpGuideModal();
    }
  });

  // ── System Memory & Device Specs Status Check ──
  const memoryGuardBadge = document.getElementById('memoryGuardBadge');
  const memoryGuardHint = document.getElementById('memoryGuardHint');
  const batchSizeInput = document.getElementById('batchSize');
  let userHasManuallyChangedBatch = false;
  // Initial load
  loadSettings();
  loadTests();
  setInterval(refreshStatuses, 20000);
  loadLatestSession();
  checkReportAvailable();
  checkSystemStatus(true);
  updateButtonStates();


  async function checkSystemStatus(isInitial = false) {
    try {
      const rawVal = batchSizeInput ? parseInt(batchSizeInput.value, 10) : 5;
      const requested = isNaN(rawVal) || rawVal < 1 ? 5 : rawVal;
      const res = await fetch(`/api/system-status?batch=${requested}`);
      if (!res.ok) return;
      const data = await res.json();

      // Auto-adjust default batch concurrency if on initial load and user hasn't typed a custom value
      if (isInitial && batchSizeInput && !userHasManuallyChangedBatch && data.recommendedBatch) {
        if (parseInt(batchSizeInput.value, 10) !== data.recommendedBatch) {
          batchSizeInput.value = data.recommendedBatch;
        }
      }

      const totalGB = data.totalMemMB ? (data.totalMemMB / 1024).toFixed(1) : '4.0';

      const cpuCores = data.cpuCores || 2;
      if (memoryGuardBadge) {
        if (data.isThrottled) {
          memoryGuardBadge.textContent = `Throttled: ${data.effectiveConcurrency} Safe`;
          memoryGuardBadge.title = `Throttled: Max ${data.effectiveConcurrency} Safe (${data.freeMemMB}MB Free)`;
          memoryGuardBadge.style.backgroundColor = '#f59e0b';
          memoryGuardBadge.style.color = '#ffffff';
        } else {
          memoryGuardBadge.textContent = `Auto: ${data.recommendedBatch} Safe · ${totalGB}GB RAM`;
          memoryGuardBadge.title = `Auto-Detected: ${data.recommendedBatch} Safe (${cpuCores} vCPU, ${totalGB}GB RAM)`;
          memoryGuardBadge.style.backgroundColor = '';
          memoryGuardBadge.style.color = '';
        }
      }

      if (memoryGuardHint) {
        if (data.isThrottled) {
          memoryGuardHint.textContent = `RAM guard: throttled to ${data.effectiveConcurrency} worker(s).`;
          memoryGuardHint.title = `RAM Safety Guard active: Requested ${data.requestedBatch}, auto-throttling to max ${data.effectiveConcurrency} worker(s) to prevent system freeze.`;
        } else {
          memoryGuardHint.textContent = `Auto-set for ${cpuCores} vCPU · ${totalGB}GB RAM`;
          memoryGuardHint.title = `Auto-calculated ${data.recommendedBatch} parallel workers for your hardware (${cpuCores} vCPUs, ${totalGB}GB RAM, ${data.freeMemMB}MB free).`;
        }
      }
    } catch (err) {
      console.warn('Failed to fetch system status:', err);
    }
  }

  if (batchSizeInput) {
    batchSizeInput.addEventListener('input', () => {
      userHasManuallyChangedBatch = true;
      checkSystemStatus(false);
    });
  }

  // ── Lightweight System Health & Connection Status Indicator ──
  const serverStatusBadge = document.getElementById('serverStatus');
  const serverStatusText = document.getElementById('serverStatusText');
  const healthStatusModal = document.getElementById('healthStatusModal');
  const closeHealthModalBtn = document.getElementById('closeHealthModalBtn');
  const closeHealthModalFooterBtn = document.getElementById('closeHealthModalFooterBtn');
  const recheckHealthBtn = document.getElementById('recheckHealthBtn');
  const recheckIcon = document.getElementById('recheckIcon');
  const healthBannerDot = document.getElementById('healthBannerDot');
  const healthBannerText = document.getElementById('healthBannerText');
  const healthCheckList = document.getElementById('healthCheckList');
  const healthGuidanceBox = document.getElementById('healthGuidanceBox');
  const healthGuidanceText = document.getElementById('healthGuidanceText');

  async function runLightweightHealthCheck() {
    if (recheckIcon) recheckIcon.classList.add('fa-spin');

    try {
      const res = await fetch('/api/health-check');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      renderHealthStatus(data);
    } catch (err) {
      console.warn('Health check failed:', err);
      renderHealthStatus({
        apiReachable: false,
        playwrightAvailable: false,
        chromiumInstalled: false,
        firefoxInstalled: false,
        webkitInstalled: false,
        captchaExtensionInstalled: false,
        visualCompareAvailable: false,
        storeReadable: false,
        totalMemMB: 0,
        freeMemMB: 0,
        cpuCores: 0,
        isLowMemory: false,
        specCount: 0,
        error: err.message,
      });
    } finally {
      if (recheckIcon) recheckIcon.classList.remove('fa-spin');
    }
  }

  function renderHealthStatus(data) {
    currentHealthData = data;
    updateEngineAvailabilityUI(data);
    // Determine overall state: 'ready' | 'warning' | 'error' | 'disconnected'
    let state = 'ready';
    let overallText = 'System Ready — Desktop Chromium & core services operational';
    let badgeText = 'System Ready';

    if (!data.apiReachable) {
      state = 'disconnected';
      overallText = 'Disconnected — Backend Server Unreachable';
      badgeText = 'Disconnected';
    } else if (!data.playwrightAvailable || !data.chromiumInstalled) {
      state = 'error';
      overallText = 'Action Needed — Playwright framework or Chromium engine missing';
      badgeText = 'Engine Missing';
    } else if (data.isLowMemory) {
      state = 'warning';
      overallText = 'Notice — System memory is low, batch concurrency throttled';
      badgeText = 'Low Memory';
    } else if (!data.captchaExtensionInstalled || data.storeReadable === false) {
      state = 'warning';
      overallText = 'System Ready with Warnings — Check action guidance below';
      badgeText = 'System Warning';
    } else {
      state = 'ready';
      overallText = 'System Ready — All mandatory checks passed (Desktop Chromium ready)';
      badgeText = 'System Ready';
    }

    // 0. Update App Title Heading if provided by server
    if (data.appTitle) {
      const appHeading = document.getElementById('appTitleHeading');
      if (appHeading) appHeading.textContent = data.appTitle;
      document.title = `${data.appTitle} Dashboard`;
    }

    // 1. Update Header Badge
    if (serverStatusBadge) {
      serverStatusBadge.className = `status-badge clickable-status-badge status-${state}`;
    }
    if (serverStatusText) {
      serverStatusText.textContent = badgeText;
    }

    // 2. Update Modal Banner
    if (healthBannerDot) {
      healthBannerDot.className = `health-banner-dot status-${state}`;
    }
    if (healthBannerText) {
      healthBannerText.textContent = overallText;
    }

    // 3. Render Checklist Grid
    if (healthCheckList) {
      const items = [
        {
          title: 'Backend API',
          subtitle: data.apiReachable
            ? `Express server active on port ${data.port || 3000}`
            : 'Server endpoint unreachable',
          status: data.apiReachable ? 'ready' : 'disconnected',
          badge: data.apiReachable ? 'Connected' : 'Offline',
          icon: 'fa-server'
        },
        {
          title: 'Data Store & Specs',
          subtitle: !data.apiReachable
            ? 'Unavailable while backend is offline'
            : data.storeReadable
              ? `data/store.json healthy (${data.specCount ?? 0} spec files loaded)`
              : 'Unable to read data/store.json',
          status: !data.apiReachable ? 'muted' : (data.storeReadable ? 'ready' : 'error'),
          badge: !data.apiReachable ? 'Offline' : (data.storeReadable ? 'Healthy' : 'Error'),
          icon: 'fa-database'
        },
        {
          title: 'Playwright Framework',
          subtitle: data.playwrightAvailable ? 'Core @playwright/test library loaded' : 'Package @playwright/test missing',
          status: data.playwrightAvailable ? 'ready' : 'error',
          badge: data.playwrightAvailable ? 'Available' : 'Missing',
          icon: 'fa-vial'
        },
        {
          title: 'Chromium Engine (Primary)',
          subtitle: data.chromiumInstalled
            ? 'Desktop Chromium ready (all sections & visual comparison)'
            : 'Chromium binary not downloaded',
          status: data.chromiumInstalled ? 'ready' : 'error',
          badge: data.chromiumInstalled ? 'Installed' : 'Missing',
          icon: 'fa-chrome'
        },
        {
          title: 'reCAPTCHA Solver Extension',
          subtitle: data.captchaExtensionInstalled
            ? 'Unpacked extension ready for Desktop Chromium'
            : 'extensions/free-ai-recaptcha missing (Status/Contact captchas may block)',
          status: !data.apiReachable ? 'muted' : (data.captchaExtensionInstalled ? 'ready' : 'warning'),
          badge: !data.apiReachable ? 'Unknown' : (data.captchaExtensionInstalled ? 'Loaded' : 'Missing'),
          icon: 'fa-shield-halved'
        },
        {
          title: 'Visual Comparison Engine',
          subtitle: data.visualCompareAvailable
            ? 'pixelmatch & pngjs ready (Desktop Chromium baselines)'
            : 'pixelmatch / pngjs packages unavailable',
          status: !data.apiReachable ? 'muted' : (data.visualCompareAvailable ? 'ready' : 'warning'),
          badge: !data.apiReachable ? 'Unknown' : (data.visualCompareAvailable ? 'Ready' : 'Unavailable'),
          icon: 'fa-images'
        },
        {
          title: 'Firefox Engine (Optional)',
          subtitle: data.firefoxInstalled
            ? 'Firefox binary ready (Application Flow only)'
            : 'Not installed — selection is blocked. Run: npx playwright install firefox',
          status: data.firefoxInstalled ? 'ready' : 'warning',
          badge: data.firefoxInstalled ? 'Installed' : 'Not Installed',
          icon: 'fa-firefox-browser'
        },
        {
          title: 'WebKit Engine (Optional)',
          subtitle: data.webkitInstalled
            ? 'WebKit Safari ready (Application Flow only)'
            : 'Not installed — selection is blocked. Run: npx playwright install webkit',
          status: data.webkitInstalled ? 'ready' : 'warning',
          badge: data.webkitInstalled ? 'Installed' : 'Not Installed',
          icon: 'fa-safari'
        },
        {
          title: 'System Memory & CPU',
          subtitle: data.totalMemMB
            ? `${data.freeMemMB}MB free / ${data.totalMemMB}MB total (${data.cpuCores} vCPUs · ${data.osPlatform || 'linux'})`
            : 'System metrics unavailable',
          status: !data.apiReachable ? 'muted' : (data.isLowMemory ? 'warning' : 'ready'),
          badge: !data.apiReachable ? 'Unknown' : (data.isLowMemory ? 'Low RAM' : 'Adequate'),
          icon: 'fa-microchip'
        }
      ];

      healthCheckList.innerHTML = items.map(item => {
        let iconHtml = '';
        let badgeClass = '';
        if (item.status === 'ready') {
          iconHtml = '<i class="fas fa-check-circle text-success health-card-icon" style="color: #16a34a;"></i>';
          badgeClass = 'badge-ready';
        } else if (item.status === 'warning') {
          iconHtml = '<i class="fas fa-exclamation-triangle text-warning health-card-icon" style="color: #d97706;"></i>';
          badgeClass = 'badge-warning';
        } else if (item.status === 'error') {
          iconHtml = '<i class="fas fa-times-circle text-danger health-card-icon" style="color: #dc2626;"></i>';
          badgeClass = 'badge-error';
        } else {
          iconHtml = '<i class="fas fa-minus-circle text-muted health-card-icon" style="color: #94a3b8;"></i>';
          badgeClass = 'badge-muted';
        }

        return `
          <div class="health-card">
            <div class="health-card-left">
              ${iconHtml}
              <div class="health-card-info">
                <span class="health-card-title">${escapeHtml(item.title)}</span>
                <span class="health-card-subtitle">${escapeHtml(item.subtitle)}</span>
              </div>
            </div>
            <span class="health-card-badge ${badgeClass}">${escapeHtml(item.badge)}</span>
          </div>
        `;
      }).join('');
    }

    // 4. Render Action Guidance Box if any issues exist
    const tips = [];
    if (!data.apiReachable) {
      tips.push('Ensure the Express backend server is running on port 3000.');
    }
    if (data.apiReachable && data.storeReadable === false) {
      tips.push('Verify <code>data/store.json</code> exists and is valid JSON.');
    }
    if (!data.playwrightAvailable) {
      tips.push('Run <code>npm install</code> in terminal to install @playwright/test.');
    }
    if (!data.chromiumInstalled) {
      tips.push('To install the primary Chromium browser engine: <code>npx playwright install chromium</code>');
    }
    if (data.apiReachable && !data.captchaExtensionInstalled) {
      tips.push('Run <code>npm run captcha:extension</code> to unpack the reCAPTCHA solver extension into <code>extensions/free-ai-recaptcha</code>.');
    }
    if (data.isLowMemory) {
      tips.push(`Free RAM is low (${data.freeMemMB}MB). Lower the Batch Concurrency setting to avoid memory throttling.`);
    }

    if (healthGuidanceBox && healthGuidanceText) {
      if (tips.length > 0) {
        healthGuidanceText.innerHTML = tips.map(t => `<p>&bull; ${t}</p>`).join('');
        healthGuidanceBox.classList.remove('hidden');
      } else {
        healthGuidanceBox.classList.add('hidden');
      }
    }
  }

  // Modal Open / Close Handlers
  function openHealthModal() {
    if (healthStatusModal) healthStatusModal.classList.remove('hidden');
  }

  function closeHealthModal() {
    if (healthStatusModal) healthStatusModal.classList.add('hidden');
  }

  if (serverStatusBadge) {
    serverStatusBadge.addEventListener('click', openHealthModal);
  }
  if (closeHealthModalBtn) {
    closeHealthModalBtn.addEventListener('click', closeHealthModal);
  }
  if (closeHealthModalFooterBtn) {
    closeHealthModalFooterBtn.addEventListener('click', closeHealthModal);
  }
  if (recheckHealthBtn) {
    recheckHealthBtn.addEventListener('click', runLightweightHealthCheck);
  }

  if (healthStatusModal) {
    healthStatusModal.addEventListener('click', (e) => {
      if (e.target === healthStatusModal) closeHealthModal();
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && healthStatusModal && !healthStatusModal.classList.contains('hidden')) {
      closeHealthModal();
    }
  });

  // Run health check and setup controls ONCE on initial dashboard load
  setupTimeoutControls();
  runLightweightHealthCheck();

  // ─── DYNAMIC GLOBAL FLOATING TOOLTIP SYSTEM ───
  // Creates a single portal element directly on <body> to bypass all card/grid overflow and stacking contexts.
  let globalTooltipEl = document.getElementById('global-floating-tooltip');
  if (!globalTooltipEl) {
    globalTooltipEl = document.createElement('div');
    globalTooltipEl.id = 'global-floating-tooltip';
    globalTooltipEl.className = 'global-floating-tooltip';
    globalTooltipEl.innerHTML = `
      <div id="globalTooltipContent"></div>
      <div class="tooltip-arrow" id="globalTooltipArrow"></div>
    `;
    document.body.appendChild(globalTooltipEl);
  }

  let activeTooltipContainer = null;

  function positionFloatingTooltip(container) {
    if (!globalTooltipEl || !container) return;
    const sourcePopup = container.querySelector('.tooltip-popup');
    if (!sourcePopup) return;

    const contentEl = document.getElementById('globalTooltipContent');
    const arrowEl = document.getElementById('globalTooltipArrow');
    if (!contentEl || !arrowEl) return;

    // Populate content
    contentEl.innerHTML = sourcePopup.innerHTML;

    // Check special width mode (e.g. screenshot guide)
    if (sourcePopup.classList.contains('screenshot-tooltip')) {
      globalTooltipEl.classList.add('screenshot-tooltip-mode');
    } else {
      globalTooltipEl.classList.remove('screenshot-tooltip-mode');
    }

    // Get trigger target icon bounds
    const triggerIcon = container.querySelector('.tooltip-icon') || container;
    const rect = triggerIcon.getBoundingClientRect();
    const triggerCenterX = rect.left + rect.width / 2;

    // Make visible temporarily offscreen to measure real rendered dimensions
    globalTooltipEl.style.left = '-9999px';
    globalTooltipEl.style.top = '-9999px';
    globalTooltipEl.classList.add('visible');

    const tooltipWidth = globalTooltipEl.offsetWidth;
    const tooltipHeight = globalTooltipEl.offsetHeight;

    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    const gap = 8; // Margin between icon and tooltip
    const screenMargin = 12; // Minimum gap from viewport edges

    // 1. VERTICAL POSITIONING (TOP vs BOTTOM)
    // Default to TOP position
    let placement = 'top';
    let top = rect.top - tooltipHeight - gap;

    // Check if placing above would bleed past top edge of screen
    if (top < screenMargin) {
      // Flip to place below icon
      placement = 'bottom';
      top = rect.bottom + gap;

      // If placing below also bleeds past bottom of screen, clamp top
      if (top + tooltipHeight > viewportHeight - screenMargin) {
        top = viewportHeight - tooltipHeight - screenMargin;
      }
    }

    // Double check top clamping if screen height is very small
    if (top < screenMargin) {
      top = screenMargin;
    }

    // 2. HORIZONTAL POSITIONING (CENTERED over icon, clamped inside screen margins)
    let left = triggerCenterX - tooltipWidth / 2;

    if (left < screenMargin) {
      left = screenMargin;
    } else if (left + tooltipWidth > viewportWidth - screenMargin) {
      left = viewportWidth - tooltipWidth - screenMargin;
    }

    // 3. ARROW POSITIONING (Points directly to icon center)
    let arrowX = triggerCenterX - left;
    // Clamp arrow position inside rounded box bounds (14px from left/right edges)
    arrowX = Math.max(14, Math.min(arrowX, tooltipWidth - 14));

    // Apply computed fixed positions
    globalTooltipEl.style.left = `${Math.round(left)}px`;
    globalTooltipEl.style.top = `${Math.round(top)}px`;

    globalTooltipEl.classList.remove('placement-top', 'placement-bottom');
    globalTooltipEl.classList.add(`placement-${placement}`);

    arrowEl.style.left = `${Math.round(arrowX - 6)}px`;
  }

  function hideFloatingTooltip() {
    if (!globalTooltipEl) return;
    globalTooltipEl.classList.remove('visible');
    activeTooltipContainer = null;
  }

  // Delegated Event Listeners for Tooltips
  document.addEventListener('mouseover', (e) => {
    const container = e.target.closest('.info-tooltip-container');
    if (container) {
      activeTooltipContainer = container;
      positionFloatingTooltip(container);
    }
  });

  document.addEventListener('mouseout', (e) => {
    const container = e.target.closest('.info-tooltip-container');
    if (container && activeTooltipContainer === container) {
      hideFloatingTooltip();
    }
  });

  document.addEventListener('focusin', (e) => {
    const container = e.target.closest('.info-tooltip-container');
    if (container) {
      activeTooltipContainer = container;
      positionFloatingTooltip(container);
    }
  });

  document.addEventListener('focusout', (e) => {
    const container = e.target.closest('.info-tooltip-container');
    if (container && activeTooltipContainer === container) {
      hideFloatingTooltip();
    }
  });

  window.addEventListener('scroll', () => {
    if (activeTooltipContainer) {
      positionFloatingTooltip(activeTooltipContainer);
    }
  }, { passive: true });

  window.addEventListener('resize', () => {
    if (activeTooltipContainer) {
      positionFloatingTooltip(activeTooltipContainer);
    }
  }, { passive: true });

  // ── Unified GitHub Version Control & Settings Modal Handlers ──
  const openGithubModalBtn = document.getElementById('openGithubModalBtn');
  const githubUnifiedModal = document.getElementById('githubUnifiedModal');
  const githubUnifiedCloseBtn = document.getElementById('githubUnifiedCloseBtn');
  const githubUnifiedFooterCloseBtn = document.getElementById('githubUnifiedFooterCloseBtn');

  // Status & chips
  const ghStatusRepoText = document.getElementById('ghStatusRepoText');
  const ghStatusBranchText = document.getElementById('ghStatusBranchText');
  const ghStatusChangesText = document.getElementById('ghStatusChangesText');
  const ghRefreshStatusBtn = document.getElementById('ghRefreshStatusBtn');

  // Update banner & badge
  const ghHeaderUpdateBadge = document.getElementById('ghHeaderUpdateBadge');
  const ghUpdateAlertBanner = document.getElementById('ghUpdateAlertBanner');
  const ghUpdateAlertText = document.getElementById('ghUpdateAlertText');
  const ghQuickPullBtn = document.getElementById('ghQuickPullBtn');

  // Tabs
  const ghTabButtons = document.querySelectorAll('.gh-tab-btn');
  const ghTabPanels = {
    push: document.getElementById('ghPanelPush'),
    pull: document.getElementById('ghPanelPull'),
    settings: document.getElementById('ghPanelSettings'),
    history: document.getElementById('ghPanelHistory')
  };

  // Push Tab
  const commitMessageInput = document.getElementById('commitMessageInput');
  const githubPushSubmitBtn = document.getElementById('githubPushSubmitBtn');
  const githubPushStatus = document.getElementById('githubPushStatus');
  const ghModifiedFilesContainer = document.getElementById('ghModifiedFilesContainer');
  const ghModifiedFilesList = document.getElementById('ghModifiedFilesList');

  // Pull Tab
  const githubVersionSelect = document.getElementById('githubVersionSelect');
  const githubRefreshVersionsBtn = document.getElementById('githubRefreshVersionsBtn');
  const githubPullSubmitBtn = document.getElementById('githubPullSubmitBtn');
  const githubPullStatus = document.getElementById('githubPullStatus');

  // Settings Tab
  const ghRepoUrlInput = document.getElementById('ghRepoUrlInput');
  const ghBranchInput = document.getElementById('ghBranchInput');
  const ghTokenInput = document.getElementById('ghTokenInput');
  const ghTokenToggleBtn = document.getElementById('ghTokenToggleBtn');
  const ghAuthorNameInput = document.getElementById('ghAuthorNameInput');
  const ghAuthorEmailInput = document.getElementById('ghAuthorEmailInput');
  const githubSettingsSaveBtn = document.getElementById('githubSettingsSaveBtn');
  const githubSettingsStatus = document.getElementById('githubSettingsStatus');

  // History Tab
  const ghCommitHistoryList = document.getElementById('ghCommitHistoryList');

  function setGhFeedback(element, text, type = 'info') {
    if (!element) return;
    if (!text) {
      element.className = 'gh-feedback-msg';
      element.textContent = '';
      element.style.display = 'none';
      return;
    }
    element.className = `gh-feedback-msg show ${type}`;
    element.style.display = 'flex';
    let iconClass = 'fa-info-circle';
    if (type === 'success') iconClass = 'fa-check-circle';
    if (type === 'error') iconClass = 'fa-exclamation-triangle';
    element.innerHTML = `<i class="fas ${iconClass}"></i> <span>${escapeHtml(text)}</span>`;
  }

  function switchGhTab(targetTab) {
    ghTabButtons.forEach(btn => {
      if (btn.getAttribute('data-tab') === targetTab) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });

    Object.keys(ghTabPanels).forEach(key => {
      const panel = ghTabPanels[key];
      if (panel) {
        panel.style.display = (key === targetTab) ? 'block' : 'none';
      }
    });

    if (targetTab === 'pull' && githubVersionSelect && githubVersionSelect.options.length <= 1) {
      fetchRemoteVersions();
    } else if (targetTab === 'settings') {
      loadGithubConfig();
    } else if (targetTab === 'history') {
      loadGithubStatus();
    }
  }

  ghTabButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-tab');
      if (tab) switchGhTab(tab);
    });
  });

  // Quick commit message template buttons
  document.querySelectorAll('.gh-template-btn').forEach(tplBtn => {
    tplBtn.addEventListener('click', () => {
      const tpl = tplBtn.getAttribute('data-template');
      if (tpl && commitMessageInput) {
        commitMessageInput.value = tpl;
        commitMessageInput.focus();
      }
    });
  });

  // Token visibility toggle
  if (ghTokenToggleBtn && ghTokenInput) {
    ghTokenToggleBtn.addEventListener('click', () => {
      const isPassword = ghTokenInput.type === 'password';
      ghTokenInput.type = isPassword ? 'text' : 'password';
      ghTokenToggleBtn.innerHTML = isPassword ? '<i class="fas fa-eye-slash"></i>' : '<i class="fas fa-eye"></i>';
    });
  }

  // Permission & Branching
  const ghPermissionChip = document.getElementById('ghPermissionChip');
  const ghPermissionUserHint = document.getElementById('ghPermissionUserHint');
  const ghRequestAccessBtn = document.getElementById('ghRequestAccessBtn');
  const ghRefreshPermissionBtn = document.getElementById('ghRefreshPermissionBtn');
  const ghPermissionRequestHint = document.getElementById('ghPermissionRequestHint');
  const ghPushBranchInput = document.getElementById('ghPushBranchInput');
  const ghBranchWarning = document.getElementById('ghBranchWarning');
  const githubRollbackBtn = document.getElementById('githubRollbackBtn');

  let currentCanPush = false;
  let currentUsername = 'user';
  let currentOwner = '';
  let currentRepo = '';

  async function checkGithubPermission(forceRefresh = false) {
    if (!ghPermissionChip) return;
    try {
      ghPermissionChip.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Checking permission...';
      ghPermissionChip.style.background = '#f1f5f9';
      ghPermissionChip.style.color = '#475569';

      const url = forceRefresh ? '/api/github/permission?refresh=true' : '/api/github/permission';
      const res = await fetch(url);
      const data = await res.json().catch(() => ({}));

      if (data.ok) {
        currentCanPush = Boolean(data.canPush);
        currentUsername = data.username || 'user';
        currentOwner = data.owner || '';
        currentRepo = data.repo || '';

        if (data.canPush) {
          ghPermissionChip.innerHTML = `<i class="fas fa-check-circle" style="color: #16a34a;"></i> Write access: ${escapeHtml(data.level || 'write')}`;
          ghPermissionChip.style.background = '#dcfce7';
          ghPermissionChip.style.color = '#15803d';
          if (ghPermissionUserHint) ghPermissionUserHint.textContent = `(@${currentUsername})`;
          if (ghRequestAccessBtn) ghRequestAccessBtn.classList.add('hidden');
          if (ghPermissionRequestHint) ghPermissionRequestHint.classList.add('hidden');
          if (githubPushSubmitBtn) githubPushSubmitBtn.disabled = false;
        } else {
          ghPermissionChip.innerHTML = `<i class="fas fa-ban" style="color: #dc2626;"></i> Read-only access`;
          ghPermissionChip.style.background = '#fee2e2';
          ghPermissionChip.style.color = '#b91c1c';
          if (ghPermissionUserHint) ghPermissionUserHint.textContent = `(@${currentUsername})`;

          if (ghRequestAccessBtn) {
            if (data.requestUrl && /^https:\/\//i.test(String(data.requestUrl))) {
              ghRequestAccessBtn.href = data.requestUrl;
              ghRequestAccessBtn.classList.remove('hidden');
            } else {
              ghRequestAccessBtn.classList.add('hidden');
            }
          }
          if (ghPermissionRequestHint) ghPermissionRequestHint.classList.remove('hidden');
          if (githubPushSubmitBtn) githubPushSubmitBtn.disabled = true;
        }

        if (ghPushBranchInput && (!ghPushBranchInput.dataset.manual || ghPushBranchInput.value === 'dev-user')) {
          ghPushBranchInput.value = `dev-${currentUsername}`;
        }
        validateBranchInput();
      } else {
        currentCanPush = false;
        if (data.error === 'invalid_token') {
          ghPermissionChip.innerHTML = `<i class="fas fa-key text-danger"></i> Invalid / expired token`;
          ghPermissionChip.style.background = '#fee2e2';
          ghPermissionChip.style.color = '#b91c1c';
        } else if (data.error === 'not_configured') {
          ghPermissionChip.innerHTML = `<i class="fas fa-circle-info"></i> Repository not configured`;
          ghPermissionChip.style.background = '#f1f5f9';
          ghPermissionChip.style.color = '#64748b';
        } else {
          ghPermissionChip.innerHTML = `<i class="fas fa-triangle-exclamation"></i> Permission check unavailable`;
        }
        validateBranchInput();
      }
    } catch (err) {
      currentCanPush = false;
      validateBranchInput();
      console.warn('Failed to check permission:', err);
    }
  }

  function validateBranchInput() {
    if (!ghPushBranchInput) return;
    const b = ghPushBranchInput.value.trim().toLowerCase();
    if ((b === 'main' || b === 'master') && !currentCanPush) {
      if (ghBranchWarning) ghBranchWarning.classList.remove('hidden');
      if (githubPushSubmitBtn) githubPushSubmitBtn.disabled = true;
    } else {
      if (ghBranchWarning) ghBranchWarning.classList.add('hidden');
      if (githubPushSubmitBtn) githubPushSubmitBtn.disabled = !currentCanPush;
    }
  }

  if (ghPushBranchInput) {
    ghPushBranchInput.addEventListener('input', () => {
      ghPushBranchInput.dataset.manual = 'true';
      validateBranchInput();
    });
  }

  if (ghRefreshPermissionBtn) {
    ghRefreshPermissionBtn.addEventListener('click', () => {
      checkGithubPermission(true);
      showToast('Refreshing GitHub permissions...', 'info');
    });
  }

  async function loadGithubStatus() {
    try {
      if (ghStatusRepoText) ghStatusRepoText.textContent = 'Loading repository status...';
      const res = await fetch('/api/github/status');
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        return;
      }
      const data = await res.json();

      if (ghStatusRepoText) {
        if (data.configured && data.repoUrl) {
          ghStatusRepoText.textContent = data.repoUrl;
          ghStatusRepoText.title = data.repoUrl;
        } else {
          ghStatusRepoText.textContent = 'Repository URL not configured (see Settings tab)';
          ghStatusRepoText.title = 'Configure repository in Settings tab';
        }
      }

      if (ghStatusBranchText) {
        ghStatusBranchText.textContent = data.currentBranch || 'main';
      }

      if (ghStatusChangesText) {
        const count = data.modifiedCount || 0;
        if (count > 0) {
          ghStatusChangesText.innerHTML = `<strong>${count}</strong> modified file${count > 1 ? 's' : ''}`;
        } else {
          ghStatusChangesText.textContent = 'Clean working directory';
        }
      }

      // Modified files preview
      if (ghModifiedFilesContainer && ghModifiedFilesList) {
        if (Array.isArray(data.modifiedFiles) && data.modifiedFiles.length > 0) {
          ghModifiedFilesContainer.style.display = 'block';
          ghModifiedFilesList.innerHTML = data.modifiedFiles.map(f => {
            const trimmed = f.trim();
            const statusChar = trimmed.substring(0, 2).trim();
            const filename = trimmed.substring(2).trim();
            return `<div class="gh-file-item"><span class="gh-file-status">[${escapeHtml(statusChar || 'M')}]</span> <span>${escapeHtml(filename || trimmed)}</span></div>`;
          }).join('');
        } else {
          ghModifiedFilesContainer.style.display = 'none';
          ghModifiedFilesList.innerHTML = '';
        }
      }

      // Commit history log with diff viewer & GitHub links
      if (ghCommitHistoryList) {
        if (Array.isArray(data.commitLog) && data.commitLog.length > 0) {
          const rawCleanUrl = (data.repoUrl || '').replace(/\.git$/i, '');
          const repoCleanUrl = /^https?:\/\//i.test(rawCleanUrl) ? rawCleanUrl : '';
          ghCommitHistoryList.innerHTML = data.commitLog.map(c => {
            const safeHash = escapeHtml(c.hash || '');
            return `
            <div class="gh-commit-entry" id="commit-entry-${safeHash}">
              <div class="gh-commit-top">
                <span class="gh-commit-hash">${safeHash}</span>
                <span class="gh-commit-time"><i class="far fa-clock"></i> ${escapeHtml(c.time || '')}</span>
              </div>
              <div class="gh-commit-msg">${escapeHtml(c.message || 'No commit message')}</div>
              <div class="gh-commit-author" style="display: flex; align-items: center; justify-content: space-between; margin-top: 6px; flex-wrap: wrap; gap: 6px;">
                <span><i class="fas fa-user-circle"></i> ${escapeHtml(c.author || 'User')}</span>
                <div style="display: flex; gap: 6px;">
                  <button type="button" class="btn btn-secondary btn-sm gh-view-diff-btn" data-sha="${safeHash}" style="font-size: 11px; padding: 2px 7px;">
                    <i class="fas fa-code-compare"></i> View diff
                  </button>
                  ${repoCleanUrl ? `<a href="${safeExternalHref(`${repoCleanUrl}/commit/${encodeURIComponent(c.hash || '')}`)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm" style="font-size: 11px; padding: 2px 7px; text-decoration: none;"><i class="fas fa-external-link-alt"></i> Open on GitHub</a>` : ''}
                </div>
              </div>
              <div class="gh-diff-container hidden" id="diff-box-${safeHash}" style="margin-top: 8px;"></div>
            </div>
          `;
          }).join('');

          // Attach diff viewers
          document.querySelectorAll('.gh-view-diff-btn').forEach(btn => {
            btn.addEventListener('click', async () => {
              const sha = btn.getAttribute('data-sha');
              const diffBox = document.getElementById(`diff-box-${sha}`);
              if (!diffBox) return;

              if (!diffBox.classList.contains('hidden')) {
                diffBox.classList.add('hidden');
                btn.innerHTML = '<i class="fas fa-code-compare"></i> View diff';
                return;
              }

              diffBox.classList.remove('hidden');
              diffBox.innerHTML = '<div style="padding: 8px; color: #94a3b8;"><i class="fas fa-spinner fa-spin"></i> Loading commit diff...</div>';
              btn.innerHTML = '<i class="fas fa-chevron-up"></i> Hide diff';

              try {
                const res = await fetch(`/api/github/commit/${encodeURIComponent(sha || '')}`);
                const diffData = await res.json();
                if (res.ok && diffData.ok && Array.isArray(diffData.files)) {
                  if (diffData.files.length === 0) {
                    diffBox.innerHTML = '<div style="padding: 8px; color: #94a3b8;">No file changes found in this commit.</div>';
                  } else {
                    diffBox.innerHTML = diffData.files.map(file => {
                      const patchLines = (file.patch || '').split('\n').map(line => {
                        const escaped = escapeHtml(line);
                        if (line.startsWith('+') && !line.startsWith('+++')) {
                          return `<span class="diff-add">${escaped}</span>`;
                        } else if (line.startsWith('-') && !line.startsWith('---')) {
                          return `<span class="diff-del">${escaped}</span>`;
                        } else {
                          return `<span class="diff-ctx">${escaped}</span>`;
                        }
                      }).join('');

                      return `
                        <div style="margin-bottom: 8px;">
                          <div class="gh-diff-file-header">
                            <span>📄 ${escapeHtml(file.filename)}</span>
                            <span><strong style="color: #4ade80;">+${file.additions}</strong> <strong style="color: #f87171;">-${file.deletions}</strong></span>
                          </div>
                          ${patchLines ? `<pre class="gh-diff-patch">${patchLines}</pre>` : '<div style="font-size: 10.5px; color: #64748b; font-style: italic;">Binary or empty diff</div>'}
                        </div>
                      `;
                    }).join('');
                  }
                } else {
                  diffBox.innerHTML = `<div style="padding: 8px; color: #f87171;">Failed to load diff: ${escapeHtml(diffData.error || 'Unknown error')}</div>`;
                }
              } catch (e) {
                diffBox.innerHTML = `<div style="padding: 8px; color: #f87171;">Diff fetch error: ${escapeHtml(e.message)}</div>`;
              }
            });
          });
        } else {
          ghCommitHistoryList.innerHTML = '<div style="padding: 24px; text-align: center; color: var(--text-muted); font-size: 13px;">No recent commit records found.</div>';
        }
      }
      // Check for remote update availability
      if (data.updateInfo && data.updateInfo.hasUpdate) {
        if (ghHeaderUpdateBadge) ghHeaderUpdateBadge.classList.remove('hidden');
        if (ghUpdateAlertBanner) ghUpdateAlertBanner.classList.remove('hidden');
        if (ghUpdateAlertText) {
          const rc = data.updateInfo.remoteCommit;
          ghUpdateAlertText.textContent = `New commit on '${data.updateInfo.branch}': "${rc.message}" by ${rc.author || 'Contributor'} (${rc.sha}).`;
        }
      } else {
        if (ghHeaderUpdateBadge) ghHeaderUpdateBadge.classList.add('hidden');
        if (ghUpdateAlertBanner) ghUpdateAlertBanner.classList.add('hidden');
      }
    } catch (err) {
      if (ghStatusRepoText) ghStatusRepoText.textContent = 'Error checking repository status';
      if (ghHeaderUpdateBadge) ghHeaderUpdateBadge.classList.add('hidden');
      if (ghUpdateAlertBanner) ghUpdateAlertBanner.classList.add('hidden');
      console.error('[GitHub] loadStatus error:', err);
    }
  }

  if (ghQuickPullBtn) {
    ghQuickPullBtn.addEventListener('click', () => {
      switchGhTab('pull');
      if (githubPullSubmitBtn) {
        setTimeout(() => {
          githubPullSubmitBtn.scrollIntoView({ behavior: 'smooth' });
        }, 150);
      }
    });
  }

  async function loadGithubConfig() {
    try {
      const res = await fetch('/api/github/config');
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        return;
      }
      const data = await res.json();
      if (data.success && data.config) {
        if (ghRepoUrlInput) ghRepoUrlInput.value = data.config.repoUrl || '';
        if (ghBranchInput) ghBranchInput.value = data.config.branch || 'main';
        if (ghTokenInput) ghTokenInput.value = data.config.token || '';
        if (ghAuthorNameInput) ghAuthorNameInput.value = data.config.authorName || '';
        if (ghAuthorEmailInput) ghAuthorEmailInput.value = data.config.authorEmail || 'dm443790@gmail.com';
      }
    } catch (err) {
      console.error('[GitHub] loadConfig error:', err);
    }
  }

  async function fetchRemoteVersions() {
    if (!githubVersionSelect) return;
    githubVersionSelect.innerHTML = '<option value="">-- Fetching branches and tags... --</option>';
    setGhFeedback(githubPullStatus, 'Fetching remote branches and tags from GitHub...', 'info');

    try {
      const res = await fetch('/api/github/versions');
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        return;
      }
      const data = await res.json();
      if (data.ok && Array.isArray(data.versions)) {
        if (data.versions.length === 0) {
          githubVersionSelect.innerHTML = '<option value="">No remote versions found</option>';
          setGhFeedback(githubPullStatus, 'No branches or tags found. Verify repository URL and access token in Settings.', 'error');
        } else {
          const branches = data.versions.filter(v => v.type === 'branch');
          const tags = data.versions.filter(v => v.type === 'tag');

          let html = '<option value="">-- Choose Branch or Tag --</option>';
          if (branches.length > 0) {
            html += `<optgroup label="Branches">` +
              branches.map(b => `<option value="${escapeHtml(b.name)}" data-type="branch">🌿 Branch: ${escapeHtml(b.name)}</option>`).join('') +
              `</optgroup>`;
          }
          if (tags.length > 0) {
            html += `<optgroup label="Tags (stable builds)">` +
              tags.map(t => `<option value="${escapeHtml(t.name)}" data-type="tag">🏷️ Tag: ${escapeHtml(t.name)}</option>`).join('') +
              `</optgroup>`;
          }
          githubVersionSelect.innerHTML = html;
          setGhFeedback(githubPullStatus, `Found ${branches.length} branch(es) and ${tags.length} tag(s).`, 'success');
        }
      } else {
        throw new Error(data.error || 'Failed to fetch versions');
      }
    } catch (err) {
      githubVersionSelect.innerHTML = '<option value="">Error fetching versions</option>';
      setGhFeedback(githubPullStatus, err.message + ' (Configure Repository URL & Token in Settings tab).', 'error');
    }
  }

  if (githubVersionSelect) {
    githubVersionSelect.addEventListener('change', () => {
      const opt = githubVersionSelect.selectedOptions[0];
      const isTag = opt && opt.getAttribute('data-type') === 'tag';
      if (githubRollbackBtn) {
        if (isTag) {
          githubRollbackBtn.classList.remove('hidden');
          githubRollbackBtn.innerHTML = `<i class="fas fa-history"></i> Rollback to ${escapeHtml(opt.value)}`;
        } else {
          githubRollbackBtn.classList.add('hidden');
        }
      }
    });
  }

  if (githubRollbackBtn) {
    githubRollbackBtn.addEventListener('click', async () => {
      const selectedTag = githubVersionSelect ? githubVersionSelect.value : '';
      if (!selectedTag) return;

      const confirmed = await showConfirmModal({
        title: 'Rollback Working Tree',
        message: `Switch working tree to ${selectedTag}? Your local data/, reports/, and screenshots/ will be preserved. You will be in detached HEAD state.`,
        confirmText: 'Rollback',
        danger: true,
      });
      if (!confirmed) return;

      setGhFeedback(githubPullStatus, `Rolling back repository working tree to tag '${selectedTag}'...`, 'info');
      githubRollbackBtn.disabled = true;

      try {
        const res = await fetch('/api/github/rollback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tag: selectedTag })
        });
        const data = await res.json();
        if (data.ok) {
          const msg = data.message || `Working tree is now at ${selectedTag}. To resume development, run: git checkout -b recover-${selectedTag}`;
          setGhFeedback(githubPullStatus, msg, 'success');
          showToast(`Rolled back to ${selectedTag}!`, 'success');
          loadGithubStatus();
        } else {
          throw new Error(data.error || 'Rollback failed');
        }
      } catch (err) {
        setGhFeedback(githubPullStatus, 'Rollback error: ' + err.message, 'error');
        showToast('Rollback failed: ' + err.message, 'error');
      } finally {
        githubRollbackBtn.disabled = false;
      }
    });
  }

  if (ghRefreshStatusBtn) {
    ghRefreshStatusBtn.addEventListener('click', () => {
      loadGithubStatus();
      checkGithubPermission(true);
      showToast('GitHub status refreshed', 'info');
    });
  }

  if (githubRefreshVersionsBtn) {
    githubRefreshVersionsBtn.addEventListener('click', fetchRemoteVersions);
  }

  // Open / Close modal
  function openGithubUnifiedModal() {
    if (githubUnifiedModal) {
      githubUnifiedModal.classList.remove('hidden');
      if (commitMessageInput && !commitMessageInput.value) {
        commitMessageInput.value = 'Update test automation framework & test suites';
      }
      setGhFeedback(githubPushStatus, '');
      setGhFeedback(githubPullStatus, '');
      setGhFeedback(githubSettingsStatus, '');
      loadGithubStatus();
      loadGithubConfig();
      checkGithubPermission();
    }
  }

  function closeGithubUnifiedModal() {
    if (githubUnifiedModal) {
      githubUnifiedModal.classList.add('hidden');
    }
  }

  if (openGithubModalBtn) {
    openGithubModalBtn.addEventListener('click', openGithubUnifiedModal);
  }

  if (githubUnifiedCloseBtn) {
    githubUnifiedCloseBtn.addEventListener('click', closeGithubUnifiedModal);
  }

  if (githubUnifiedFooterCloseBtn) {
    githubUnifiedFooterCloseBtn.addEventListener('click', closeGithubUnifiedModal);
  }

  if (githubUnifiedModal) {
    githubUnifiedModal.addEventListener('click', (e) => {
      if (e.target === githubUnifiedModal) {
        closeGithubUnifiedModal();
      }
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && githubUnifiedModal && !githubUnifiedModal.classList.contains('hidden')) {
      closeGithubUnifiedModal();
    }
  });

  // Commit & Push action
  if (githubPushSubmitBtn) {
    githubPushSubmitBtn.addEventListener('click', async () => {
      const msg = commitMessageInput ? commitMessageInput.value.trim() : '';
      const targetBranch = ghPushBranchInput ? ghPushBranchInput.value.trim() : '';
      if (!msg) {
        setGhFeedback(githubPushStatus, 'Please enter a commit message before pushing.', 'error');
        showToast('Please enter a commit message.', 'warning');
        return;
      }

      setGhFeedback(githubPushStatus, `Staging changes, committing, and pushing to branch '${targetBranch || 'main'}'...`, 'info');
      githubPushSubmitBtn.disabled = true;

      try {
        const res = await fetch('/api/github/push', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ commitMessage: msg, targetBranch })
        });
        const data = await res.json();
        if (res.status === 403 || data.error === 'no_write_permission') {
          let errorMsg = escapeHtml(data.message || 'You do not have write permission to push to this branch.');
          if (data.requestUrl && /^https:\/\//i.test(String(data.requestUrl))) {
            errorMsg += ` <a href="${safeExternalHref(data.requestUrl)}" target="_blank" rel="noopener noreferrer" style="color: #2563eb; text-decoration: underline; font-weight: 600;">Request Access on GitHub</a>`;
          }
          if (githubPushStatus) {
            githubPushStatus.innerHTML = errorMsg;
            githubPushStatus.className = 'gh-feedback-msg error show';
          }
          showToast('Push forbidden: No write access.', 'error');
          checkGithubPermission(true);
          return;
        }

        if (data.ok || data.success) {
          setGhFeedback(githubPushStatus, data.message || 'Successfully committed and pushed to GitHub!', 'success');
          showToast(data.message || 'Successfully pushed to GitHub!', 'success');
          loadGithubStatus();
          checkGithubPermission();
        } else {
          throw new Error(data.error || 'Failed to push changes to GitHub');
        }
      } catch (err) {
        setGhFeedback(githubPushStatus, 'Push failed: ' + err.message, 'error');
        showToast('Push failed: ' + err.message, 'error');
      } finally {
        validateBranchInput();
      }
    });
  }

  // Pull & Update Framework action
  if (githubPullSubmitBtn) {
    githubPullSubmitBtn.addEventListener('click', async () => {
      const selectedVersion = githubVersionSelect ? githubVersionSelect.value : '';
      if (!selectedVersion) {
        setGhFeedback(githubPullStatus, 'Please select a branch or release tag version to pull.', 'error');
        showToast('Please select a version to pull.', 'warning');
        return;
      }

      const pullConfirmed = await showConfirmModal({
        title: 'Pull & Update Framework',
        message: `Are you sure you want to pull '${selectedVersion}'? This will update framework code while preserving your reports and run sessions.`,
        confirmText: 'Pull Update',
      });
      if (!pullConfirmed) {
        return;
      }

      setGhFeedback(githubPullStatus, `Pulling '${selectedVersion}' and updating framework...`, 'info');
      githubPullSubmitBtn.disabled = true;

      try {
        const res = await fetch('/api/github/pull', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ versionName: selectedVersion })
        });
        const data = await res.json();
        if (data.success) {
          setGhFeedback(githubPullStatus, data.message || `Successfully updated framework to version '${selectedVersion}'! Reloading...`, 'success');
          showToast(data.message || 'Successfully updated framework!', 'success');
          setTimeout(() => window.location.reload(), 1800);
        } else {
          throw new Error(data.error || 'Failed to pull version');
        }
      } catch (err) {
        setGhFeedback(githubPullStatus, 'Pull failed: ' + err.message, 'error');
        showToast('Pull failed: ' + err.message, 'error');
      } finally {
        githubPullSubmitBtn.disabled = false;
      }
    });
  }

  // Save Settings action
  if (githubSettingsSaveBtn) {
    githubSettingsSaveBtn.addEventListener('click', async () => {
      const payload = {
        repoUrl: ghRepoUrlInput ? ghRepoUrlInput.value.trim() : '',
        branch: ghBranchInput ? ghBranchInput.value.trim() : 'main',
        token: ghTokenInput ? ghTokenInput.value.trim() : '',
        authorName: ghAuthorNameInput ? ghAuthorNameInput.value.trim() : '',
        authorEmail: ghAuthorEmailInput ? ghAuthorEmailInput.value.trim() : 'dm443790@gmail.com'
      };

      if (!payload.repoUrl) {
        setGhFeedback(githubSettingsStatus, 'Please provide a valid GitHub repository URL.', 'error');
        showToast('Repository URL is required.', 'warning');
        return;
      }

      setGhFeedback(githubSettingsStatus, 'Saving repository credentials...', 'info');
      githubSettingsSaveBtn.disabled = true;

      try {
        const res = await fetch('/api/github/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (data.success) {
          setGhFeedback(githubSettingsStatus, 'GitHub settings saved successfully!', 'success');
          showToast('GitHub repository settings saved successfully!', 'success');
          loadGithubStatus();
        } else {
          throw new Error(data.error || 'Failed to save settings');
        }
      } catch (err) {
        setGhFeedback(githubSettingsStatus, 'Save failed: ' + err.message, 'error');
        showToast('Save failed: ' + err.message, 'error');
      } finally {
        githubSettingsSaveBtn.disabled = false;
      }
    });
  }

  // ═══════════════════════════════════════════════════════════
  // AI Auto Script Generator & Self-Healing Agent Handlers
  // ═══════════════════════════════════════════════════════════
  const openScriptGeneratorBtn = document.getElementById('openScriptGeneratorBtn');
  const scriptGeneratorModal = document.getElementById('scriptGeneratorModal');
  const closeGeneratorModalBtn = document.getElementById('closeGeneratorModalBtn');
  const generatorFooterCloseBtn = document.getElementById('generatorFooterCloseBtn');
  const headerGeneratorRunningDot = document.getElementById('headerGeneratorRunningDot');

  const genStatusBadge = document.getElementById('genStatusBadge');
  const genStatusBadgeText = document.getElementById('genStatusBadgeText');

  // Generator tabs
  const genTabButtons = document.querySelectorAll('.gen-tab-btn');
  const genTabPanels = {
    builder: document.getElementById('genPanelBuilder'),
    ai: document.getElementById('genPanelAi'),
    guide: document.getElementById('genPanelGuide')
  };

  // Form controls
  const genModeRadios = document.querySelectorAll('input[name="genMode"]');
  const genNewScriptContainer = document.getElementById('genNewScriptContainer');
  const genUpdateScriptContainer = document.getElementById('genUpdateScriptContainer');
  const genScriptNameInput = document.getElementById('genScriptNameInput');
  const genTargetUrlInput = document.getElementById('genTargetUrlInput');
  const genExistingScriptSelect = document.getElementById('genExistingScriptSelect');
  const genRefreshSpecsBtn = document.getElementById('genRefreshSpecsBtn');
  const genScenarioPrompt = document.getElementById('genScenarioPrompt');
  const genVerifyPlaywrightCheck = document.getElementById('genVerifyPlaywrightCheck');

  const startGeneratorBtn = document.getElementById('startGeneratorBtn');
  const stopGeneratorBtn = document.getElementById('stopGeneratorBtn');

  // Console
  const genConsoleLogsContainer = document.getElementById('genConsoleLogsContainer');
  const genClearLogsBtn = document.getElementById('genClearLogsBtn');
  const genCopyLogsBtn = document.getElementById('genCopyLogsBtn');

  // Preview & Guide
  const genSpecCodeViewer = document.getElementById('genSpecCodeViewer');
  const genCopySpecBtn = document.getElementById('genCopySpecBtn');
  const genSaveSpecBtn = document.getElementById('genSaveSpecBtn');
  const headerViewGuideBtn = document.getElementById('headerViewGuideBtn');
  const genGuideContentTextarea = document.getElementById('genGuideContentTextarea');
  const genSaveGuideBtn = document.getElementById('genSaveGuideBtn');
  const genGuideFileSelect = document.getElementById('genGuideFileSelect');
  const btnGuideViewFormatted = document.getElementById('btnGuideViewFormatted');
  const btnGuideViewRaw = document.getElementById('btnGuideViewRaw');
  const btnCopyGuideText = document.getElementById('btnCopyGuideText');
  const btnReloadGuideBtn = document.getElementById('btnReloadGuideBtn');
  const genGuideFormattedContainer = document.getElementById('genGuideFormattedContainer');
  const genGuideRawContainer = document.getElementById('genGuideRawContainer');
  const genGuideActiveFilePathLabel = document.getElementById('genGuideActiveFilePathLabel');

  function switchGenTab(tabKey) {
    genTabButtons.forEach(btn => {
      if (btn.getAttribute('data-tab') === tabKey) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });

    Object.keys(genTabPanels).forEach(k => {
      const panel = genTabPanels[k];
      if (panel) {
        panel.style.display = (k === tabKey) ? 'block' : 'none';
      }
    });

    if (tabKey === 'guide') {
      loadGeneratorGuide();
    } else if (tabKey === 'ai') {
      loadAiProviders();
    }
  }

  genTabButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-tab');
      if (tab) switchGenTab(tab);
    });
  });

  // Switch between "Create New Script" and "Fix / Heal Existing Script"
  genModeRadios.forEach(radio => {
    radio.addEventListener('change', () => {
      const mode = radio.value;
      if (mode === 'create') {
        if (genNewScriptContainer) genNewScriptContainer.style.display = 'flex';
        if (genUpdateScriptContainer) genUpdateScriptContainer.style.display = 'none';
      } else {
        if (genNewScriptContainer) genNewScriptContainer.style.display = 'none';
        if (genUpdateScriptContainer) genUpdateScriptContainer.style.display = 'block';
        loadExistingSpecs();
      }
    });
  });

  document.querySelectorAll('.gen-tpl-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const tpl = btn.getAttribute('data-template');
      if (tpl && genScenarioPrompt) {
        genScenarioPrompt.value = tpl;
        genScenarioPrompt.focus();
      }
    });
  });

  async function loadExistingSpecs() {
    if (!genExistingScriptSelect) return;
    try {
      genExistingScriptSelect.innerHTML = '<option value="">Loading test specs...</option>';
      const res = await fetch('/api/generator/specs');
      const data = await res.json();
      if (data.success && Array.isArray(data.specs)) {
        genExistingScriptSelect.innerHTML = '<option value="">-- Choose an existing test script --</option>' +
          data.specs.map(s => `<option value="${escapeHtml(s.name)}">${escapeHtml(s.name)}</option>`).join('');
      } else {
        genExistingScriptSelect.innerHTML = '<option value="">No existing specs found</option>';
      }
    } catch (err) {
      genExistingScriptSelect.innerHTML = '<option value="">Error loading specs</option>';
    }
  }

  if (genRefreshSpecsBtn) {
    genRefreshSpecsBtn.addEventListener('click', loadExistingSpecs);
  }

  if (genExistingScriptSelect) {
    genExistingScriptSelect.addEventListener('change', async () => {
      const selected = genExistingScriptSelect.value;
      if (selected) {
        if (genScriptNameInput) genScriptNameInput.value = selected;
        const nameLabel = document.getElementById('genCurrentSpecNameLabel');
        if (nameLabel) nameLabel.textContent = `(${selected})`;

        // Load spec content immediately into code viewer
        try {
          const res = await fetch(`/api/generator/spec-content?scriptName=${encodeURIComponent(selected)}`);
          const data = await res.json();
          if (data.success && data.content) {
            if (genSpecCodeViewer) genSpecCodeViewer.value = data.content;
            // Auto extract target start URL
            const urlMatch = data.content.match(/page\.goto\(['"]([^'"]+)['"]\)/);
            if (urlMatch && genTargetUrlInput) {
              genTargetUrlInput.value = urlMatch[1];
            }
            appendGeneratorLog(`Loaded spec "${selected}" into editor.`, 'info');
          }
        } catch (e) {
          console.error('[Generator] Error loading spec content:', e);
        }
      }
    });
  }


  function appendGeneratorLog(message, level = 'info') {
    if (!genConsoleLogsContainer) return;
    const entry = document.createElement('div');
    entry.className = `gen-log-entry ${level}`;
    const timeStr = new Date().toLocaleTimeString();
    entry.innerHTML = `<span class="log-time">[${timeStr}]</span> <span>${escapeHtml(message)}</span>`;
    genConsoleLogsContainer.appendChild(entry);
    genConsoleLogsContainer.scrollTop = genConsoleLogsContainer.scrollHeight;
  }

  function updateGenStatus(status, errorText = '') {
    if (!genStatusBadge || !genStatusBadgeText) return;
    genStatusBadge.className = `gen-status-badge ${status}`;
    if (status === 'running') {
      genStatusBadgeText.textContent = 'Generating...';
      if (startGeneratorBtn) startGeneratorBtn.disabled = true;
      if (stopGeneratorBtn) stopGeneratorBtn.disabled = false;
      if (headerGeneratorRunningDot) headerGeneratorRunningDot.classList.remove('hidden');
    } else if (status === 'completed') {
      genStatusBadgeText.textContent = 'Ready & Saved';
      if (startGeneratorBtn) startGeneratorBtn.disabled = false;
      if (stopGeneratorBtn) stopGeneratorBtn.disabled = true;
      if (headerGeneratorRunningDot) headerGeneratorRunningDot.classList.add('hidden');
    } else if (status === 'failed') {
      genStatusBadgeText.textContent = 'Notice';
      if (startGeneratorBtn) startGeneratorBtn.disabled = false;
      if (stopGeneratorBtn) stopGeneratorBtn.disabled = true;
      if (headerGeneratorRunningDot) headerGeneratorRunningDot.classList.add('hidden');
    } else {
      genStatusBadgeText.textContent = 'Ready';
      if (startGeneratorBtn) startGeneratorBtn.disabled = false;
      if (stopGeneratorBtn) stopGeneratorBtn.disabled = true;
      if (headerGeneratorRunningDot) headerGeneratorRunningDot.classList.add('hidden');
    }
  }

  // ── AI Models & Multi-Endpoint Manager State & Handlers ──
  const btnTestAllAiConnections = document.getElementById('btnTestAllAiConnections');
  const btnToggleImportJson = document.getElementById('btnToggleImportJson');
  const btnCloseImportJsonBtn = document.getElementById('btnCloseImportJsonBtn');
  const aiImportJsonContainer = document.getElementById('aiImportJsonContainer');
  const aiImportJsonTextarea = document.getElementById('aiImportJsonTextarea');
  const btnApplyImportJson = document.getElementById('btnApplyImportJson');

  const btnAddNewAiEndpoint = document.getElementById('btnAddNewAiEndpoint');
  const btnCloseEndpointFormBtn = document.getElementById('btnCloseEndpointFormBtn');
  const btnCancelEndpointForm = document.getElementById('btnCancelEndpointForm');
  const aiAddEndpointContainer = document.getElementById('aiAddEndpointContainer');
  const aiEndpointFormTitle = document.getElementById('aiEndpointFormTitle');
  const editEndpointId = document.getElementById('editEndpointId');
  const endpointNameInput = document.getElementById('endpointNameInput');
  const endpointVendorSelect = document.getElementById('endpointVendorSelect');
  const endpointUrlInput = document.getElementById('endpointUrlInput');
  const endpointModelInput = document.getElementById('endpointModelInput');
  const btnSaveEndpointForm = document.getElementById('btnSaveEndpointForm');

  const aiProvidersListContainer = document.getElementById('aiProvidersListContainer');

  let cachedAiProviders = [];
  let currentActiveAiId = 'google-gemini';

  function updateStatusBadgeElement(elBadge, elText, statusObj) {
    if (!elBadge || !elText) return;
    const state = statusObj?.state || 'untested';
    elBadge.className = `ai-status-badge ${state}`;
    if (state === 'connected') {
      const lat = statusObj?.latencyMs ? ` (${statusObj.latencyMs}ms)` : '';
      elText.textContent = `Connected${lat}`;
      elBadge.title = statusObj?.message || 'Connected successfully';
    } else if (state === 'offline') {
      elText.textContent = 'Offline';
      elBadge.title = statusObj?.message || 'Server unreachable';
    } else if (state === 'checking') {
      elText.textContent = 'Testing...';
      elBadge.title = 'Pinging server...';
    } else {
      elText.textContent = 'Untested';
      elBadge.title = 'Click to test connectivity';
    }
  }

  async function loadAiProviders() {
    try {
      const res = await fetch('/api/generator/ai-providers');
      const data = await res.json();
      if (data.success && Array.isArray(data.providers)) {
        cachedAiProviders = data.providers;
        currentActiveAiId = data.activeProviderId || (data.providers[0] ? data.providers[0].id : 'google-gemini');
        renderAiProviderCards(data.providers, currentActiveAiId);
      }
    } catch (err) {
      console.error('[AI Provider] load error:', err);
    }
  }

  function renderAiProviderCards(providers, activeId) {
    if (!aiProvidersListContainer) return;
    if (!providers || providers.length === 0) {
      aiProvidersListContainer.innerHTML = '<div style="padding: 16px; text-align: center; color: var(--text-muted);">No AI models configured.</div>';
      return;
    }

    aiProvidersListContainer.innerHTML = providers.map(p => {
      const isActive = p.id === activeId;
      const state = p.status?.state || 'untested';
      const statusLabel = state === 'connected' ? `Connected (${p.status.latencyMs || 0}ms)` : (state === 'offline' ? 'Offline' : (state === 'checking' ? 'Testing...' : 'Untested'));
      const statusTitle = p.status?.message || '';

      const keyStatus = p.vendor === 'gemini' ? (p.hasApiKey ? 'GEMINI_API_KEY Set' : 'GEMINI_API_KEY Missing') : 'Not Required';
      const urlDisplay = p.url ? escapeHtml(p.url) : (p.vendor === 'gemini' ? 'api.google.com/genai' : 'Default');
      const modelDisplay = p.model ? escapeHtml(p.model) : 'N/A';

      const safeId = escapeHtml(p.id);
      const safeVendor = escapeHtml(p.vendor);
      return `
        <div class="ai-card ${isActive ? 'active-card' : ''}" data-id="${safeId}">
          <div class="ai-card-info">
            <div class="ai-card-title-row">
              <span class="ai-card-title">${escapeHtml(p.name)}</span>
              <span class="ai-vendor-pill ${safeVendor}">${safeVendor}</span>
              ${isActive ? '<span style="font-size: 11px; font-weight: 700; color: #4f46e5; background: #e0e7ff; padding: 1px 6px; border-radius: 4px;"><i class="fas fa-check-circle"></i> ACTIVE</span>' : ''}
            </div>
            <div class="ai-card-meta">
              <span>Endpoint: <code>${urlDisplay}</code></span>
              <span>Model: <code>${modelDisplay}</code></span>
              <span>API Key: <strong>${keyStatus}</strong></span>
            </div>
            ${p.description ? `<div style="font-size: 11px; color: #64748b; margin-top: 2px;">${escapeHtml(p.description)}</div>` : ''}
            ${p.status?.message ? `<div style="font-size: 11px; color: ${state === 'connected' ? '#16a34a' : (state === 'offline' ? '#dc2626' : '#64748b')}; margin-top: 2px;">${escapeHtml(p.status.message)}</div>` : ''}
          </div>
          <div class="ai-card-actions">
            <span class="ai-status-badge ${escapeHtml(state)}" title="${escapeHtml(statusTitle)}">
              <span class="status-dot"></span> <span>${escapeHtml(statusLabel)}</span>
            </span>
            <button type="button" class="btn btn-secondary btn-sm btn-test-connection" data-id="${safeId}" title="Test Connection">
              <i class="fas fa-bolt"></i> Ping
            </button>
            ${!isActive ? `
              <button type="button" class="btn btn-primary btn-sm btn-set-active" data-id="${safeId}" title="Set as Active Engine">
                Set Active
              </button>
            ` : ''}
            ${p.vendor !== 'builtin' ? `
              <button type="button" class="btn btn-secondary btn-sm btn-edit-endpoint" data-id="${safeId}" title="Edit Endpoint">
                <i class="fas fa-edit"></i>
              </button>
              <button type="button" class="btn btn-danger btn-sm btn-delete-endpoint" data-id="${safeId}" title="Delete Endpoint">
                <i class="fas fa-trash"></i>
              </button>
            ` : ''}
          </div>
        </div>
      `;
    }).join('');

    // Attach card event listeners
    aiProvidersListContainer.querySelectorAll('.btn-test-connection').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-id');
        if (id) testSingleAiConnection(id);
      });
    });

    aiProvidersListContainer.querySelectorAll('.btn-set-active').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        if (id) {
          await setActiveAiProvider(id);
        }
      });
    });

    aiProvidersListContainer.querySelectorAll('.btn-edit-endpoint').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-id');
        const prov = cachedAiProviders.find(p => p.id === id);
        if (prov) openEditEndpointForm(prov);
      });
    });

    aiProvidersListContainer.querySelectorAll('.btn-delete-endpoint').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        const deleteConfirmed = await showConfirmModal({
          title: 'Remove AI Endpoint',
          message: 'Are you sure you want to remove this AI Endpoint?',
          confirmText: 'Remove',
          danger: true,
        });
        if (!deleteConfirmed) return;
        const filtered = cachedAiProviders.filter(p => p.id !== id);
        const newActive = currentActiveAiId === id ? (filtered[0]?.id || 'google-gemini') : currentActiveAiId;
        await saveAiProvidersToServer(filtered, newActive);
      });
    });
  }

  async function setActiveAiProvider(id) {
    try {
      const res = await fetch('/api/generator/ai-providers/active', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerId: id })
      });
      const data = await res.json();
      if (data.success) {
        currentActiveAiId = id;
        showToast('Active AI Model updated!', 'success');
        await loadAiProviders();
        // Ping immediately to show connectivity
        testSingleAiConnection(id, true);
      }
    } catch (err) {
      showToast('Error setting active provider: ' + err.message, 'error');
    }
  }

  async function testSingleAiConnection(providerId, silent = false) {
    const prov = cachedAiProviders.find(p => p.id === providerId);
    if (!prov) return;

    // Show checking state
    prov.status = { state: 'checking', message: 'Testing...', latencyMs: 0 };
    renderAiProviderCards(cachedAiProviders, currentActiveAiId);

    try {
      const res = await fetch('/api/generator/ai-providers/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerId })
      });
      const data = await res.json();
      prov.status = {
        state: data.state || (data.ok ? 'connected' : 'offline'),
        message: data.message || (data.ok ? 'Connected' : 'Offline'),
        latencyMs: data.latencyMs || 0
      };

      if (!silent) {
        if (data.ok) {
          showToast(`🟢 ${prov.name}: ${prov.status.message}`, 'success');
        } else {
          showToast(`🔴 ${prov.name}: ${prov.status.message}`, 'warning');
        }
      }
    } catch (err) {
      prov.status = { state: 'offline', message: err.message, latencyMs: 0 };
      if (!silent) showToast(`🔴 ${prov.name} connection error: ${err.message}`, 'error');
    }

    renderAiProviderCards(cachedAiProviders, currentActiveAiId);
  }

  async function testAllAiConnections() {
    if (btnTestAllAiConnections) {
      btnTestAllAiConnections.disabled = true;
      btnTestAllAiConnections.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Testing All...';
    }

    try {
      const res = await fetch('/api/generator/ai-providers/test-all', { method: 'POST' });
      const data = await res.json();
      if (data.success && data.results) {
        Object.keys(data.results).forEach(pid => {
          const r = data.results[pid];
          const prov = cachedAiProviders.find(p => p.id === pid);
          if (prov) {
            prov.status = {
              state: r.state || (r.ok ? 'connected' : 'offline'),
              message: r.message,
              latencyMs: r.latencyMs || 0
            };
          }
        });
        renderAiProviderCards(cachedAiProviders, currentActiveAiId);
        showToast('Tested all AI connections!', 'info');
      }
    } catch (err) {
      showToast('Failed to test AI connections: ' + err.message, 'error');
    } finally {
      if (btnTestAllAiConnections) {
        btnTestAllAiConnections.disabled = false;
        btnTestAllAiConnections.innerHTML = '<i class="fas fa-satellite-dish"></i> Test All Connections';
      }
    }
  }

  function openEditEndpointForm(prov = null) {
    if (!aiAddEndpointContainer) return;
    aiAddEndpointContainer.style.display = 'block';
    if (prov) {
      if (aiEndpointFormTitle) aiEndpointFormTitle.innerHTML = '<i class="fas fa-edit"></i> Edit AI Endpoint';
      if (editEndpointId) editEndpointId.value = prov.id;
      if (endpointNameInput) endpointNameInput.value = prov.name || '';
      if (endpointVendorSelect) endpointVendorSelect.value = prov.vendor || 'customendpoint';
      if (endpointUrlInput) endpointUrlInput.value = prov.url || '';
      if (endpointModelInput) endpointModelInput.value = prov.model || '';
    } else {
      if (aiEndpointFormTitle) aiEndpointFormTitle.innerHTML = '<i class="fas fa-plus-circle"></i> Add New AI Endpoint';
      if (editEndpointId) editEndpointId.value = '';
      if (endpointNameInput) endpointNameInput.value = '';
      if (endpointVendorSelect) endpointVendorSelect.value = 'customendpoint';
      if (endpointUrlInput) endpointUrlInput.value = 'http://localhost:11434/v1';
      if (endpointModelInput) endpointModelInput.value = 'qwen2.5-coder:14b';
    }
  }

  function closeEndpointForm() {
    if (aiAddEndpointContainer) aiAddEndpointContainer.style.display = 'none';
  }

  async function saveEndpointForm() {
    const id = editEndpointId ? editEndpointId.value.trim() : '';
    const name = endpointNameInput ? endpointNameInput.value.trim() : '';
    const vendor = endpointVendorSelect ? endpointVendorSelect.value : 'customendpoint';
    const url = endpointUrlInput ? endpointUrlInput.value.trim() : '';
    const model = endpointModelInput ? endpointModelInput.value.trim() : '';

    if (!name || !model) {
      showToast('Name and Model Name are required.', 'warning');
      return;
    }

    const updated = [...cachedAiProviders];
    let targetId = id;
    if (id) {
      const idx = updated.findIndex(p => p.id === id);
      if (idx !== -1) {
        updated[idx] = {
          ...updated[idx],
          name,
          vendor,
          url,
          model
        };
      }
    } else {
      targetId = 'custom-' + Date.now();
      updated.push({
        id: targetId,
        name,
        vendor,
        url,
        model,
        enabled: true
      });
    }

    await saveAiProvidersToServer(updated);
    closeEndpointForm();
    testSingleAiConnection(targetId);
  }

  async function saveAiProvidersToServer(providers, activeId = null) {
    try {
      const res = await fetch('/api/generator/ai-providers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providers,
          activeProviderId: activeId || currentActiveAiId
        })
      });
      const data = await res.json();
      if (data.success) {
        showToast('AI Endpoints updated successfully!', 'success');
        await loadAiProviders();
      }
    } catch (err) {
      showToast('Error saving AI endpoints: ' + err.message, 'error');
    }
  }

  function parseAndImportJson() {
    if (!aiImportJsonTextarea) return;
    const raw = aiImportJsonTextarea.value.trim();
    if (!raw) {
      showToast('Please paste a JSON array first.', 'warning');
      return;
    }

    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        throw new Error('Root JSON must be an array of endpoint objects: [ { ... } ]');
      }

      const importedList = [];
      parsed.forEach((item, idx) => {
        const vendor = item.vendor || 'customendpoint';
        if (vendor === 'builtin') return;
        const name = item.name || `Endpoint ${idx + 1}`;

        if (Array.isArray(item.models) && item.models.length > 0) {
          item.models.forEach(m => {
            importedList.push({
              id: `imported-${m.id || idx}-${Math.floor(Math.random() * 1000)}`.replace(/[^a-zA-Z0-9_-]/g, '-'),
              name: `${name} - ${m.name || m.id}`,
              vendor,
              url: m.url || item.url || '',
              model: m.id || m.name,
              maxInputTokens: m.maxInputTokens || 128000,
              maxOutputTokens: m.maxOutputTokens || 16000,
              enabled: true
            });
          });
        } else {
          let modelName = item.model || '';
          if (!modelName && item.settings) {
            const firstSettingKey = Object.keys(item.settings)[0];
            if (firstSettingKey) modelName = firstSettingKey;
          }
          importedList.push({
            id: `imported-${vendor}-${idx}-${Math.floor(Math.random() * 1000)}`,
            name,
            vendor,
            url: item.url || '',
            model: modelName || (vendor === 'gemini' ? 'gemini-3.8-flash' : 'default'),
            settings: item.settings || {},
            enabled: true
          });
        }
      });

      saveAiProvidersToServer(importedList);
      if (aiImportJsonContainer) aiImportJsonContainer.style.display = 'none';
      showToast(`Successfully imported ${importedList.length} AI configurations!`, 'success');
      testAllAiConnections();

    } catch (err) {
      showToast('Invalid JSON syntax: ' + err.message, 'error');
    }
  }

  if (btnTestAllAiConnections) {
    btnTestAllAiConnections.addEventListener('click', testAllAiConnections);
  }

  if (btnToggleImportJson && aiImportJsonContainer) {
    btnToggleImportJson.addEventListener('click', () => {
      const isVisible = aiImportJsonContainer.style.display === 'block';
      aiImportJsonContainer.style.display = isVisible ? 'none' : 'block';
    });
  }

  if (btnCloseImportJsonBtn && aiImportJsonContainer) {
    btnCloseImportJsonBtn.addEventListener('click', () => {
      aiImportJsonContainer.style.display = 'none';
    });
  }

  if (btnApplyImportJson) {
    btnApplyImportJson.addEventListener('click', parseAndImportJson);
  }

  if (btnAddNewAiEndpoint) {
    btnAddNewAiEndpoint.addEventListener('click', () => openEditEndpointForm(null));
  }

  if (btnCloseEndpointFormBtn) {
    btnCloseEndpointFormBtn.addEventListener('click', closeEndpointForm);
  }

  if (btnCancelEndpointForm) {
    btnCancelEndpointForm.addEventListener('click', closeEndpointForm);
  }

  if (btnSaveEndpointForm) {
    btnSaveEndpointForm.addEventListener('click', saveEndpointForm);
  }

  // Load generator status & sync UI
  async function syncGeneratorStatus() {
    try {
      const res = await fetch('/api/generator/status');
      const data = await res.json();
      if (data.success) {
        updateGenStatus(data.status);
        if (data.scriptName && genScriptNameInput && !genScriptNameInput.value) {
          genScriptNameInput.value = data.scriptName;
        }
        if (data.targetUrl && genTargetUrlInput && !genTargetUrlInput.value) {
          genTargetUrlInput.value = data.targetUrl;
        }
        if (data.generatedCode && genSpecCodeViewer) {
          genSpecCodeViewer.value = data.generatedCode;
        }
        if (Array.isArray(data.logs) && genConsoleLogsContainer) {
          genConsoleLogsContainer.innerHTML = '';
          data.logs.forEach(l => appendGeneratorLog(l.message, l.level));
        }
      }
    } catch (err) {
      console.error('[Generator] sync status error:', err);
    }
  }

  // Connect to SSE for real-time background progress
  function initGeneratorEventStream() {
    try {
      const eventSource = new EventSource('/api/generator/events');

      eventSource.addEventListener('log', (e) => {
        try {
          const l = JSON.parse(e.data);
          appendGeneratorLog(l.message, l.level);
        } catch {}
      });

      eventSource.addEventListener('started', (e) => {
        updateGenStatus('running');
      });

      eventSource.addEventListener('completed', (e) => {
        try {
          const res = JSON.parse(e.data);
          updateGenStatus('completed');
          if (res.code && genSpecCodeViewer) {
            genSpecCodeViewer.value = res.code;
          }
          const nameLabel = document.getElementById('genCurrentSpecNameLabel');
          if (nameLabel && res.fileName) nameLabel.textContent = `(${res.fileName})`;
          showToast(`Script successfully generated & saved to tests/spec/${res.fileName}!`, 'success');
        } catch {}
      });

      eventSource.addEventListener('failed', (e) => {
        updateGenStatus('failed');
        try {
          const res = JSON.parse(e.data);
          showToast(res.error || 'AI generation failed.', 'error');
        } catch {
          showToast('AI generation failed.', 'error');
        }
      });

      eventSource.addEventListener('stopped', () => {
        updateGenStatus('idle');
      });

    } catch (err) {
      console.error('[Generator] EventSource error:', err);
    }
  }

  async function pollGeneratorJobUntilSettled(jobId) {
    for (let i = 0; i < 180; i++) {
      await new Promise(r => setTimeout(r, 1500));
      try {
        const res = await fetch('/api/generator/status');
        const data = await res.json();
        if (!data.success || (jobId && data.id !== jobId)) continue;
        if (data.status === 'completed') {
          updateGenStatus('completed');
          if (data.generatedCode && genSpecCodeViewer) {
            genSpecCodeViewer.value = data.generatedCode;
          }
          if (typeof loadTests === 'function') loadTests();
          return;
        }
        if (data.status === 'failed' || data.status === 'stopped') {
          updateGenStatus(data.status === 'failed' ? 'failed' : 'idle');
          return;
        }
      } catch {}
    }
  }

  // Start Generation
  if (startGeneratorBtn) {
    startGeneratorBtn.addEventListener('click', async () => {
      const selectedMode = document.querySelector('input[name="genMode"]:checked')?.value || 'update';
      const scriptName = genScriptNameInput ? genScriptNameInput.value.trim() : '';
      let targetUrl = genTargetUrlInput ? genTargetUrlInput.value.trim() : '';
      const scenario = genScenarioPrompt ? genScenarioPrompt.value.trim() : '';

      if (selectedMode === 'create' && !targetUrl) {
        showToast('Please enter the Target Start URL to generate a script.', 'warning');
        if (genTargetUrlInput) genTargetUrlInput.focus();
        return;
      }

      if (selectedMode === 'update') {
        const chosenSpec = genExistingScriptSelect ? genExistingScriptSelect.value : '';
        if (!chosenSpec) {
          showToast('Please select an existing test script from tests/spec/.', 'warning');
          return;
        }
      }

      const options = {
        archetype: 'auto',
        liveSafetyMode: true,
        verifyWithPlaywright: Boolean(genVerifyPlaywrightCheck && genVerifyPlaywrightCheck.checked)
      };

      if (genConsoleLogsContainer) genConsoleLogsContainer.innerHTML = '';
      updateGenStatus('running');
      appendGeneratorLog('Starting AI generation pipeline...', 'info');

      try {
        const res = await fetch('/api/generator/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: selectedMode,
            providerId: currentActiveAiId || 'google-gemini',
            scriptName: selectedMode === 'update' ? genExistingScriptSelect.value : scriptName,
            targetUrl,
            scenario,
            options
          })
        });
        const data = await res.json();
        if (!data.success) {
          throw new Error(data.error || 'Failed to start AI generation');
        }
        pollGeneratorJobUntilSettled(data.jobId);
      } catch (err) {
        updateGenStatus('failed');
        showToast('Generation error: ' + err.message, 'error');
        appendGeneratorLog('Generation error: ' + err.message, 'error');
      }
    });
  }

  if (stopGeneratorBtn) {
    stopGeneratorBtn.addEventListener('click', async () => {
      try {
        const res = await fetch('/api/generator/stop', { method: 'POST' });
        const data = await res.json();
        if (data.success) {
          updateGenStatus('idle');
          showToast('Generator job stopped.', 'warning');
        }
      } catch (err) {
        showToast('Failed to stop generator: ' + err.message, 'error');
      }
    });
  }

  // Clear & Copy Logs
  if (genClearLogsBtn) {
    genClearLogsBtn.addEventListener('click', () => {
      if (genConsoleLogsContainer) genConsoleLogsContainer.innerHTML = '';
    });
  }

  if (genCopyLogsBtn) {
    genCopyLogsBtn.addEventListener('click', () => {
      if (genConsoleLogsContainer) {
        navigator.clipboard.writeText(genConsoleLogsContainer.innerText)
          .then(() => showToast('Logs copied to clipboard', 'info'))
          .catch(() => showToast('Failed to copy logs', 'warning'));
      }
    });
  }

  function sanitizeRenderedHtml(rawHtml) {
    if (typeof document === 'undefined' || !rawHtml) return '';
    const tpl = document.createElement('template');
    tpl.innerHTML = String(rawHtml);
    const blockedTags = new Set(['script', 'iframe', 'object', 'embed', 'style', 'link', 'meta', 'base', 'form', 'svg']);
    const walk = (root) => {
      const children = Array.from(root.children || []);
      for (const el of children) {
        const tag = (el.tagName || '').toLowerCase();
        if (blockedTags.has(tag)) {
          el.remove();
          continue;
        }
        for (const attr of Array.from(el.attributes || [])) {
          const name = attr.name.toLowerCase();
          const val = String(attr.value || '').trim();
          if (name.startsWith('on') || name === 'srcdoc') {
            el.removeAttribute(attr.name);
            continue;
          }
          if ((name === 'href' || name === 'src' || name === 'action' || name === 'formaction') &&
              /^(javascript|vbscript|data):/i.test(val.replace(/[\u0000-\u0020]+/g, ''))) {
            el.removeAttribute(attr.name);
          }
        }
        walk(el);
      }
    };
    walk(tpl.content);
    return tpl.innerHTML;
  }

  // Markdown renderer with marked.js support + robust offline fallback
  function renderMarkdownSafely(text) {
    if (!text) return '<p style="color: #94a3b8; font-style: italic;">(Empty markdown document)</p>';
    if (typeof window !== 'undefined' && window.marked && typeof window.marked.parse === 'function') {
      try {
        return sanitizeRenderedHtml(window.marked.parse(text));
      } catch (e) {
        console.warn('marked.parse error, using fallback:', e);
      }
    }
    // Offline / fallback regex parser
    let html = text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    // Fenced code blocks ```lang ... ```
    html = html.replace(/```([a-z0-9_-]*)\n([\s\S]*?)```/gm, (match, lang, code) => {
      return `<pre><code class="language-${escapeHtml(lang)}">${code}</code></pre>`;
    });

    // Inline code `...`
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');

    // Headers
    html = html.replace(/^### (.*$)/gim, '<h3>$1</h3>');
    html = html.replace(/^## (.*$)/gim, '<h2>$1</h2>');
    html = html.replace(/^# (.*$)/gim, '<h1>$1</h1>');

    // Bold & italic
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');

    // Blockquotes
    html = html.replace(/^\> (.*$)/gim, '<blockquote>$1</blockquote>');

    // Unordered lists
    html = html.replace(/^\s*[-*]\s+(.*$)/gim, '<li>$1</li>');

    // Paragraphs for remaining text
    html = html.split('\n\n').map(p => {
      if (p.startsWith('<h') || p.startsWith('<pre') || p.startsWith('<block') || p.startsWith('<li>')) return p;
      return `<p>${p.replace(/\n/g, '<br>')}</p>`;
    }).join('\n');

    return sanitizeRenderedHtml(html);
  }

  // Guide loading & saving
  async function loadGeneratorGuide(fileName) {
    const targetFile = fileName || (genGuideFileSelect ? genGuideFileSelect.value : 'SCRIPT_GENERATOR_GUIDE.md');
    try {
      if (genGuideFormattedContainer) {
        genGuideFormattedContainer.innerHTML = `<div style="display: flex; justify-content: center; align-items: center; height: 100%; color: var(--text-muted);"><i class="fas fa-spinner fa-spin"></i> &nbsp; Loading ${escapeHtml(targetFile)}...</div>`;
      }
      const res = await fetch(`/api/generator/guide?file=${encodeURIComponent(targetFile)}`);
      const data = await res.json();
      if (data.success && typeof data.content === 'string') {
        if (genGuideContentTextarea) genGuideContentTextarea.value = data.content;
        if (genGuideFormattedContainer) genGuideFormattedContainer.innerHTML = renderMarkdownSafely(data.content);
        if (genGuideActiveFilePathLabel) genGuideActiveFilePathLabel.textContent = `/${data.file || targetFile}`;
      }
    } catch (err) {
      console.error('[Generator] load guide error:', err);
      if (genGuideFormattedContainer) {
        genGuideFormattedContainer.innerHTML = `<p style="color: #ef4444;"><i class="fas fa-triangle-exclamation"></i> Error loading guide: ${escapeHtml(err.message)}</p>`;
      }
    }
  }

  // Switch between Formatted Reader and Raw Markdown
  if (btnGuideViewFormatted && btnGuideViewRaw) {
    btnGuideViewFormatted.addEventListener('click', () => {
      if (genGuideFormattedContainer) genGuideFormattedContainer.style.display = 'block';
      if (genGuideRawContainer) genGuideRawContainer.style.display = 'none';
      btnGuideViewFormatted.classList.add('active');
      btnGuideViewFormatted.style.background = 'white';
      btnGuideViewFormatted.style.color = '#0f172a';
      btnGuideViewRaw.classList.remove('active');
      btnGuideViewRaw.style.background = 'transparent';
      btnGuideViewRaw.style.color = '#64748b';
    });

    btnGuideViewRaw.addEventListener('click', () => {
      if (genGuideFormattedContainer) genGuideFormattedContainer.style.display = 'none';
      if (genGuideRawContainer) genGuideRawContainer.style.display = 'block';
      btnGuideViewRaw.classList.add('active');
      btnGuideViewRaw.style.background = 'white';
      btnGuideViewRaw.style.color = '#0f172a';
      btnGuideViewFormatted.classList.remove('active');
      btnGuideViewFormatted.style.background = 'transparent';
      btnGuideViewFormatted.style.color = '#64748b';
    });
  }

  // Copy Markdown button
  if (btnCopyGuideText) {
    btnCopyGuideText.addEventListener('click', () => {
      const text = genGuideContentTextarea ? genGuideContentTextarea.value : '';
      if (!text) {
        showToast('No markdown content to copy.', 'warning');
        return;
      }
      navigator.clipboard.writeText(text)
        .then(() => showToast('Markdown copied to clipboard!', 'info'))
        .catch(() => showToast('Failed to copy markdown', 'warning'));
    });
  }

  // Reload button
  if (btnReloadGuideBtn) {
    btnReloadGuideBtn.addEventListener('click', () => {
      const targetFile = genGuideFileSelect ? genGuideFileSelect.value : 'SCRIPT_GENERATOR_GUIDE.md';
      loadGeneratorGuide(targetFile);
      showToast(`Reloaded ${targetFile} from disk`, 'info');
    });
  }

  // File selector dropdown change
  if (genGuideFileSelect) {
    genGuideFileSelect.addEventListener('change', () => {
      loadGeneratorGuide(genGuideFileSelect.value);
    });
  }

  // Save Guide button
  if (genSaveGuideBtn) {
    genSaveGuideBtn.addEventListener('click', async () => {
      const content = genGuideContentTextarea ? genGuideContentTextarea.value : '';
      const file = genGuideFileSelect ? genGuideFileSelect.value : 'SCRIPT_GENERATOR_GUIDE.md';
      try {
        const res = await fetch('/api/generator/guide', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content, file })
        });
        const data = await res.json();
        if (data.success) {
          showToast(`${file} saved successfully!`, 'success');
          // Re-render formatted view
          if (genGuideFormattedContainer) genGuideFormattedContainer.innerHTML = renderMarkdownSafely(content);
        } else {
          throw new Error(data.error || 'Failed to save');
        }
      } catch (err) {
        showToast('Failed to save: ' + err.message, 'error');
      }
    });
  }

  // Spec Preview Copy & Save
  if (genCopySpecBtn) {
    genCopySpecBtn.addEventListener('click', () => {
      if (genSpecCodeViewer && genSpecCodeViewer.value) {
        navigator.clipboard.writeText(genSpecCodeViewer.value)
          .then(() => showToast('Playwright spec code copied to clipboard!', 'info'))
          .catch(() => showToast('Failed to copy code', 'warning'));
      }
    });
  }

  if (genSaveSpecBtn) {
    genSaveSpecBtn.addEventListener('click', async () => {
      const code = genSpecCodeViewer ? genSpecCodeViewer.value : '';
      const selectedMode = document.querySelector('input[name="genMode"]:checked')?.value || 'update';
      const chosenExisting = genExistingScriptSelect ? genExistingScriptSelect.value.trim() : '';
      const typedName = genScriptNameInput ? genScriptNameInput.value.trim() : '';
      const scriptName = selectedMode === 'update'
        ? (chosenExisting || typedName)
        : (typedName || 'custom-visa.spec.ts');
      if (!scriptName) {
        showToast('Please select or enter a spec filename before saving.', 'warning');
        return;
      }
      if (!code) {
        showToast('No generated code to save.', 'warning');
        return;
      }
      try {
        const res = await fetch('/api/generator/save-script', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ scriptName, code })
        });
        const data = await res.json();
        if (data.success) {
          showToast(`Successfully saved to tests/spec/${data.fileName}!`, 'success');
          // Refresh dashboard test suites list
          if (typeof loadTests === 'function') loadTests();
        } else {
          throw new Error(data.error || 'Failed to save script');
        }
      } catch (err) {
        showToast('Save error: ' + err.message, 'error');
      }
    });
  }

  // Modal Open & Close Handlers (Closing does NOT stop background job!)
  function openGeneratorModal() {
    if (scriptGeneratorModal) {
      scriptGeneratorModal.classList.remove('hidden');
      document.body.style.overflow = 'hidden';
      syncGeneratorStatus();
      loadExistingSpecs();
      loadAiProviders();
    }
  }

  function closeGeneratorModal() {
    if (scriptGeneratorModal) {
      scriptGeneratorModal.classList.add('hidden');
      document.body.style.overflow = '';
    }
  }

  if (openScriptGeneratorBtn) {
    openScriptGeneratorBtn.addEventListener('click', openGeneratorModal);
  }

  if (headerViewGuideBtn) {
    headerViewGuideBtn.addEventListener('click', () => {
      openGeneratorModal();
      switchGenTab('guide');
    });
  }

  if (closeGeneratorModalBtn) {
    closeGeneratorModalBtn.addEventListener('click', closeGeneratorModal);
  }

  if (generatorFooterCloseBtn) {
    generatorFooterCloseBtn.addEventListener('click', closeGeneratorModal);
  }

  if (scriptGeneratorModal) {
    scriptGeneratorModal.addEventListener('click', (e) => {
      if (e.target === scriptGeneratorModal) {
        closeGeneratorModal();
      }
    });
  }

  // ── Login Settings ("Test on Login") Modal & State Management ──
  function formatAuthModeLabel(mode) {
    if (mode === 'storageState') return 'Saved Session';
    if (mode === 'cookies') return 'Cookies';
    return 'Email & Pass';
  }

  function getLoginReadyEntries() {
    const files = Object.keys(specLoginSupportedMap || {}).filter((f) => specLoginSupportedMap[f]);
    return files.map((file) => {
      const specKey = file.replace(/\.(spec|test)\.(ts|js)$/i, '');
      const tests = (specSectionsMap && specSectionsMap[file]) || [];
      const firstTitle = tests.length && tests[0] && tests[0].title ? String(tests[0].title) : '';
      let label = specKey.split(/[-_]/).filter(Boolean).map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(' ');
      if (firstTitle) {
        const parts = firstTitle.split(/\s[—–-]\s/);
        if (parts.length > 1 && parts[parts.length - 1].trim()) label = parts[parts.length - 1].trim();
      }
      return { file, specKey, label };
    });
  }

  function getPortalDisplayName(specKey) {
    const entry = getLoginReadyEntries().find((e) => e.specKey === specKey);
    if (entry) return entry.label;
    return String(specKey || '').split(/[-_]/).filter(Boolean).map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(' ');
  }

  function formatSessionAge(iso) {
    if (!iso) return '';
    const t = new Date(iso).getTime();
    if (!Number.isFinite(t)) return '';
    const mins = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins} min ago`;
    const hrs = Math.round(mins / 60);
    if (hrs < 48) return `${hrs} hr ago`;
    return `${Math.round(hrs / 24)} day(s) ago`;
  }

  function renderPortalLoginReadiness(cfg, mode) {
    if (!loginPortalReadiness) return;
    const entries = getLoginReadyEntries();
    if (entries.length === 0) {
      loginPortalReadiness.innerHTML = '<span class="login-portal-empty">No login-ready websites found.</span>';
      return;
    }
    const selectedMode = mode || activeLoginModalMode;
    const summary = (cfg && cfg.storageStateSummary) || {};
    const savedDetails = Array.isArray(summary.savedPortalStateDetails) ? summary.savedPortalStateDetails : [];
    const savedList = Array.isArray(summary.savedPortalStates) ? summary.savedPortalStates : [];
    const previewEmail = loginSharedEmail ? loginSharedEmail.value.trim() : ((cfg && cfg.sharedEmail) || '');
    const previewHasPwd = Boolean(
      (loginSharedPassword && loginSharedPassword.value) ||
      (cfg && (cfg.hasPassword || cfg.passwordFromEnv))
    );
    const rows = entries.map((entry) => {
      let ready = false;
      let reason = '';
      let meta = '';
      if (selectedMode === 'credentials') {
        ready = Boolean(previewEmail && previewHasPwd);
        if (!previewEmail) reason = 'Email missing';
        else if (!previewHasPwd) reason = 'Password missing';
        else reason = 'Shared account';
      } else if (selectedMode === 'storageState') {
        const detail = savedDetails.find((d) => d.key === entry.specKey);
        const hasFile = savedList.includes(entry.specKey);
        ready = Boolean((cfg && cfg.hasStorageState) || hasFile);
        if (ready) reason = hasFile ? 'Session file saved' : 'Shared session';
        else reason = 'No session file';
        if (hasFile && detail && detail.updatedAt) meta = ` · updated ${formatSessionAge(detail.updatedAt)}`;
      } else {
        ready = Boolean(cfg && Number(cfg.cookieCount || 0) > 0);
        reason = ready ? 'Cookies ready' : 'No cookies';
      }
      return `<div class="login-portal-row">
        <span class="login-portal-name"><i class="fas fa-globe"></i> ${escapeHtml(entry.label)}</span>
        <span class="login-portal-status ${ready ? 'ready' : 'missing'}">${ready ? 'Ready' : reason}${escapeHtml(meta)}</span>
      </div>`;
    }).join('');
    loginPortalReadiness.innerHTML = `<div class="login-portal-title">Website readiness for ${escapeHtml(formatAuthModeLabel(selectedMode))}</div>${rows}`;
  }

  function updateLoginStatusBadge() {
    if (!loginConfigStatusBadge) return;
    const cfg = currentLoginConfig;
    if (!cfg || !cfg.configured) {
      loginConfigStatusBadge.textContent = 'Not configured';
      loginConfigStatusBadge.title = 'Not configured';
      loginConfigStatusBadge.className = 'login-status-pill not-configured';
      return;
    }
    loginConfigStatusBadge.textContent = `Ready · ${formatAuthModeLabel(cfg.authMode)}`;
    loginConfigStatusBadge.title = `Ready · ${formatAuthModeLabel(cfg.authMode)}`;
    loginConfigStatusBadge.className = 'login-status-pill configured';
  }

  function setLoginModalMode(mode) {
    activeLoginModalMode = ['credentials', 'storageState'].includes(mode) ? mode : 'credentials';
    loginModeTabs.forEach((btn) => {
      const isActive = btn.getAttribute('data-auth-mode') === activeLoginModalMode;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
    Object.keys(loginModePanels).forEach((key) => {
      const panel = loginModePanels[key];
      if (panel) panel.classList.toggle('hidden', key !== activeLoginModalMode);
    });
    renderPortalLoginReadiness(currentLoginConfig, activeLoginModalMode);
  }

  function renderLoginConfigToModal(cfg) {
    if (!cfg) return;
    const selectedMode = cfg.authMode === 'cookies' ? 'credentials' : (cfg.authMode || 'credentials');
    setLoginModalMode(selectedMode);
    if (cfg.authMode === 'cookies') {
      setLoginFeedback('Cookies mode is no longer selectable. Choose Email & Password or Saved Session.', true);
    }

    if (loginSharedEmail) {
      loginSharedEmail.value = cfg.sharedEmail || '';
    }
    if (loginSharedPassword) {
      loginSharedPassword.value = '';
    }
    if (loginPasswordHint) {
      if (cfg.passwordFromEnv) {
        loginPasswordHint.textContent = 'Using server environment password';
        loginPasswordHint.className = 'login-secret-hint saved';
      } else if (cfg.hasPassword) {
        loginPasswordHint.textContent = 'Password saved (hidden)';
        loginPasswordHint.className = 'login-secret-hint saved';
      } else {
        loginPasswordHint.textContent = 'No password saved yet';
        loginPasswordHint.className = 'login-secret-hint';
      }
    }
    if (clearLoginPasswordBtn) {
      clearLoginPasswordBtn.classList.toggle('hidden', !cfg.hasPassword || !!cfg.passwordFromEnv);
    }
    if (loginAutoSaveState) {
      loginAutoSaveState.checked = !!cfg.autoSaveStorageState;
    }

    const summary = cfg.storageStateSummary || { cookieCount: 0, originCount: 0, savedPortalStates: [], savedPortalStateDetails: [] };
    if (loginStorageStateFileName) loginStorageStateFileName.textContent = 'Or paste JSON under Advanced.';
    if (loginStorageStateSummary) {
      loginStorageStateSummary.textContent = cfg.hasStorageState
        ? `Saved shared session: ${summary.cookieCount} cookie(s), ${summary.originCount} origin(s).`
        : 'No shared saved session uploaded yet.';
    }
    if (clearStorageStateBtn) {
      clearStorageStateBtn.classList.toggle('hidden', !cfg.hasStorageState);
    }
    if (loginStorageStateInput) {
      loginStorageStateInput.value = '';
    }

    const savedPortals = Array.isArray(summary.savedPortalStates) ? summary.savedPortalStates : [];
    const savedDetails = Array.isArray(summary.savedPortalStateDetails) ? summary.savedPortalStateDetails : [];
    if (loginSavedPortalStatesWrap && loginSavedPortalStatesList) {
      loginSavedPortalStatesWrap.classList.toggle('hidden', savedPortals.length === 0);
      loginSavedPortalStatesList.innerHTML = savedPortals.map((specKey) => {
        const detail = savedDetails.find((d) => d.key === specKey);
        const age = detail && detail.updatedAt ? ` · ${formatSessionAge(detail.updatedAt)}` : '';
        const displayName = getPortalDisplayName(specKey);
        return `
        <span class="login-portal-chip" title="Saved session for ${escapeHtml(displayName)}${escapeHtml(age)}">
          <i class="fas fa-globe"></i> ${escapeHtml(displayName)}${escapeHtml(age)}
          <button type="button" class="delete-portal-state-btn" data-spec-key="${escapeHtml(specKey)}" title="Remove saved session for ${escapeHtml(displayName)}">&times;</button>
        </span>
      `;
      }).join('');
      loginSavedPortalStatesList.querySelectorAll('.delete-portal-state-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const specKey = btn.getAttribute('data-spec-key');
          if (!specKey) return;
          try {
            const res = await fetch(`/api/login-config/storage-state/${encodeURIComponent(specKey)}`, { method: 'DELETE' });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) throw new Error(data.error || `HTTP ${res.status}`);
            currentLoginConfig = data.config;
            updateLoginStatusBadge();
            renderLoginConfigToModal(currentLoginConfig);
            showToast(`Removed saved session for ${getPortalDisplayName(specKey)}`, 'info');
          } catch (err) {
            setLoginFeedback(`Failed to remove saved session: ${err.message}`, true);
          }
        });
      });
    }

    if (loginCookiesSummary) {
      const names = Array.isArray(cfg.cookieSummary) ? cfg.cookieSummary.map((c) => c.name).slice(0, 6) : [];
      loginCookiesSummary.textContent = cfg.cookieCount > 0
        ? `Saved ${cfg.cookieCount} cookie(s): ${names.join(', ')}${cfg.cookieCount > names.length ? '…' : ''} (values hidden)`
        : 'No cookies saved yet.';
    }
    if (clearCookiesBtn) {
      clearCookiesBtn.classList.toggle('hidden', !(cfg.cookieCount > 0));
    }
    if (loginCookiesInput) {
      loginCookiesInput.value = '';
    }

    if (loginReadyCountNote) {
      const readyCount = Object.values(specLoginSupportedMap || {}).filter(Boolean).length;
      loginReadyCountNote.textContent = `${readyCount} of ${allTests.length} websites have a login setup. Only these can be selected with Test on Login.`;
    }
    renderPortalLoginReadiness(cfg, activeLoginModalMode);
  }

  function setLoginFeedback(message, isError = false) {
    if (!loginConfigFeedback) return;
    loginConfigFeedback.textContent = message || '';
    loginConfigFeedback.className = message ? `login-feedback ${isError ? 'err' : 'ok'}` : 'login-feedback';
  }

  async function loadLoginConfig() {
    try {
      const res = await fetch('/api/login-config');
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && data.config) {
        currentLoginConfig = data.config;
        updateLoginStatusBadge();
        return data.config;
      }
    } catch (err) {
      console.warn('Could not load login config:', err);
    }
    return currentLoginConfig;
  }

  async function openLoginConfigModal() {
    if (!loginConfigModal) return;
    setLoginFeedback('');
    const cfg = await loadLoginConfig();
    if (cfg) renderLoginConfigToModal(cfg);
    loginConfigModal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeLoginConfigModal() {
    if (!loginConfigModal) return;
    loginConfigModal.classList.add('hidden');
    document.body.style.overflow = '';
  }

  loginModeTabs.forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-auth-mode');
      if (mode) setLoginModalMode(mode);
      setLoginFeedback('');
    });
  });

  if (testOnLoginMode) {
    testOnLoginMode.addEventListener('change', () => {
      const removed = pruneUnrunnableSelectedTests();
      renderTestGrid();
      updateSummary();
      if (testOnLoginMode.checked && removed > 0) {
        showToast(`${removed} script${removed === 1 ? '' : 's'} without login removed from selection.`, 'info');
      }
      if (testOnLoginMode.checked && currentLoginConfig && !currentLoginConfig.configured) {
        showToast('Configure Login Settings so Test on Login can sign in.', 'info');
      }
    });
  }

  if (openLoginConfigBtn) {
    openLoginConfigBtn.addEventListener('click', openLoginConfigModal);
  }
  if (closeLoginConfigModalBtn) {
    closeLoginConfigModalBtn.addEventListener('click', closeLoginConfigModal);
  }
  if (cancelLoginConfigBtn) {
    cancelLoginConfigBtn.addEventListener('click', closeLoginConfigModal);
  }
  if (loginConfigModal) {
    loginConfigModal.addEventListener('click', (e) => {
      if (e.target === loginConfigModal) closeLoginConfigModal();
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && loginConfigModal && !loginConfigModal.classList.contains('hidden')) {
      closeLoginConfigModal();
    }
  });

  if (clearLoginPasswordBtn) {
    clearLoginPasswordBtn.addEventListener('click', async () => {
      try {
        const res = await fetch('/api/login-config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clearPassword: true }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(data.error || `HTTP ${res.status}`);
        currentLoginConfig = data.config;
        updateLoginStatusBadge();
        renderLoginConfigToModal(currentLoginConfig);
        setLoginFeedback('Saved password removed.');
      } catch (err) {
        setLoginFeedback(err.message, true);
      }
    });
  }

  if (clearStorageStateBtn) {
    clearStorageStateBtn.addEventListener('click', async () => {
      try {
        const res = await fetch('/api/login-config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clearStorageState: true }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(data.error || `HTTP ${res.status}`);
        currentLoginConfig = data.config;
        updateLoginStatusBadge();
        renderLoginConfigToModal(currentLoginConfig);
        setLoginFeedback('Saved session cleared.');
      } catch (err) {
        setLoginFeedback(err.message, true);
      }
    });
  }

  if (clearCookiesBtn) {
    clearCookiesBtn.addEventListener('click', async () => {
      try {
        const res = await fetch('/api/login-config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clearCookies: true }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(data.error || `HTTP ${res.status}`);
        currentLoginConfig = data.config;
        updateLoginStatusBadge();
        renderLoginConfigToModal(currentLoginConfig);
        setLoginFeedback('Saved cookies cleared.');
      } catch (err) {
        setLoginFeedback(err.message, true);
      }
    });
  }

  if (loginSharedEmail) {
    loginSharedEmail.addEventListener('input', () => renderPortalLoginReadiness(currentLoginConfig, activeLoginModalMode));
  }
  if (loginSharedPassword) {
    loginSharedPassword.addEventListener('input', () => renderPortalLoginReadiness(currentLoginConfig, activeLoginModalMode));
  }

  if (loginStorageStateFileBtn && loginStorageStateFile) {
    loginStorageStateFileBtn.addEventListener('click', () => loginStorageStateFile.click());
    loginStorageStateFile.addEventListener('change', () => {
      const file = loginStorageStateFile.files && loginStorageStateFile.files[0];
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) {
        setLoginFeedback('Session file is too large (max 5 MB).', true);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (loginStorageStateInput) loginStorageStateInput.value = String(reader.result || '');
        if (loginStorageStateFileName) loginStorageStateFileName.textContent = `Loaded ${file.name}. Click Save Settings to store it.`;
        const details = loginStorageStateInput ? loginStorageStateInput.closest('details') : null;
        if (details) details.open = true;
        setLoginFeedback('');
      };
      reader.onerror = () => setLoginFeedback('Could not read the selected file.', true);
      reader.readAsText(file);
      loginStorageStateFile.value = '';
    });
  }

  if (saveLoginConfigBtn) {
    saveLoginConfigBtn.addEventListener('click', async () => {
      setLoginFeedback('');
      const emailValue = loginSharedEmail ? loginSharedEmail.value.trim() : '';
      const pwdValue = loginSharedPassword ? loginSharedPassword.value : '';
      const stateText = loginStorageStateInput ? loginStorageStateInput.value.trim() : '';
      const cookiesText = loginCookiesInput ? loginCookiesInput.value.trim() : '';

      if (activeLoginModalMode === 'credentials') {
        if (!emailValue) {
          setLoginFeedback('Enter the shared login email.', true);
          return;
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailValue)) {
          setLoginFeedback('Enter a valid shared login email.', true);
          return;
        }
        const hasSavedPassword = Boolean(currentLoginConfig && (currentLoginConfig.hasPassword || currentLoginConfig.passwordFromEnv));
        if (!pwdValue && !hasSavedPassword) {
          setLoginFeedback('Enter the shared login password.', true);
          return;
        }
      }

      if (activeLoginModalMode === 'storageState') {
        const hasExistingSession = Boolean(currentLoginConfig && (
          currentLoginConfig.hasStorageState ||
          (currentLoginConfig.storageStateSummary && Array.isArray(currentLoginConfig.storageStateSummary.savedPortalStates) && currentLoginConfig.storageStateSummary.savedPortalStates.length > 0)
        ));
        if (!stateText && !hasExistingSession) {
          setLoginFeedback('Upload a saved session file or paste saved session JSON first.', true);
          return;
        }
      }

      const payload = {
        authMode: activeLoginModalMode,
        sharedEmail: emailValue,
        autoSaveStorageState: Boolean(loginAutoSaveState && loginAutoSaveState.checked),
      };

      if (pwdValue) {
        payload.sharedPassword = pwdValue;
      }

      if (stateText) {
        let parsedState;
        try {
          parsedState = JSON.parse(stateText);
        } catch (e) {
          setLoginFeedback('Invalid Saved Session JSON: ' + e.message, true);
          return;
        }
        if (!parsedState || typeof parsedState !== 'object' || Array.isArray(parsedState)) {
          setLoginFeedback('Saved Session JSON must be an object with cookies and/or origins.', true);
          return;
        }
        const cookiesArr = Array.isArray(parsedState.cookies) ? parsedState.cookies : [];
        const originsArr = Array.isArray(parsedState.origins) ? parsedState.origins : [];
        if (cookiesArr.length === 0 && originsArr.length === 0) {
          setLoginFeedback('Saved Session JSON has no cookies or origins.', true);
          return;
        }
        payload.storageState = parsedState;
      }

      if (cookiesText) {
        try {
          payload.cookies = JSON.parse(cookiesText);
        } catch (e) {
          setLoginFeedback('Invalid Cookies JSON: ' + e.message, true);
          return;
        }
      }

      saveLoginConfigBtn.disabled = true;
      try {
        const res = await fetch('/api/login-config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
          setLoginFeedback(data.error || `Failed to save (HTTP ${res.status})`, true);
          return;
        }
        currentLoginConfig = data.config;
        updateLoginStatusBadge();
        renderLoginConfigToModal(currentLoginConfig);
        setLoginFeedback('Login settings saved securely.');
        showToast('Login settings saved', 'success');
      } catch (err) {
        setLoginFeedback('Network error saving login settings: ' + err.message, true);
      } finally {
        saveLoginConfigBtn.disabled = false;
      }
    });
  }

  // Initialize SSE event stream on page load
  initGeneratorEventStream();
  syncGeneratorStatus();
  loadAiProviders();
  loadLoginConfig();

  // Initial background check for GitHub updates & periodic sync
  setTimeout(() => {
    loadGithubStatus();
  }, 2500);

  setInterval(() => {
    loadGithubStatus();
  }, 180000);
});
