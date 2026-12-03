/**

 * excelReportGenerator.js

 *

 * Automatically maintains reports/test-reports.xlsx using sessionStore data as the single source of truth.

 * 

 * Key Features:

 * - Creates one worksheet per execution date (YYYY-MM-DD).

 * - Appends or updates rows for multiple executions on the same date.

 * - Never deletes previous execution history or rows.

 * - Adds "View Image" hyperlinks pointing directly to the original screenshot file without embedding images.

 * - Safely handles file lock / open file conditions so execution is never disrupted.

 */



const fs = require('fs');

const path = require('path');

const ExcelJS = require('exceljs');

const store = require('./sessionStore');



const EXCEL_PATH = path.join(process.cwd(), 'reports', 'test-reports.xlsx');



function formatDateKey(dateInput) {

  if (!dateInput) return 'Unknown-Date';

  const dt = new Date(dateInput);

  if (isNaN(dt.getTime())) return 'Unknown-Date';

  const yyyy = dt.getFullYear();

  const mm = String(dt.getMonth() + 1).padStart(2, '0');

  const dd = String(dt.getDate()).padStart(2, '0');

  return `${yyyy}-${mm}-${dd}`;

}



function formatTestTitle(filename) {

  if (!filename) return '';

  let name = filename.replace(/\.(spec|test)\.(ts|js)$/i, '');

  name = name.replace(/[-_]/g, ' ');

  return name.split(' ')

    .map(word => word ? word.charAt(0).toUpperCase() + word.slice(1) : '')

    .join(' ');

}



