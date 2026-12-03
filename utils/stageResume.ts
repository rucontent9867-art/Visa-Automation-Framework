/**
 * Resuming a flow mid-way without creating another application.
 *
 * Once an application has an Order ID, every later stage is addressable by URL:
 *
 *   https://kenya-eta.info/document-upload2/<orderId>/
 *   https://kenya-eta.info/visa-payment/<orderId>/
 *
 * If a script fails on the document page or the payment page, re-open that URL with the
 * Order ID it already captured and carry on with the remaining checkpoints and lookups.
 * Never re-apply just because a stage broke — an application is a limited resource.
 */

import { Page } from '@playwright/test';
import { captureScreenshot } from './screenshot';

export type ResumeStage = 'preview' | 'document-upload' | 'payment';

/** Fill an order ID into a stage-URL template, e.g. '/document-upload2/{orderId}/'. */
export function stageUrl(portal: string, template: string, orderId: string): string {
    return `${portal}${template.replace('{orderId}', orderId)}`;
}

/**
 * Land on a stage URL and settle, so the script can continue from there.
 * Returns the URL actually landed on.
 */
export async function resumeAt(
    page: Page,
    url: string,
    stage: ResumeStage,
    screenshotLabel: string = stage
): Promise<string> {
    await page.goto(url);
    try {
        await page.waitForLoadState('networkidle', { timeout: 15000 });
    } catch {
        console.log('[resume] Network never went idle, continuing anyway');
    }
    await page.waitForTimeout(1000);
    await captureScreenshot(page, `resume-${screenshotLabel}`);
    console.log(`[resume] continued at ${stage} stage: ${page.url()}`);
    return page.url();
}
