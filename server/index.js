/**
 * server/index.js
 *
 * Express server entry point.
 */

require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

// Ensure Playwright browser cache location is resolved
if (!process.env.PLAYWRIGHT_BROWSERS_PATH) {
  if (fs.existsSync('/ms-playwright')) {
    process.env.PLAYWRIGHT_BROWSERS_PATH = '/ms-playwright';
  } else {
    const localBrowsersPath = path.join(process.cwd(), 'node_modules', 'playwright-core', '.local-browsers');
    if (fs.existsSync(localBrowsersPath)) {
      process.env.PLAYWRIGHT_BROWSERS_PATH = '0';
    }
  }
}

// Auto-heal Playwright browser revision links in container environments
(function ensurePlaywrightBrowserLinks() {
  const msPlaywright = '/ms-playwright';
  if (!fs.existsSync(msPlaywright)) return;
  try {
    const entries = fs.readdirSync(msPlaywright);
    const headlessSource = entries.find(e => e.startsWith('chromium_headless_shell-') && !fs.lstatSync(path.join(msPlaywright, e)).isSymbolicLink());
    const chromiumSource = entries.find(e => e.startsWith('chromium-') && !fs.lstatSync(path.join(msPlaywright, e)).isSymbolicLink());

    // Read expected revision from browsers.json if available
    const expectedRevisions = new Set(['1254', '1247', '1234']);
    try {
      const browsersJsonPath = path.join(process.cwd(), 'node_modules', 'playwright-core', 'browsers.json');
      if (fs.existsSync(browsersJsonPath)) {
        const bData = JSON.parse(fs.readFileSync(browsersJsonPath, 'utf8'));
        if (Array.isArray(bData.browsers)) {
          bData.browsers.forEach(b => {
            if (b.revision) expectedRevisions.add(String(b.revision));
          });
        }
      }
    } catch (_) {}

    if (headlessSource) {
      const srcPath = path.join(msPlaywright, headlessSource);
      for (const rev of expectedRevisions) {
        const target = path.join(msPlaywright, `chromium_headless_shell-${rev}`);
        if (!fs.existsSync(target)) {
          try { fs.symlinkSync(srcPath, target, 'dir'); } catch (_) {}
        }
      }
    }

    if (chromiumSource || headlessSource) {
      const srcChromium = chromiumSource ? path.join(msPlaywright, chromiumSource) : path.join(msPlaywright, headlessSource);
      for (const rev of expectedRevisions) {
        const target = path.join(msPlaywright, `chromium-${rev}`);
        if (!fs.existsSync(target)) {
          try { fs.symlinkSync(srcChromium, target, 'dir'); } catch (_) {}
        }
      }
    }
  } catch (err) {
    console.error('[server] Note on Playwright browser links:', err.message);
  }
})();

const apiRoutes = require('./routes/api');
const { updateReportDisk } = require('./services/htmlReportGenerator');

const app = express();
const _rawPort = parseInt(process.env.PORT, 10);
const PORT = Number.isFinite(_rawPort) && _rawPort > 0 && _rawPort < 65536 ? _rawPort : 3000;
const HOST = process.env.HOST || '0.0.0.0';
const API_KEY = process.env.API_KEY || '';
const localHosts = new Set(['127.0.0.1', '::1', 'localhost']);
const normalizedHost = HOST.replace(/^\[|\]$/g, '').toLowerCase();

if (!localHosts.has(normalizedHost) && (!API_KEY || Buffer.byteLength(API_KEY, 'utf8') < 32)) {
  console.warn('[server] Warning: API_KEY is not set (or shorter than 32 bytes) while binding to non-loopback host.');
}

// Apply security headers and access control before serving any static or dynamic content.
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-XSS-Protection', '0');
  next();
});

function matchesApiKey(candidate) {
  if (!API_KEY || typeof candidate !== 'string') return false;
  const provided = Buffer.from(candidate, 'utf8');
  const expected = Buffer.from(API_KEY, 'utf8');
  return provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
}