async function updateExcelReportDisk() {

  try {

    const data = store.getAllData();

    const sessions = data.sessions || [];

    const executionsById = data.executionsById || {};

    const settings = data.settings || {};



    const dir = path.dirname(EXCEL_PATH);

    if (!fs.existsSync(dir)) {

      fs.mkdirSync(dir, { recursive: true });

    }



    const workbook = new ExcelJS.Workbook();

    let isNewFile = true;



    if (fs.existsSync(EXCEL_PATH)) {

      try {

        await workbook.xlsx.readFile(EXCEL_PATH);

        isNewFile = false;

      } catch (readErr) {

        console.warn('[excelReportGenerator] Existing Excel file unreadable or locked, initializing fresh workbook:', readErr.message);

      }

    }



    if (isNewFile) {

      workbook.creator = process.env.APP_TITLE || 'Playwright Test Automation';

      workbook.created = new Date();

    }



    // Group executions by date key (YYYY-MM-DD)

    const dateGroups = new Map();



    for (const session of sessions) {

      if (settings.excludeStoppedSessions && (session.status === 'STOPPED' || session.status === 'CANCELLED')) {

        continue;

      }



      const execIds = session.executionIds || [];



      for (const execId of execIds) {

        const exec = executionsById[execId];

        if (!exec) continue;



        if (settings.hideIncompleteTests && (exec.status === 'PENDING' || exec.status === 'RUNNING')) {

          continue;

        }



        const dateKey = formatDateKey(exec.startTime || exec.endTime || session.createdAt);

        if (!dateGroups.has(dateKey)) {

          dateGroups.set(dateKey, []);

        }

        dateGroups.get(dateKey).push({ session, exec });

      }

    }



    // If no session data exists and this is a new file, create today's worksheet with headers

    if (dateGroups.size === 0 && isNewFile) {

      const todayKey = formatDateKey(new Date());

      const ws = workbook.addWorksheet(todayKey);

      setupWorksheetHeaders(ws);

    }



    for (const [dateKey, items] of dateGroups.entries()) {

      let worksheet = workbook.getWorksheet(dateKey);

      if (!worksheet) {

        worksheet = workbook.addWorksheet(dateKey);

        setupWorksheetHeaders(worksheet);

      } else {

        // Ensure headers if worksheet was created blank

        if (worksheet.rowCount === 0) {

          setupWorksheetHeaders(worksheet);

        }

      }



      // Workbooks created before the URL-check column existed must gain it too

      removeUrlChecksColumn(worksheet);



      // Map existing exec IDs in this worksheet to row numbers (Exec ID is stored in hidden Column 11)

      const existingRowMap = new Map();

      worksheet.eachRow((row, rowNumber) => {

        if (rowNumber === 1) return; // Header row

        const execIdCell = row.getCell(11).value;

        if (execIdCell) {

          existingRowMap.set(String(execIdCell), rowNumber);

        }

      });



      for (const { session, exec } of items) {

        const attempts = exec.retries != null ? (exec.retries + 1) : 1;

        const durationStr = exec.duration != null ? `${exec.duration}s` : '—';

        const formattedTitle = formatTestTitle(exec.testScript) || exec.testScript;

        const envStr = `${exec.device || 'Desktop'} / ${exec.browser || 'Chromium'}`;

        const dateTimeStr = exec.startTime ? new Date(exec.startTime).toLocaleString() : new Date(session.createdAt).toLocaleString();



        // Format Test Script cell - if spec contains multiple test blocks, list them all clearly

        let testScriptCell = `${formattedTitle} (${exec.testScript})`;

        if (Array.isArray(exec.testBlocks) && exec.testBlocks.length > 1) {

          const p = exec.passCount ?? exec.testBlocks.filter(b => b.status === 'PASS' || b.status === 'RETRY_PASS').length;

          const f = exec.failCount ?? exec.testBlocks.filter(b => b.status === 'FAIL').length;

          const s = exec.skipCount ?? exec.testBlocks.filter(b => b.status === 'SKIPPED').length;

          const summaryParts = [];

          if (p > 0) summaryParts.push(`${p} passed`);

          if (f > 0) summaryParts.push(`${f} failed`);

          if (s > 0) summaryParts.push(`${s} skipped`);

          const summaryStr = summaryParts.join(', ') || `${exec.testBlocks.length} tests`;



          const blockLines = exec.testBlocks.map((b, idx) => {

            const sym = (b.status === 'PASS' || b.status === 'RETRY_PASS') ? '✓' : (b.status === 'SKIPPED' ? '↷' : '✗');

            const dur = b.duration != null ? ` (${b.duration}s)` : '';

            return `  ${idx + 1}. [${sym} ${b.status}] ${b.title}${dur}`;

          }).join('\n');



          testScriptCell = `${formattedTitle} (${exec.testScript})\n[${exec.testBlocks.length} Tests: ${summaryStr}]:\n${blockLines}`;

        }



        // Build map of labels from urlHistory if available

        const urlLabels = new Map();

        if (Array.isArray(exec.urlHistory)) {

          for (const h of exec.urlHistory) {

            if (h && h.url && h.label && !urlLabels.has(h.url)) {

              urlLabels.set(h.url, h.label);

            }

          }

        }



        // Prepare Captured URL(s) - unique journey pages only (no entry form, no Contact Us)

        const isContactPageUrl = (u) => /\/contact(?:-?us)?\//i.test(u);

        const isEntryFormUrl = (u) => /\/(?:application|apply|apply-now|apply-visa)\/?$/i.test(u);

        const isVisaStatusUrl = (u) => /\/visa-status/i.test(u);

        const isCompletePartialUrl = (u) => /\/complete-partially/i.test(u);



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



        const capturedUrlsList = [];

        const seenCapturedUrls = new Set();

        for (const u of rawCapturedUrls) {

          if (seenCapturedUrls.has(u)) continue;

          seenCapturedUrls.add(u);

          if (isContactPageUrl(u) || isEntryFormUrl(u) || isVisaStatusUrl(u) || isCompletePartialUrl(u)) continue;

          capturedUrlsList.push(u);

        }



        let paymentUrlObj = '—';

        if (capturedUrlsList.length === 1) {

          const singleUrl = capturedUrlsList[0];

          const lbl = urlLabels.get(singleUrl);

          const displayUrl = lbl ? `[${lbl}] ${singleUrl}` : singleUrl;

          if (/^https?:\/\//i.test(singleUrl)) {

            paymentUrlObj = { text: displayUrl, hyperlink: singleUrl, tooltip: displayUrl };

          } else {

            paymentUrlObj = displayUrl;

          }

        } else if (capturedUrlsList.length > 1) {

          paymentUrlObj = `[${capturedUrlsList.length} URLs Captured]:\n` + capturedUrlsList.map((u, idx) => {

            const lbl = urlLabels.get(u) || `Step ${idx + 1}`;

            return `[${idx + 1}. ${lbl}] ${u}`;

          }).join('\n');

        }



        // Prepare Screenshot hyperlink - the payment page capture only

        let screenshotObj = '—';

        const allShotPaths = [];

        if (Array.isArray(exec.screenshots)) {

          for (const shot of exec.screenshots) {

            if (shot && shot !== 'N/A') allShotPaths.push(shot);

          }

        }

        if (exec.screenshotPath && exec.screenshotPath !== 'N/A') allShotPaths.push(exec.screenshotPath);

        const paymentShotPath = allShotPaths.find((shot) => /payment-page\.png$/i.test(shot))

          || allShotPaths.find((shot) => /payment/i.test(shot))

          || '';

        if (paymentShotPath) {

          let targetUrl = paymentShotPath;

          if (targetUrl.startsWith('/screenshots/')) {

            targetUrl = '.' + targetUrl; // relative path from reports/ directory

          } else if (targetUrl.startsWith('screenshots/')) {

            targetUrl = './' + targetUrl;

          }

          screenshotObj = { text: 'View Image', hyperlink: targetUrl, tooltip: 'Payment page screenshot' };

        }



        // Contact Us pass/fail status is intentionally not shown in the summary sheet

        const contactUsCell = '—';

        const contactUsShotObj = '—';



        const visaStatusUrlObj = exec.visaStatusUrl && exec.visaStatusUrl !== 'N/A' && /^https?:\/\//i.test(exec.visaStatusUrl)

          ? { text: exec.visaStatusUrl, hyperlink: exec.visaStatusUrl, tooltip: exec.visaStatusUrl }

          : (exec.visaStatusUrl && exec.visaStatusUrl !== 'N/A' ? exec.visaStatusUrl : '—');



        const completePartiallyUrlObj = exec.completePartiallyUrl && exec.completePartiallyUrl !== 'N/A' && /^https?:\/\//i.test(exec.completePartiallyUrl)

          ? { text: exec.completePartiallyUrl, hyperlink: exec.completePartiallyUrl, tooltip: exec.completePartiallyUrl }

          : (exec.completePartiallyUrl && exec.completePartiallyUrl !== 'N/A' ? exec.completePartiallyUrl : '—');





        const rowValues = [

          `Run #${session.runNumber}`,

          dateTimeStr,

          testScriptCell,

          envStr,

          exec.status || 'UNKNOWN',

          `Attempt #${attempts}`,

          paymentUrlObj,

          screenshotObj,

          durationStr,

          exec.error || '—',

          exec.id,

          contactUsCell,

          contactUsShotObj,

        ];



        let targetRowNumber = existingRowMap.get(String(exec.id));

        let row;



        if (targetRowNumber) {

          row = worksheet.getRow(targetRowNumber);

          row.values = rowValues;

        } else {

          row = worksheet.addRow(rowValues);

          existingRowMap.set(String(exec.id), row.number);

        }



        formatDataRow(row, exec.status);

      }

    }



    // Populate / update dedicated "URL History" worksheet

    updateUrlHistoryWorksheet(workbook, dateGroups);



    // Populate / update dedicated "Screenshots" worksheet (every captured shot per run)

    updateScreenshotsWorksheet(workbook, dateGroups);



    // Populate / update dedicated "URL Verification" worksheet (status + complete-partially verdicts)

    updateUrlVerificationWorksheet(workbook, dateGroups);



    // Save workbook safely

    try {

      await workbook.xlsx.writeFile(EXCEL_PATH);

    } catch (writeErr) {

      console.warn('[excelReportGenerator] Unable to write reports/test-reports.xlsx (file may be open or locked):', writeErr.message);

    }



    return EXCEL_PATH;

  } catch (err) {

    console.error('[excelReportGenerator] Unexpected error generating Excel report:', err.message);

    return null;

  }

}



