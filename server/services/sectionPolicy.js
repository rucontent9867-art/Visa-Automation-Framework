/**
 * sectionPolicy.js
 *
 * Single source of truth for which test sections may run on a browser/device.
 *
 * Rules (approved behaviour):
 *   - Application Flow: every browser engine and every platform.
 *   - Status Check: Chromium on Desktop only.
 *   - Contact Us: Chromium on Desktop only (the CAPTCHA extension needs a desktop
 *     Chromium persistent context).
 *   - Watch Page: Chromium on Desktop only.
 *   - Any other/custom section: no restriction (all selected combinations).
 *
 * Compatibility is evaluated per section, never as one global filter: selecting
 * Firefox or Android must not stop Application Flow from running there, it only
 * skips Status Check / Contact Us / Watch Page for those combinations.
 *
 * The effective enabled list is the requested enabled list intersected with what
 * the target's browser+device allows. There is no implicit fallback: if the user
 * asked only for incompatible sections, the effective list is empty and the caller
 * skips/rejects rather than silently running something else.
 *
 * All comparisons are case-insensitive so "contact us" and "Contact Us" match.
 */

const sectionDetector = require('./sectionDetector');

const MOBILE_DISALLOWED_SECTIONS = ['Status Check', 'Contact Us', 'Watch Page'];

// Per-section execution requirements. Sections without a rule run everywhere.
const SECTION_RULES = [
  {
    name: 'Status Check',
    browsers: ['chromium'],
    devices: ['desktop'],
    reason: 'Status Check is supported only on Desktop Chromium.',
  },
  {
    name: 'Contact Us',
    browsers: ['chromium'],
    devices: ['desktop'],
    reason: 'Contact Us is supported only on Desktop Chromium.',
  },
  {
    name: 'Watch Page',
    browsers: ['chromium'],
    devices: ['desktop'],
    reason: 'Watch Page is supported only on Desktop Chromium.',
  },
];

const BROWSER_LABEL = { chromium: 'Chromium', firefox: 'Firefox', webkit: 'WebKit' };
const DEVICE_LABEL = { desktop: 'Desktop', android: 'Android', ios: 'iOS' };

function toLower(value) {
  return String(value == null ? '' : value).trim().toLowerCase();
}

function normalizeList(value) {
  if (value === undefined || value === null) return [];
  if (Array.isArray(value)) {
    return value.map((v) => String(v).trim()).filter(Boolean);
  }
  return String(value)
    .split('|||')
    .map((v) => v.trim())
    .filter(Boolean);
}

function normalizeBrowser(browser) {
  const b = toLower(browser);
  if (!b) return '';
  if (b === 'chromium' || b === 'chrome' || b === 'edge' || b === 'microsoft edge') return 'chromium';
  if (b === 'firefox') return 'firefox';
  if (b === 'webkit' || b === 'safari') return 'webkit';
  return b;
}

function isDesktopDevice(device) {
  return toLower(device) === 'desktop';
}

function getSectionRule(sectionName) {
  const name = toLower(sectionName);
  return SECTION_RULES.find((rule) => toLower(rule.name) === name) || null;
}

/**
 * Is this section allowed on the given browser/device?
 * Omitted browser keeps the legacy device-only behaviour.
 */
function isSectionSupported(sectionName, browser, device) {
  const rule = getSectionRule(sectionName);
  if (!rule) return true;

  const browserValue = String(browser == null ? '' : browser).trim();
  if (browserValue) {
    if (!rule.browsers.includes(normalizeBrowser(browserValue))) return false;
  }

  const deviceValue = String(device == null ? '' : device).trim();
  if (deviceValue) {
    if (!rule.devices.includes(toLower(deviceValue))) return false;
  }

  return true;
}

/**
 * Backwards-compatible device-only check (used by older callers).
 */
function isSectionAllowedOnDevice(sectionName, device) {
  return isSectionSupported(sectionName, undefined, device);
}

/**
 * Why is a section unavailable for the whole current selection (browsers + devices)?
 * Returns '' when at least one selected combination can run it.
 */
function getSectionSkipReason(sectionName, browsers, devices) {
  const rule = getSectionRule(sectionName);
  if (!rule) return '';

  const browserList = normalizeList(browsers).map(normalizeBrowser);
  const deviceList = normalizeList(devices).map(toLower);
  if (browserList.length === 0 || deviceList.length === 0) return '';

  const hasRequiredBrowser = browserList.some((b) => rule.browsers.includes(b));
  if (!hasRequiredBrowser) {
    return `${rule.browsers.map((b) => BROWSER_LABEL[b] || b).join(' / ')} is not selected.`;
  }

  const hasRequiredDevice = deviceList.some((d) => rule.devices.includes(d));
  if (!hasRequiredDevice) {
    return `${rule.devices.map((d) => DEVICE_LABEL[d] || d).join(' / ')} is not selected.`;
  }

  return rule.reason;
}

/**
 * Target-level reason: why this section cannot run on this exact combination.
 */
function describeIncompatibility(sectionName, browser, device) {
  const rule = getSectionRule(sectionName);
  if (!rule) return '';
  if (isSectionSupported(sectionName, browser, device)) return '';
  return rule.reason;
}

/**
 * Unique section names detected in one spec file.
 */