app.use((req, res, next) => {
  if (!API_KEY) return next();

  const headerKey = req.get('x-api-key');
  const authorization = req.get('authorization') || '';
  let basicAuthenticated = false;

  if (/^Basic\s+/i.test(authorization)) {
    try {
      const encoded = authorization.replace(/^Basic\s+/i, '');
      const decoded = Buffer.from(encoded, 'base64').toString('utf8');
      const separator = decoded.indexOf(':');
      basicAuthenticated = separator > 0
        && decoded.slice(0, separator) === 'dashboard'
        && matchesApiKey(decoded.slice(separator + 1));
    } catch {
      basicAuthenticated = false;
    }
  }

  if (!matchesApiKey(headerKey) && !basicAuthenticated) {
    res.setHeader('WWW-Authenticate', 'Basic realm="Visa Automation Dashboard", charset="UTF-8"');
    return res.status(401).json({ error: 'Authentication required' });
  }

  if (basicAuthenticated && !matchesApiKey(headerKey) && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const origin = req.get('origin') || req.get('referer');
    let sameOrigin = false;
    if (origin && req.get('host')) {
      try {
        sameOrigin = new URL(origin).host === req.get('host');
      } catch {
        sameOrigin = false;
      }
    }
    if (!sameOrigin) return res.status(403).json({ error: 'Cross-origin request rejected' });
  }

  next();
});

app.use(express.json({ limit: '10mb' }));

// Lightweight in-process rate limiter for API routes (no extra dependency)
const _rateBuckets = new Map();
const _rateWindowMs = 60 * 1000;
setInterval(() => {
  const cutoff = Date.now() - _rateWindowMs;
  for (const [key, bucket] of _rateBuckets.entries()) {
    if (!bucket || bucket.start < cutoff) {
      _rateBuckets.delete(key);
    }
  }
}, _rateWindowMs).unref();

app.use('/api', (req, res, next) => {
  const ip = req.ip || req.connection.remoteAddress || 'unknown';
  const now = Date.now();
  const limit = 300;
  let bucket = _rateBuckets.get(ip);
  if (!bucket || now - bucket.start > _rateWindowMs) {
    bucket = { start: now, count: 0 };
    _rateBuckets.set(ip, bucket);
  }
  bucket.count += 1;
  if (bucket.count > limit) {
    return res.status(429).json({ error: 'Too many requests' });
  }
  next();
});

// Serve the dashboard and generated artifacts only after access control and headers.
const staticNoCache = {
  setHeaders: (res) => {
    res.setHeader('Cache-Control', 'no-cache');
  },
};
app.use(express.static(path.join(process.cwd(), 'web'), staticNoCache));
app.use('/reports', express.static(path.join(process.cwd(), 'reports'), staticNoCache));
app.use('/screenshots', express.static(path.join(process.cwd(), 'screenshots'), staticNoCache));
// Reviewed visual baselines are reference images, served read-only so a mismatch in the
// report can link to the baseline it was compared against.
app.use('/visual-baselines', express.static(path.join(process.cwd(), 'visual-baselines'), staticNoCache));