function updateUrlHistoryWorksheet(workbook, dateGroups) {

  let urlSheet = workbook.getWorksheet('URL History');

  if (!urlSheet) {

    urlSheet = workbook.addWorksheet('URL History');

    setupUrlHistoryHeaders(urlSheet);

  } else if (urlSheet.rowCount === 0) {

    setupUrlHistoryHeaders(urlSheet);

  }



  const existingRowMap = new Map();

  urlSheet.eachRow((row, rowNumber) => {

    if (rowNumber === 1) return;

    const key = row.getCell(9).value; // Row unique key in Col 9

    if (key) existingRowMap.set(String(key), rowNumber);

  });



  for (const items of dateGroups.values()) {

    for (const { session, exec } of items) {

      const dateTimeStr = exec.startTime ? new Date(exec.startTime).toLocaleString() : new Date(session.createdAt).toLocaleString();

      const formattedTitle = formatTestTitle(exec.testScript) || exec.testScript;

      const envStr = `${exec.device || 'Desktop'} / ${exec.browser || 'Chromium'}`;



      let historyItems = [];

      if (Array.isArray(exec.urlHistory) && exec.urlHistory.length > 0) {

        historyItems = exec.urlHistory;

      } else if (Array.isArray(exec.capturedUrls) && exec.capturedUrls.length > 0) {

        historyItems = exec.capturedUrls.map((u, i) => ({

          url: typeof u === 'string' ? u : u.url,

          label: i === 0 ? 'Initial Navigation' : `Step ${i + 1}`,

          timestamp: exec.startTime || '',

        }));

      } else if (exec.paymentUrl && exec.paymentUrl !== 'N/A') {

        historyItems = [{

          url: exec.paymentUrl,

          label: 'Captured URL',

          timestamp: exec.endTime || exec.startTime || '',

        }];

      }



      historyItems.forEach((item, idx) => {

        const stepNum = idx + 1;

        const rowKey = `${exec.id}__step_${stepNum}`;

        const targetUrl = item.url;

        let urlCellObj = targetUrl;

        if (/^https?:\/\//i.test(targetUrl)) {

          urlCellObj = { text: targetUrl, hyperlink: targetUrl, tooltip: targetUrl };

        }



        const testScriptDisplayName = (Array.isArray(exec.testBlocks) && exec.testBlocks.length > 1)

          ? `${formattedTitle} (${exec.testScript}) [${exec.testBlocks.length} Tests]`

          : `${formattedTitle} (${exec.testScript})`;



        const rowValues = [

          `Run #${session.runNumber}`,

          dateTimeStr,

          testScriptDisplayName,

          envStr,

          stepNum,

          item.label || `Step ${stepNum}`,

          urlCellObj,

          item.timestamp || dateTimeStr,

          rowKey,

        ];



        let targetRowNumber = existingRowMap.get(rowKey);

        let row;

        if (targetRowNumber) {

          row = urlSheet.getRow(targetRowNumber);

          row.values = rowValues;

        } else {

          row = urlSheet.addRow(rowValues);

          existingRowMap.set(rowKey, row.number);

        }



        row.height = 22;

        row.eachCell({ includeEmpty: true }, (cell, colNumber) => {

          cell.font = cell.font || { name: 'Arial', size: 9.5 };

          cell.alignment = {

            vertical: 'middle',

            horizontal: (colNumber === 1 || colNumber === 5 || colNumber === 8) ? 'center' : 'left',

          };

          cell.border = { bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } } };

          if (colNumber === 7 && typeof cell.value === 'object' && cell.value !== null && cell.value.hyperlink) {

            cell.font = { name: 'Arial', size: 9.5, color: { argb: 'FF0284C7' }, underline: true };

          }

        });

      });

    }

  }

}



