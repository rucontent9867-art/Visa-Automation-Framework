/**
 * loginConfigService.js
 *
 * Server-side storage and validation for Logged-In Mode ("Test on Login") settings.
 *
 * Security boundaries:
 *   - Persists to gitignored `data/login-config.json` (overridable by process.env).
 *   - `getPublicConfig()` NEVER returns plaintext passwords, raw cookie values, or raw
 *     session-state token values to the browser.
 *   - Validates URLs (http/https only), cookie entries, storageState structure, and
 *     strictly confines per-portal saved session-state paths inside `.auth/storage-states/`.
 */

const fs = require('fs');
const path = require('path');

const VALID_AUTH_MODES = ['credentials', 'storageState', 'cookies'];
const SAFE_SPEC_KEY_RE = /^[A-Za-z0-9._-]+$/;

function getConfigPath() {
  if (process.env.PORTAL_LOGIN_CONFIG_PATH) {
    return path.resolve(process.env.PORTAL_LOGIN_CONFIG_PATH);
  }
  return path.join(process.cwd(), 'data', 'login-config.json');
}

function getStorageStatesDir() {
  return path.resolve(process.cwd(), '.auth', 'storage-states');
}

function defaultConfig() {
  return {
    authMode: 'credentials',
    sharedEmail: '',
    sharedPassword: '',
    autoSaveStorageState: false,
    storageState: null,
    cookies: [],
    updatedAt: null,
  };
}

function assertSafeHttpUrl(rawUrl, label) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error(`${label} must be a valid http:// or https:// URL`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`${label} must use http:// or https://`);
  }
  return parsed.toString();
}

function validateCookieList(rawCookies, fieldLabel = 'cookies') {
  if (!Array.isArray(rawCookies)) {
    throw new Error(`${fieldLabel} must be a JSON array of cookie objects`);
  }
  const cleaned = [];
  for (let i = 0; i < rawCookies.length; i++) {
    const item = rawCookies[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`${fieldLabel}[${i}] must be an object`);
    }
    const name = String(item.name || '').trim();
    if (!name) {
      throw new Error(`${fieldLabel}[${i}].name is required`);
    }
    const entry = {
      name,
      value: String(item.value ?? ''),
    };
    if (item.url !== undefined && String(item.url).trim()) {
      entry.url = assertSafeHttpUrl(item.url, `${fieldLabel}[${i}].url`);
    }
    if (item.domain !== undefined && String(item.domain).trim()) {
      const dom = String(item.domain).trim();
      if (/[\s\r\n]/.test(dom)) {
        throw new Error(`${fieldLabel}[${i}].domain cannot contain whitespace`);
      }
      entry.domain = dom;
    }
    if (item.path !== undefined && String(item.path).trim()) {
      entry.path = String(item.path).trim();
    }
    if (item.expires !== undefined && item.expires !== null && item.expires !== '') {
      const exp = Number(item.expires);
      if (!Number.isFinite(exp)) {
        throw new Error(`${fieldLabel}[${i}].expires must be a finite number`);
      }
      entry.expires = exp;
    }
    if (typeof item.httpOnly === 'boolean') entry.httpOnly = item.httpOnly;
    if (typeof item.secure === 'boolean') entry.secure = item.secure;
    if (item.sameSite !== undefined && item.sameSite !== '') {
      if (!['Strict', 'Lax', 'None'].includes(item.sameSite)) {
        throw new Error(`${fieldLabel}[${i}].sameSite must be Strict, Lax, or None`);
      }
      entry.sameSite = item.sameSite;
    }
    cleaned.push(entry);
  }
  return cleaned;
}

function validateStorageState(rawState) {
  if (rawState === null || rawState === undefined || rawState === '') {
    return null;
  }
  if (typeof rawState !== 'object' || Array.isArray(rawState)) {
    throw new Error('storageState must be a JSON object with cookies and/or origins');
  }
  const cookies = rawState.cookies !== undefined ? validateCookieList(rawState.cookies, 'storageState.cookies') : [];
  const origins = [];
  if (rawState.origins !== undefined) {
    if (!Array.isArray(rawState.origins)) {
      throw new Error('storageState.origins must be an array');
    }
    for (let i = 0; i < rawState.origins.length; i++) {
      const orig = rawState.origins[i];
      if (!orig || typeof orig !== 'object' || Array.isArray(orig)) {
        throw new Error(`storageState.origins[${i}] must be an object`);
      }
      const safeOrigin = new URL(assertSafeHttpUrl(orig.origin, `storageState.origins[${i}].origin`)).origin;
      const localStorage = [];
      if (orig.localStorage !== undefined) {
        if (!Array.isArray(orig.localStorage)) {
          throw new Error(`storageState.origins[${i}].localStorage must be an array`);
        }
        for (let j = 0; j < orig.localStorage.length; j++) {
          const kv = orig.localStorage[j];
          if (!kv || typeof kv !== 'object' || typeof kv.name !== 'string' || !kv.name) {
            throw new Error(`storageState.origins[${i}].localStorage[${j}].name must be a non-empty string`);
          }
          localStorage.push({ name: kv.name, value: String(kv.value ?? '') });
        }
      }
      origins.push({ origin: safeOrigin, localStorage });
    }
  }
  if (cookies.length === 0 && origins.length === 0) {
    throw new Error('storageState must include at least one cookie or one origin entry');
  }
  return { cookies, origins };
}