// Read-only allowlisted backup viewer routes (never expose backups/*/data/ configs/tokens).
const backupService = require('./services/backupService');
const reportViewer = require('./services/reportViewerService');
app.get('/backups/:folderName/reports/execution-report.html', (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    const source = backupService.getBackupReportSource(req.params.folderName);
    if (source) {
      const html = reportViewer.renderHubHtml(source, { date: req.query.date });
      return res.type('text/html; charset=utf-8').send(html);
    }
    const filePath = backupService.getBackupPublicFile(req.params.folderName, 'report');
    res.type('text/html; charset=utf-8').sendFile(filePath);
  } catch (err) {
    const status = err.statusCode || 404;
    res.status(status).type('text/plain; charset=utf-8').send(err.message || 'Report not found.');
  }
});
app.get('/backups/:folderName/sessions/:sessionId', (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    const source = backupService.getBackupReportSource(req.params.folderName);
    if (!source) return res.status(404).type('text/plain; charset=utf-8').send('Backup archive store not found.');
    const html = reportViewer.renderSessionHtml(req.params.sessionId, source);
    if (!html) return res.status(404).type('html').send('<!doctype html><meta charset="utf-8"><p style="font:15px system-ui;padding:40px">Unknown session in this backup.</p>');
    res.type('text/html; charset=utf-8').send(html);
  } catch (err) {
    const status = err.statusCode || 500;
    res.status(status).type('text/plain; charset=utf-8').send(status === 500 ? 'Failed to render backup session report.' : (err.message || 'Not found.'));
  }
});
app.get('/backups/:folderName/screenshots/*', (req, res) => {
  try {
    const relSubpath = req.params[0] || '';
    const filePath = backupService.getBackupScreenshotFile(req.params.folderName, relSubpath);
    res.sendFile(filePath);
  } catch (err) {
    const status = err.statusCode || 404;
    res.status(status).type('text/plain; charset=utf-8').send(err.message || 'Screenshot not found.');
  }
});
app.get('/backups/:folderName/visual-diffs/*', (req, res) => {
  try {
    const relSubpath = req.params[0] || '';
    const filePath = backupService.getBackupVisualDiffFile(req.params.folderName, relSubpath);
    res.sendFile(filePath);
  } catch (err) {
    const status = err.statusCode || 404;
    res.status(status).type('text/plain; charset=utf-8').send(err.message || 'Visual diff not found.');
  }
});
app.get('/backups/:folderName/README.txt', (req, res) => {
  try {
    const filePath = backupService.getBackupPublicFile(req.params.folderName, 'manifest');
    res.type('text/plain; charset=utf-8').sendFile(filePath);
  } catch (err) {
    const status = err.statusCode || 404;
    res.status(status).type('text/plain; charset=utf-8').send(err.message || 'Manifest not found.');
  }
});

// API routes
// Rich per-session report page (opened in its own tab from the dashboard)
app.get('/reports/session/:id', (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    const html = reportViewer.renderSessionHtml(req.params.id);
    if (!html) return res.status(404).type('html').send('<!doctype html><meta charset="utf-8"><p style="font:15px system-ui;padding:40px">Unknown session.</p>');
    res.type('html').send(html);
  } catch (err) {
    res.status(500).type('html').send('<!doctype html><p style="font:15px system-ui;padding:40px">Report failed: ' + String(err.message).replace(/</g, '&lt;') + '</p>');
  }
});

app.use('/api', apiRoutes);

// Fallback to web/index.html for SPA routing
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/reports') || req.path.startsWith('/screenshots') || req.path.startsWith('/backups')) {
    return next();
  }
  res.sendFile(path.join(process.cwd(), 'web', 'index.html'));
});

// Re-sync HTML report file on boot from existing store data
try {
  updateReportDisk({ immediate: true });
} catch (err) {
  console.error('[server] Initial report sync failed:', err.message);
}

const server = app.listen(PORT, HOST, () => {
  console.log(`[server] Express server running on port ${PORT}`);
});

// Graceful shutdown + child process cleanup
let shuttingDown = false;
function gracefulShutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] ${signal} received, shutting down gracefully...`);
  try { require('./services/testRunner').killAllChildren(); } catch (e) {}
  server.close(() => {
    console.log('[server] HTTP server closed.');
    process.exit(0);
  });
  setTimeout(() => { console.error('[server] Forced exit after timeout'); process.exit(1); }, 10000).unref();
}
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('uncaughtException', (err) => { console.error('[server] uncaughtException:', err); });
process.on('unhandledRejection', (reason) => { console.error('[server] unhandledRejection:', reason); });