function setupScreenshotsHeaders(worksheet) {

  worksheet.columns = [

    { header: 'Run #', key: 'runNumber', width: 12 },

    { header: 'Date & Time', key: 'dateTime', width: 22 },

    { header: 'Test Script', key: 'testScript', width: 34 },

    { header: 'Environment', key: 'environment', width: 24 },

    { header: 'Stage / Name', key: 'stage', width: 30 },

    { header: 'Screenshot', key: 'screenshot', width: 26 },

    { header: 'Path', key: 'path', width: 60 },

    { header: 'Key', key: 'rowKey', width: 40 },

  ];



  const col8 = worksheet.getColumn(8);

  col8.hidden = true;



  const headerRow = worksheet.getRow(1);

  headerRow.height = 28;

  headerRow.eachCell((cell) => {

    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };

    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF7C3AED' } };

    cell.alignment = { vertical: 'middle', horizontal: 'center' };

  });

}



/**

 * Writes one row per captured screenshot (every stage shot of the run), so the workbook

 * carries the complete audit trail rather than the single "latest" screenshot.

 */

function updateScreenshotsWorksheet(workbook, dateGroups) {

  let sheet = workbook.getWorksheet('Screenshots');

  if (!sheet) {

    sheet = workbook.addWorksheet('Screenshots');

    setupScreenshotsHeaders(sheet);

  } else if (sheet.rowCount === 0) {

    setupScreenshotsHeaders(sheet);

  }



  const existingRowMap = new Map();

  sheet.eachRow((row, rowNumber) => {

    if (rowNumber === 1) return;

    const key = row.getCell(8).value;

    if (key) existingRowMap.set(String(key), rowNumber);

  });



  for (const items of dateGroups.values()) {

    for (const { session, exec } of items) {

      const dateTimeStr = exec.startTime

        ? new Date(exec.startTime).toLocaleString()

        : new Date(session.createdAt).toLocaleString();

      const formattedTitle = formatTestTitle(exec.testScript) || exec.testScript;

      const envStr = `${exec.device || 'Desktop'} / ${exec.browser || 'Chromium'}`;



      const shots = [];

      const pushShot = (pathValue, stage) => {

        if (!pathValue || pathValue === 'N/A') return;

        if (shots.some((s) => s.path === pathValue)) return;

        shots.push({ path: pathValue, stage });

      };



      if (Array.isArray(exec.screenshots)) {

        for (const shot of exec.screenshots) pushShot(shot, 'Application Stage');

      }

      pushShot(exec.screenshotPath, 'Primary / Latest');

      pushShot(exec.visaStatusScreenshot, 'Visa Status Page');

      pushShot(exec.completePartiallyScreenshot, 'Complete Partially Page');

      pushShot(exec.contactUsScreenshot, 'Contact Us');



      for (const shot of shots) {

        // Workbook lives in reports/, screenshots are copied next to it: keep the link relative

        const linkPath = String(shot.path).startsWith('/screenshots/')

          ? '.' + shot.path

          : (String(shot.path).startsWith('screenshots/') ? './' + shot.path : shot.path);

        const fileName = String(shot.path).split('/').pop() || shot.path;

        const stageName = String(fileName).replace(/\.png$/i, '');

        const rowKey = `${exec.id}::${shot.path}`;

        const rowValues = [

          `Run #${session.runNumber}`,

          dateTimeStr,

          `${formattedTitle} (${exec.testScript})`,

          envStr,

          stageName,

          { text: 'View Image', hyperlink: linkPath, tooltip: shot.path },

          shot.path,

          rowKey,

        ];



        const existingRow = existingRowMap.get(rowKey);

        const row = existingRow ? sheet.getRow(existingRow) : sheet.addRow(rowValues);

        if (existingRow) row.values = rowValues;

        else existingRowMap.set(rowKey, row.number);



        row.getCell(5).font = { name: 'Arial', size: 9.5 };

        row.getCell(6).font = { name: 'Arial', size: 9.5, color: { argb: 'FF0284C7' }, underline: true };

        row.getCell(6).alignment = { vertical: 'middle', horizontal: 'center' };

        row.getCell(7).font = { name: 'Arial', size: 9, color: { argb: 'FF64748B' } };

      }

    }

  }

}



