import { test, expect, capturescreenshot } from '../../utils/baseTest';
import fs from 'fs';
import path from 'path';

// =====================================
// SECTION: Status Check
// =====================================
// Standalone, read-only application status verification for sa-evisa.com.
// It does NOT run the application flow, Contact Us or Watch Page — this spec
// contains only the lookup checks below, so selecting this file in the
// dashboard runs exactly these status verifications.
//
// All order id / passport number / expected status rows live in
// tests/status-verifications.json under portals["sa-evisa"]. Add or edit rows
// there; nothing is hard-coded in this test.

type StatusEntry = {
    orderId: string;
    passportNumber: string;
    expectedStatus: string;
};

type PortalBlock = {
    baseUrl: string;
    lookupUrls: string[];
    entries: StatusEntry[];
};

const ORDER_INPUT_SELECTORS = [
    '#application_id_status',
    '#temporary_application_id',
    '#application_id',
    '#order_id',
    'input[name="application_id_status"]',
    'input[name="temporary_application_id"]',
    'input[name="application_id"]',
    'input[name="order_id"]',
];

const PASSPORT_INPUT_SELECTORS = [
    '#passport_no_status',
    '#passport_no',
    'input[name*="passport" i]',
    'input[id*="passport" i]',
];

const CAPTCHA_INPUT_SELECTORS = [
    '#chk',
    '#captcha',
    '#captcha_2',
    'input[name*="captcha" i]',
    'input[id*="captcha" i]',
];

const SUBMIT_SELECTORS = [
    '#check_status_btn',
    '#check_status',
    '[name="check_status"]',
    '#complete_partially_btn',
    '#complete_partial_btn',
    '[name="complete_partially_filled"]',
    '#complete_btn',
    'button:has-text("Check Status")',
    'button:has-text("Check Visa Status")',
    'button:has-text("Check Application Status")',
    'button:has-text("Track Application")',
    'button:has-text("Complete Partially")',
    'input[type="submit"]',
];

async function firstVisible(root: any, selectors: string[]) {
    for (const selector of selectors) {
        const loc = root.locator(selector).first();
        if (await loc.isVisible({ timeout: 1500 }).catch(() => false)) return loc;
    }
    return null;
}

test.describe('Sa Evisa status verification', () => {
    test.describe.configure({ retries: 0 });

    test('checks each order id + passport number and asserts the status shown on the page', async ({ page, waitForCaptcha }) => {
        test.setTimeout(600_000);

        const dataPath = path.resolve(process.cwd(), 'tests', 'status-verifications.json');
        const raw = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
        const portalBlock: PortalBlock | undefined = raw?.portals?.['sa-evisa'];
        expect(portalBlock, 'No "sa-evisa" block in tests/status-verifications.json').toBeTruthy();

        const block = portalBlock as PortalBlock;
        const baseUrl = block.baseUrl;
        const lookupUrls = Array.isArray(block.lookupUrls) && block.lookupUrls.length > 0
            ? block.lookupUrls
            : ['/visa-status/', '/complete-partially/'];
        const entries = Array.isArray(block.entries) ? block.entries : [];
        expect(entries.length, 'No status verification entries configured').toBeGreaterThan(0);

        // One row at a time: open the lookup page, fill, verify, capture, then the next row.
        for (const entry of entries) {
            for (const lookupPath of lookupUrls) {
                const url = `${baseUrl}${lookupPath}`;
                const tab = await page.context().newPage();
                try {
                    const response = await tab.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
                    expect(response?.status(), `${url} did not load`).toBe(200);
                    try {
                        await tab.waitForLoadState('networkidle', { timeout: 5_000 });
                    } catch {
                        /* the page keeps long-polling */
                    }

                    const orderInput = await firstVisible(tab, ORDER_INPUT_SELECTORS);
                    expect(orderInput, `No order id input on ${url}`).not.toBeNull();
                    await orderInput!.fill(entry.orderId);

                    const passportInput = await firstVisible(tab, PASSPORT_INPUT_SELECTORS);
                    if (passportInput) {
                        await passportInput.fill(entry.passportNumber);
                    }

                    // Start listening before interacting with the captcha field.
                    const captchaPromise = waitForCaptcha(tab).catch(() => '');
                    const captchaInput = await firstVisible(tab, CAPTCHA_INPUT_SELECTORS);
                    if (captchaInput) {
                        const tagName = await captchaInput.evaluate((el: HTMLElement) => el.tagName.toLowerCase()).catch(() => '');
                        const inputType = await captchaInput.evaluate((el: HTMLInputElement) => (el.type || '').toLowerCase()).catch(() => '');
                        if (tagName === 'input' && (inputType === 'checkbox' || inputType === 'radio')) {
                            await captchaInput.check().catch(() => {});
                        } else {
                            const code = await Promise.race([
                                captchaPromise,
                                new Promise<string>((resolve) => setTimeout(() => resolve(''), 7_000)),
                            ]);
                            if (code) await captchaInput.fill(code).catch(() => {});
                        }
                    }

                    const submitBtn = await firstVisible(tab, SUBMIT_SELECTORS);
                    expect(submitBtn, `No status submit control on ${url}`).not.toBeNull();

                    const urlBefore = tab.url();
                    const popupPromise = tab.waitForEvent('popup', { timeout: 10_000 }).catch(() => null);
                    const navPromise = tab
                        .waitForURL((u) => u.toString() !== urlBefore, { timeout: 10_000 })
                        .then(() => 'navigated' as const)
                        .catch(() => 'none' as const);
                    await submitBtn!.click();

                    const outcome = await Promise.race([
                        popupPromise.then((p) => ({ popup: p, navigated: false })),
                        navPromise.then((state) => ({ popup: null as any, navigated: state === 'navigated' })),
                    ]);

                    let captureTarget: any = tab;
                    if (outcome.popup) {
                        captureTarget = outcome.popup;
                        try {
                            await captureTarget.waitForLoadState('domcontentloaded', { timeout: 30_000 });
                        } catch {
                            /* continue */
                        }
                    }
                    try {
                        await captureTarget.waitForLoadState('networkidle', { timeout: 5_000 });
                    } catch {
                        /* continue */
                    }
                    await captureTarget.waitForTimeout(1_500);

                    // Assert the expected status text on the newly loaded result page.
                    await expect(
                        captureTarget.getByText(entry.expectedStatus, { exact: false }),
                        `Order ${entry.orderId} / passport ${entry.passportNumber} on ${lookupPath} did not show "${entry.expectedStatus}"`
                    ).toBeVisible({ timeout: 15_000 });

                    await capturescreenshot(
                        captureTarget,
                        `status-${entry.passportNumber}-${lookupPath.replace(/[^a-z0-9]+/gi, '')}`
                    );

                    if (outcome.popup && !outcome.popup.isClosed()) {
                        await outcome.popup.close().catch(() => {});
                    }
                } finally {
                    if (!tab.isClosed()) await tab.close().catch(() => {});
                }
            }
        }
    });
});