function getSectionsForSpec(specFile) {
  try {
    const blocks = sectionDetector.getTestsForSpec(specFile);
    return Array.from(new Set(blocks.map((b) => b.section).filter(Boolean)));
  } catch {
    return [];
  }
}

function comboKey(browser, device) {
  return `${toLower(browser)}|${toLower(device)}`;
}

/**
 * Per-section compatibility report for the current selection.
 *
 * @param {object} options
 * @param {string[]} options.sections Selected section names
 * @param {string[]} options.browsers Selected browsers
 * @param {string[]} options.devices Selected devices
 */
function buildCompatibilityReport({ sections, browsers, devices }) {
  const sectionList = normalizeList(sections);
  const browserList = normalizeList(browsers);
  const deviceList = normalizeList(devices);
  const combinations = browserList.flatMap((browser) =>
    deviceList.map((device) => ({ browser, device }))
  );

  return sectionList.map((name) => {
    const rule = getSectionRule(name);
    const compatibleTargets = combinations.filter((c) => isSectionSupported(name, c.browser, c.device));
    const skippedTargets = combinations.filter((c) => !isSectionSupported(name, c.browser, c.device));

    let reason = '';
    if (combinations.length === 0) {
      reason = 'Select at least one browser and platform.';
    } else if (compatibleTargets.length === 0) {
      reason = getSectionSkipReason(name, browserList, deviceList)
        || (rule ? rule.reason : 'No compatible browser/platform is selected.');
    } else if (skippedTargets.length > 0 && rule) {
      reason = `Runs only on ${rule.browsers.map((b) => BROWSER_LABEL[b] || b).join(' / ')} ${rule.devices
        .map((d) => DEVICE_LABEL[d] || d)
        .join(' / ')}; skipped on ${skippedTargets
        .map((t) => `${t.browser} ${t.device}`)
        .join(', ')}.`;
    }

    return {
      name,
      required: !!rule,
      compatible: compatibleTargets.length > 0,
      reason,
      compatibleTargets,
      skippedTargets,
    };
  });
}

/**
 * Compute the effective enabled/disabled sections for one execution.
 *
 * @param {object} options
 * @param {string} options.specFile
 * @param {string} options.device
 * @param {string} [options.browser] Browser engine (Chromium / Firefox / WebKit)
 * @param {Array<string>|string} [options.enabledSections] Requested (undefined for legacy callers)
 * @param {Array<string>|string} [options.disabledSections]
 * @returns {{ allowed: string[], effectiveEnabled: string[], effectiveDisabled: string[], requestedEnabled: string[], requestedDisabled: string[] }}
 */
function resolveSections({ specFile, device, browser, enabledSections, disabledSections }) {
  const allSections = getSectionsForSpec(specFile);
  const requestedEnabled = normalizeList(enabledSections);
  const requestedDisabled = normalizeList(disabledSections);

  const allowed = allSections.filter((section) => isSectionSupported(section, browser, device));
  const allowedLower = new Set(allowed.map(toLower));

  let effectiveEnabled;
  if (requestedEnabled.length > 0) {
    // The user's explicit selection is respected exactly, minus what this
    // browser/device cannot run. No fallback to "everything else".
    effectiveEnabled = requestedEnabled.filter((section) => allowedLower.has(toLower(section)));
  } else if (enabledSections === undefined) {
    // Legacy callers that never sent enabledSections: all allowed sections
    // except the ones they explicitly disabled.
    const disabledLower = new Set(requestedDisabled.map(toLower));
    effectiveEnabled = allowed.filter((section) => !disabledLower.has(toLower(section)));
  } else {
    // Explicit empty selection: nothing to run.
    effectiveEnabled = [];
  }

  // Preserve the spec's own section order and casing.
  const effectiveEnabledLower = new Set(effectiveEnabled.map(toLower));
  const effectiveDisabled = allSections.filter((section) => !effectiveEnabledLower.has(toLower(section)));

  return {
    allowed,
    effectiveEnabled: allSections.filter((section) => effectiveEnabledLower.has(toLower(section))),
    effectiveDisabled,
    requestedEnabled,
    requestedDisabled,
  };
}

/**
 * Returns true when the spec has at least one block in the effective enabled set
 * for this browser/device.
 */
function isSpecRunnable({ specFile, device, browser, enabledSections, disabledSections }) {
  const { effectiveEnabled } = resolveSections({ specFile, device, browser, enabledSections, disabledSections });
  if (effectiveEnabled.length === 0) return { runnable: false, effectiveEnabled };
  const sections = getSectionsForSpec(specFile);
  const enabledLower = new Set(effectiveEnabled.map(toLower));
  return {
    runnable: sections.some((section) => enabledLower.has(toLower(section))),
    effectiveEnabled,
  };
}

module.exports = {
  SECTION_RULES,
  MOBILE_DISALLOWED_SECTIONS,
  isDesktopDevice,
  isSectionSupported,
  isSectionAllowedOnDevice,
  getSectionRule,
  getSectionSkipReason,
  describeIncompatibility,
  buildCompatibilityReport,
  getSectionsForSpec,
  resolveSections,
  isSpecRunnable,
  normalizeBrowser,
  normalizeList,
  toLower,
  comboKey,
};