function setupUrlVerificationHeaders(worksheet) {

  worksheet.columns = [

    { header: 'Run #', key: 'runNumber', width: 12 },

    { header: 'Date & Time', key: 'dateTime', width: 22 },

    { header: 'Test Script', key: 'testScript', width: 34 },

    { header: 'Environment', key: 'environment', width: 24 },

    { header: 'Stage', key: 'stage', width: 18 },

    { header: 'Page', key: 'page', width: 22 },

    { header: 'Checked URL', key: 'url', width: 55 },

    { header: 'Result', key: 'result', width: 12 },

    { header: 'Details / Error', key: 'details', width: 52 },

    { header: 'Screenshot', key: 'screenshot', width: 20 },

    { header: 'Key', key: 'rowKey', width: 46 },

  ];



  worksheet.getColumn(11).hidden = true;



  const headerRow = worksheet.getRow(1);

  headerRow.height = 28;

  headerRow.eachCell((cell) => {

    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };

    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };

    cell.alignment = { vertical: 'middle', horizontal: 'center' };

  });

}



/**

 * One row per direct-URL check: proves whether /visa-status/ and /complete-partially/

 * really returned the application, or came back as a 404 / never-submitted lookup.

 */

function updateUrlVerificationWorksheet(workbook, dateGroups) {

  let sheet = workbook.getWorksheet('URL Verification');

  if (!sheet) {

    sheet = workbook.addWorksheet('URL Verification');

    setupUrlVerificationHeaders(sheet);

  } else if (sheet.rowCount === 0) {

    setupUrlVerificationHeaders(sheet);

  }



  const existingRowMap = new Map();

  sheet.eachRow((row, rowNumber) => {

    if (rowNumber === 1) return;

    const key = row.getCell(11).value;

    if (key) existingRowMap.set(String(key), rowNumber);

  });



  for (const items of dateGroups.values()) {

    for (const { session, exec } of items) {

      const verifications = Array.isArray(exec.directUrlVerifications) ? exec.directUrlVerifications : [];

      if (verifications.length === 0) continue;



      const dateTimeStr = exec.startTime

        ? new Date(exec.startTime).toLocaleString()

        : new Date(session.createdAt).toLocaleString();

      const formattedTitle = formatTestTitle(exec.testScript) || exec.testScript;

      const envStr = `${exec.device || 'Desktop'} / ${exec.browser || 'Chromium'}`;



      for (const check of verifications) {

        const shot = check.screenshot && check.screenshot !== 'N/A' ? check.screenshot : '';

        let linkPath = '';

        if (shot) {

          linkPath = shot.startsWith('/screenshots/') ? '.' + shot : (shot.startsWith('screenshots/') ? './' + shot : shot);

        }

        const rowKey = `${exec.id}::${check.stage}::${check.url}`;

        const rowValues = [

          `Run #${session.runNumber}`,

          dateTimeStr,

          `${formattedTitle} (${exec.testScript})`,

          envStr,

          check.stage || '—',

          check.slug || '—',

          check.url || '—',

          check.success ? 'PASS' : 'FAIL',
          (check.error || (check.success ? 'Page opened and responded normally' : 'Check failed')) +
            (check.resolvedStagePage
              ? ` [landed on ${check.resolvedStagePage} page${check.resolvedUrl ? ' — ' + check.resolvedUrl : ''}]`
              : ''),

          linkPath ? { text: 'View Image', hyperlink: linkPath, tooltip: shot } : '—',

          rowKey,

        ];



        const existingRow = existingRowMap.get(rowKey);

        const row = existingRow ? sheet.getRow(existingRow) : sheet.addRow(rowValues);

        if (existingRow) row.values = rowValues;

        else existingRowMap.set(rowKey, row.number);



        row.getCell(7).font = { name: 'Arial', size: 9.5, color: { argb: 'FF0284C7' } };

        row.getCell(8).font = { name: 'Arial', size: 9.5, bold: true, color: { argb: check.success ? 'FF16A34A' : 'FFDC2626' } };

        row.getCell(8).alignment = { vertical: 'middle', horizontal: 'center' };

        row.getCell(9).font = { name: 'Arial', size: 9, color: { argb: 'FF64748B' } };

      }

    }

  }

}