function readRawConfig() {
  const filePath = getConfigPath();
  if (!fs.existsSync(filePath)) {
    return defaultConfig();
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return defaultConfig();
    }
    return {
      ...defaultConfig(),
      ...parsed,
      authMode: VALID_AUTH_MODES.includes(parsed.authMode) ? parsed.authMode : 'credentials',
      cookies: Array.isArray(parsed.cookies) ? parsed.cookies : [],
      storageState:
        parsed.storageState && typeof parsed.storageState === 'object' && !Array.isArray(parsed.storageState)
          ? parsed.storageState
          : null,
    };
  } catch {
    return defaultConfig();
  }
}

function writeRawConfig(cfg) {
  const filePath = getConfigPath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(cfg, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function listSavedPortalStorageStates() {
  const dir = getStorageStatesDir();
  if (!fs.existsSync(dir)) return [];
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.replace(/\.json$/i, ''))
      .filter((k) => SAFE_SPEC_KEY_RE.test(k))
      .sort();
  } catch {
    return [];
  }
}

function getEffectiveRuntimeConfig() {
  const raw = readRawConfig();
  const envMode = String(process.env.PORTAL_AUTH_MODE || '').trim();
  const envEmail = process.env.PORTAL_LOGIN_EMAIL;
  const envPassword = process.env.PORTAL_LOGIN_PASSWORD;

  return {
    authMode: VALID_AUTH_MODES.includes(envMode) ? envMode : raw.authMode,
    sharedEmail: typeof envEmail === 'string' && envEmail.trim() ? envEmail.trim() : String(raw.sharedEmail || '').trim(),
    sharedPassword: typeof envPassword === 'string' && envPassword.length > 0 ? envPassword : String(raw.sharedPassword || ''),
    autoSaveStorageState: Boolean(raw.autoSaveStorageState),
    storageState: raw.storageState,
    cookies: Array.isArray(raw.cookies) ? raw.cookies : [],
    updatedAt: raw.updatedAt || null,
    emailFromEnv: Boolean(typeof envEmail === 'string' && envEmail.trim()),
    passwordFromEnv: Boolean(typeof envPassword === 'string' && envPassword.length > 0),
    authModeFromEnv: VALID_AUTH_MODES.includes(envMode),
  };
}

function getSavedPortalStateDetails() {
  const dir = getStorageStatesDir();
  return listSavedPortalStorageStates().map((key) => {
    let updatedAt = null;
    let sizeKB = 0;
    try {
      const st = fs.statSync(path.join(dir, `${key}.json`));
      updatedAt = st.mtime.toISOString();
      sizeKB = Math.round(st.size / 102.4) / 10;
    } catch {}
    return { key, updatedAt, sizeKB };
  });
}

function getPublicConfig() {
  const eff = getEffectiveRuntimeConfig();
  const savedPortalStates = listSavedPortalStorageStates();
  const savedPortalStateDetails = getSavedPortalStateDetails();

  const stateCookies = Array.isArray(eff.storageState?.cookies) ? eff.storageState.cookies.length : 0;
  const stateOrigins = Array.isArray(eff.storageState?.origins) ? eff.storageState.origins.length : 0;
  const hasGlobalStorageState = stateCookies > 0 || stateOrigins > 0;

  const configuredByMode = {
    credentials: Boolean(eff.sharedEmail && eff.sharedPassword),
    storageState: hasGlobalStorageState || savedPortalStates.length > 0,
    cookies: eff.cookies.length > 0,
  };

  return {
    authMode: eff.authMode,
    authModeFromEnv: eff.authModeFromEnv,
    sharedEmail: eff.sharedEmail,
    emailFromEnv: eff.emailFromEnv,
    hasPassword: Boolean(eff.sharedPassword),
    passwordFromEnv: eff.passwordFromEnv,
    autoSaveStorageState: eff.autoSaveStorageState,
    hasStorageState: hasGlobalStorageState,
    storageStateSummary: {
      cookieCount: stateCookies,
      originCount: stateOrigins,
      savedPortalStates,
      savedPortalStateDetails,
    },
    cookieCount: eff.cookies.length,
    cookieSummary: eff.cookies.map((c) => ({
      name: c.name,
      domain: c.domain || (c.url ? (() => { try { return new URL(c.url).hostname; } catch { return ''; } })() : ''),
      path: c.path || '/',
    })),
    configuredByMode,
    configured: Boolean(configuredByMode[eff.authMode]),
    updatedAt: eff.updatedAt,
  };
}

