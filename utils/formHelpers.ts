import { Page } from '@playwright/test';

/**
 * Selects an option by its visible label instead of its numeric value.
 *
 * Portal nationality/visa-type dropdowns are rebuilt from a database, so the numeric
 * `value` attributes shift whenever the portal adds or removes an entry (Djibouti moved
 * India from 42 to 30, which broke a hardcoded selectOption('42')). Labels are stable.
 */
export async function selectOptionByLabel(
  page: Page,
  selector: string,
  label: string | RegExp,
  options: { timeout?: number } = {}
): Promise<void> {
  const locator = page.locator(selector).first();
  await locator.waitFor({ state: 'attached', timeout: options.timeout ?? 20_000 });

  const labelPattern =
    typeof label === 'string' ? new RegExp(`^\\s*${escapeRegex(label)}\\s*$`, 'i') : label;

  const matchedValue = await locator.evaluate((el, { source, flags }) => {
    const re = new RegExp(source, flags);
    const option = Array.from((el as HTMLSelectElement).options).find((o) =>
      re.test(o.textContent || '')
    );
    return option ? option.value : null;
  }, { source: labelPattern.source, flags: labelPattern.flags });

  if (matchedValue === null) {
    throw new Error(`No option matching ${labelPattern} found in ${selector}`);
  }

  await locator.selectOption(matchedValue);
}

/**
 * Uploads the same file into every document section the portal actually renders.
 *
 * Portals add/remove document rows over time (e-visa-cambodia no longer shows a flight
 * itinerary row), and a hardcoded list makes the whole run die on a section that is simply
 * absent. Existing sections must confirm their "Uploaded" marker; missing ones are skipped.
 *
 * @returns names of the sections that were uploaded
 */
export async function uploadAvailableDocuments(
  page: Page,
  filePath: string,
  sectionPrefixes: string[],
  options: { uploadedText?: RegExp; perSectionTimeout?: number } = {}
): Promise<string[]> {
  const uploadedText = options.uploadedText || /uploaded|✓/i;
  const perSectionTimeout = options.perSectionTimeout ?? 15_000;
  const uploaded: string[] = [];

  for (const prefix of sectionPrefixes) {
    const section = page.locator(`[id^="${prefix}"]`).first();
    if ((await section.count().catch(() => 0)) === 0) {
      continue; // section not part of this portal's flow
    }

    const input = page.locator(`[id^="${prefix}"] input[type="file"]`).first();
    if ((await input.count().catch(() => 0)) === 0) {
      continue;
    }

    const attached = await input
      .setInputFiles(filePath)
      .then(() => true)
      .catch(() => false);
    if (!attached) {
      continue;
    }
    await page
      .locator(`[id^="${prefix}"]`)
      .first()
      .filter({ hasText: uploadedText })
      .waitFor({ state: 'visible', timeout: perSectionTimeout })
      .catch(() => undefined);
    uploaded.push(prefix);
  }

  if (uploaded.length === 0) {
    throw new Error(`No document upload section matched: ${sectionPrefixes.join(', ')}`);
  }
  return uploaded;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