function setupUrlHistoryHeaders(worksheet) {

  worksheet.columns = [

    { header: 'Run #', key: 'runNumber', width: 12 },

    { header: 'Date & Time', key: 'dateTime', width: 22 },

    { header: 'Test Script', key: 'testScript', width: 34 },

    { header: 'Environment', key: 'environment', width: 24 },

    { header: 'Step #', key: 'stepNumber', width: 10 },

    { header: 'Step Label / Event', key: 'label', width: 28 },

    { header: 'Captured URL', key: 'url', width: 55 },

    { header: 'Timestamp', key: 'timestamp', width: 22 },

    { header: 'Key', key: 'rowKey', width: 36 },

  ];



  const col9 = worksheet.getColumn(9);

  col9.hidden = true;



  const headerRow = worksheet.getRow(1);

  headerRow.height = 28;

  headerRow.eachCell((cell) => {

    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };

    cell.fill = {

      type: 'pattern',

      pattern: 'solid',

      fgColor: { argb: 'FF312E81' }, // Indigo dark header

    };

    cell.alignment = { vertical: 'middle', horizontal: 'center' };

    cell.border = { bottom: { style: 'medium', color: { argb: 'FF4338CA' } } };

  });

}



/**

 * Workbooks written while the report had a "URL Checks" column must not keep it:

 * clear that column (header and cells) so the sheet matches the current layout.

 */