function saveConfig(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Login settings payload must be a JSON object');
  }

  const current = readRawConfig();
  const next = { ...current };

  if (input.authMode !== undefined) {
    const mode = String(input.authMode).trim();
    if (!VALID_AUTH_MODES.includes(mode)) {
      throw new Error(`Invalid authMode. Must be one of: ${VALID_AUTH_MODES.join(', ')}`);
    }
    next.authMode = mode;
  }

  if (input.sharedEmail !== undefined) {
    const email = String(input.sharedEmail || '').trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Shared email must be a valid email address');
    }
    next.sharedEmail = email;
  }

  if (input.clearPassword === true) {
    next.sharedPassword = '';
  } else if (typeof input.sharedPassword === 'string' && input.sharedPassword.length > 0) {
    next.sharedPassword = input.sharedPassword;
  }

  if (typeof input.autoSaveStorageState === 'boolean') {
    next.autoSaveStorageState = input.autoSaveStorageState;
  }

  if (input.clearStorageState === true) {
    next.storageState = null;
  } else if (input.storageState !== undefined) {
    let parsedState = input.storageState;
    if (typeof parsedState === 'string') {
      const trimmed = parsedState.trim();
      if (!trimmed) {
        parsedState = null;
      } else {
        try {
          parsedState = JSON.parse(trimmed);
        } catch (e) {
          throw new Error(`Invalid Session State JSON: ${e.message}`);
        }
      }
    }
    next.storageState = validateStorageState(parsedState);
  }

  if (input.clearCookies === true) {
    next.cookies = [];
  } else if (input.cookies !== undefined) {
    let parsedCookies = input.cookies;
    if (typeof parsedCookies === 'string') {
      const trimmed = parsedCookies.trim();
      if (!trimmed) {
        parsedCookies = [];
      } else {
        try {
          parsedCookies = JSON.parse(trimmed);
        } catch (e) {
          throw new Error(`Invalid Cookies JSON: ${e.message}`);
        }
      }
    }
    next.cookies = validateCookieList(parsedCookies, 'cookies');
  }

  next.updatedAt = new Date().toISOString();
  writeRawConfig(next);
  return getPublicConfig();
}

function deleteSavedPortalStorageState(specKey) {
  const clean = String(specKey || '').trim().replace(/\.(spec|test)\.(ts|js)$/i, '');
  if (!clean || !SAFE_SPEC_KEY_RE.test(clean)) {
    throw new Error('Invalid portal spec key');
  }
  const baseDir = getStorageStatesDir();
  const target = path.resolve(baseDir, `${clean}.json`);
  if (!target.startsWith(baseDir + path.sep)) {
    throw new Error('Invalid portal storage state path');
  }
  if (fs.existsSync(target)) {
    fs.unlinkSync(target);
  }
  return getPublicConfig();
}

function normalizeSpecKey(raw) {
  return String(raw || '').trim().replace(/.(spec|test).(ts|js)$/i, '');
}

function isPortalReadyForMode(publicCfg, specKey, mode) {
  if (!publicCfg) return false;
  const key = normalizeSpecKey(specKey);
  const activeMode = mode || publicCfg.authMode;
  if (activeMode === 'credentials') {
    return Boolean(publicCfg.sharedEmail && publicCfg.hasPassword);
  }
  if (activeMode === 'storageState') {
    const saved = publicCfg.storageStateSummary && Array.isArray(publicCfg.storageStateSummary.savedPortalStates)
      ? publicCfg.storageStateSummary.savedPortalStates
      : [];
    return Boolean(publicCfg.hasStorageState || (key && saved.includes(key)));
  }
  if (activeMode === 'cookies') {
    return Number(publicCfg.cookieCount || 0) > 0;
  }
  return false;
}

module.exports = {
  VALID_AUTH_MODES,
  getConfigPath,
  getPublicConfig,
  getEffectiveRuntimeConfig,
  saveConfig,
  deleteSavedPortalStorageState,
  listSavedPortalStorageStates,
  getSavedPortalStateDetails,
  normalizeSpecKey,
  isPortalReadyForMode,
};
