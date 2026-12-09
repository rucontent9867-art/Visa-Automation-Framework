/**
 * htmlReportGenerator.js
 *
 * Writes reports/execution-report.html by delegating rendering to reportViewerService.
 */

const fs = require('fs');
const path = require('path');
const store = require('./sessionStore');

const REPORT_PATH = path.join(process.cwd(), 'reports', 'execution-report.html');

let reportTimer = null;
let isWritingReport = false;

function writeReportHtmlNowSync() {
  if (reportTimer) {
    clearTimeout(reportTimer);
    reportTimer = null;
  }
  try {
    const data = store.getAllData();
    const html = generateReportHtml(data);
    const dir = path.dirname(REPORT_PATH);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(REPORT_PATH, html, 'utf8');
  } catch (err) {
    console.error('[htmlReportGenerator] Sync report write error:', err.message);
  }
  return REPORT_PATH;
}

async function writeReportHtmlNow() {
  if (reportTimer) {
    clearTimeout(reportTimer);
    reportTimer = null;
  }
  if (isWritingReport) return REPORT_PATH;
  isWritingReport = true;

  try {
    const data = store.getAllData();
    const html = generateReportHtml(data);
    const dir = path.dirname(REPORT_PATH);
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.writeFile(REPORT_PATH, html, 'utf8');
  } catch (err) {
    console.error('[htmlReportGenerator] Async report write error:', err.message);
  } finally {
    isWritingReport = false;
  }
  return REPORT_PATH;
}

function updateReportDisk(options = {}) {
  const immediate = typeof options === 'boolean' ? options : !!options.immediate;
  if (immediate) {
    return writeReportHtmlNowSync();
  }

  if (!reportTimer) {
    reportTimer = setTimeout(() => {
      writeReportHtmlNow();
    }, 5000);
  }
  return REPORT_PATH;
}

function scheduleReportDiskUpdate(delayMs = 5000) {
  if (!reportTimer) {
    reportTimer = setTimeout(() => {
      writeReportHtmlNow();
    }, delayMs);
  }
}

function generateReportHtml(data) {
  const reportViewer = require('./reportViewerService');
  return reportViewer.renderHubHtml({
    store: reportViewer.createStoreAdapter(data || {}),
    reportUpdatedAt: new Date().toISOString(),
  });
}

module.exports = {
  updateReportDisk,
  scheduleReportDiskUpdate,
  generateReportHtml,
  REPORT_PATH,
};