function removeUrlChecksColumn(worksheet) {

  const headerRow = worksheet.getRow(1);

  // Remove all columns matching these headers, from right to left so positions stay valid

  const targets = ["URL Checks", "Visa Status URL", "Complete Partially URL"].sort().reverse();

  for (const target of targets) {

    let targetColumn = 0;

    for (let c = 1; c <= (headerRow.cellCount || 0); c++) {

      const h = String(headerRow.getCell(c).value || "");

      if (h === target) { targetColumn = c; break; }

    }

    if (!targetColumn) continue;

    worksheet.eachRow((row) => { row.getCell(targetColumn).value = null; });

    worksheet.getColumn(targetColumn).width = 12;

  }

}





function setupWorksheetHeaders(worksheet) {

  worksheet.columns = [

    { header: 'Run #', key: 'runNumber', width: 12 },

    { header: 'Date & Time', key: 'dateTime', width: 22 },

    { header: 'Test Script', key: 'testScript', width: 34 },

    { header: 'Environment', key: 'environment', width: 24 },

    { header: 'Status', key: 'status', width: 14 },

    { header: 'Attempts', key: 'attempts', width: 14 },

    { header: 'Captured URL(s)', key: 'paymentUrl', width: 48 },

    { header: 'Screenshot', key: 'screenshot', width: 16 },

    { header: 'Duration', key: 'duration', width: 12 },

    { header: 'Error Details', key: 'error', width: 45 },

    { header: 'Exec ID', key: 'execId', width: 36 },

    { header: 'Contact Us', key: 'contactUs', width: 26 },

    { header: 'Contact Us Screenshot', key: 'contactUsScreenshot', width: 22 },

  ];



  // Hide Exec ID column (Column 11)

  const col11 = worksheet.getColumn(11);

  col11.hidden = true;



  const headerRow = worksheet.getRow(1);

  headerRow.height = 28;



  headerRow.eachCell((cell) => {

    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };

    cell.fill = {

      type: 'pattern',

      pattern: 'solid',

      fgColor: { argb: 'FF1E293B' }, // Slate dark header

    };

    cell.alignment = { vertical: 'middle', horizontal: 'center' };

    cell.border = {

      bottom: { style: 'medium', color: { argb: 'FF334155' } },

    };

  });

}



function formatDataRow(row, status) {

  row.height = 22;



  row.eachCell({ includeEmpty: true }, (cell, colNumber) => {

    cell.font = cell.font || { name: 'Arial', size: 9.5 };

    cell.alignment = {

      vertical: 'middle',

      horizontal: (colNumber === 1 || colNumber === 5 || colNumber === 6 || (colNumber === 7 && cell.value === '—') || colNumber === 8 || colNumber === 9) ? 'center' : 'left',

    };

    cell.border = {

      bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },

    };



    // Multi-line Test Script wrapText (Col 3)

    if (colNumber === 3 && typeof cell.value === 'string' && cell.value.includes('\n')) {

      cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };

      const lineCount = cell.value.split('\n').length;

      row.height = Math.max(row.height || 22, lineCount * 18);

    }



    // Multi-line captured URLs wrapText (Col 7)

    if (colNumber === 7 && typeof cell.value === 'string' && cell.value.includes('\n')) {

      cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };

      const lineCount = cell.value.split('\n').length;

      row.height = Math.max(row.height || 22, lineCount * 17);

    }



    // Style Status column (Col 5)

    if (colNumber === 5) {

      cell.font = { name: 'Arial', size: 9.5, bold: true };

      if (status === 'PASS' || status === 'RETRY_PASS') {

        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };

        cell.font.color = { argb: 'FF15803D' };

      } else if (status === 'FAIL') {

        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };

        cell.font.color = { argb: 'FFDC2626' };

      } else if (status === 'RUNNING') {

        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };

        cell.font.color = { argb: 'FF1D4ED8' };

      } else {

        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };

        cell.font.color = { argb: 'FF475569' };

      }

    }



    // Style Hyperlinks (Col 7 Payment URL, Col 8 Screenshot, Col 13 Contact Us Shot, Col 14-15 URLs)

    if ((colNumber === 7 || colNumber === 8 || colNumber === 13 || colNumber === 14 || colNumber === 15) && typeof cell.value === 'object' && cell.value !== null && cell.value.hyperlink) {

      cell.font = { name: 'Arial', size: 9.5, color: { argb: 'FF0284C7' }, underline: true };

    }

  });

}



module.exports = {

  updateExcelReportDisk,

  EXCEL_PATH,

};

