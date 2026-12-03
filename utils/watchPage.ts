/**
 * watchPage.ts
 *
 * Verifies the "Watch Page" (video page) comment form on each portal.
 * Same shape as utils/contactUs.ts: one config per spec, one common message,
 * `dm443790@gmail.com` as the email, a screenshot of the outcome.
 *
 * Every one of these portals renders the same comment widget with a per-site
 * prefix, e.g.
 *   armenia    form#videoCommentForm            #author  #email  #comment_act
 *   kuwait     form#videoCommentForm            #author  #email  #comment_act  #video_submit_btn
 *   japan      form#ja_videoCommentForm         #author  #email  #comment_act
 *   congo      form#skyflow_videoCommentForm    #skyflow_author #skyflow_email #skyflow_comment_act
 *   philippines form#playhubVideoCommentForm    #playhubAuthor #playhubEmail #playhubCommentAct
 * so the fields are resolved by suffix inside whichever form carries
 * "videoCommentForm" in its id, instead of listing every id by hand.
 *
 * The post goes to /ajax/video_cmt.php (or /ajax/ajx_api-save-feedback style
 * endpoints on some builds) and answers JSON `{ status: 'success' }`, so the
 * response is the primary evidence; a visible inline success node or the
 * comment text appearing in the list are accepted as fallbacks.
 */

import { Page, Locator, Response } from '@playwright/test';
import { captureScreenshot } from './screenshot';

export const WATCH_PAGE_EMAIL = 'dm443790@gmail.com';
export const WATCH_PAGE_NAME = 'Rupesh Kumar';

/** One message for every website, kept neutral and non-promotional. */
export const WATCH_PAGE_MESSAGE =
  'Great video - very clear and practical overview. The step-by-step guidance was genuinely useful for planning my trip. Thanks for sharing.';

export interface WatchPageResult {
  status: 'PASS' | 'FAIL';
  screenshotPath: string | null;
  reason?: string;
  evidence?: string;
}

export interface WatchPageSite {
  specKey: string;
  name: string;
  url: string;
}

export const WATCH_PAGES: WatchPageSite[] = [
  {
    specKey: 'visa-armenia',
    name: 'Armenia E-Visa',
    url: 'https://visa-armenia.info/video/top-5-mesmerising-experiences-in-armenia-with-armenia-evisa-in-2025/',
  },
  {
    specKey: 'kuwait-evisa',
    name: 'Kuwait e-Visa',
    url: 'https://kuwait-evisa.info/video/is-kuwait-safe-for-travelers-11-things-you-should-know/',
  },
  {
    specKey: 'japan-e-visa',
    name: 'Japan E-Visa',
    url: 'https://japan-e-visa.info/video/3-simple-steps-to-obtain-your-japan-evisa/',
  },
  {
    specKey: 'saudi-arabia-evisa',
    name: 'Saudi Arabia ETA',
    url: 'https://saudi-arabia-eta.it.com/video/essential-tips-for-visiting-saudi-arabia/',
  },
  {
    specKey: 'botswana-evisa',
    name: 'Botswana e-Visa',
    url: 'https://evisa-botswana.com/video/botswana-tourist-evisa/',
  },
  {
    specKey: 'evisa-egypt',
    name: 'Egypt ETA',
    url: 'https://eta-egypt.info/video/top-10-must-visit-destinations-in-egypt/',
  },
  {
    specKey: 'azerbaijan-visa',
    name: 'Azerbaijan E-Visa',
    url: 'https://azerbaijan-visa.info/video/discover-azerbaijan-top-places-culture/',
  },
  {
    specKey: 'cameroon-evisa',
    name: 'Cameroon E-Visa',
    url: 'https://visit-cameroon.info/video/discover-cameroon-top-places-safety-traditions/',
  },
  {
    specKey: 'philippines-evisa',
    name: 'Philippines E-Visa',
    url: 'https://visa-philippines.info/video/philippines-to-offer-digital-nomad-visas-for-foreign-workers/',
  },
  {
    specKey: 'moroccan-visa',
    name: 'Morocco E-Visa',
    url: 'https://moroccan-visa.com/video/top-10-must-visit-places-in-morocco/',
  },
  {
    specKey: 'mozambique-evisa',
    name: 'Mozambique E-Visa',
    url: 'https://mozambique-evisa.com/video/mozambiques-spectacular-attractions/',
  },
  {
    specKey: 'congo-evisa',
    name: 'Congo E-Visa',
    url: 'https://congo-evisa.com/video/15-best-places-to-visit-in-congo/',
  },
  {
    specKey: 'seychelles-evisa',
    name: 'Seychelles E-Visa',
    url: 'https://seychelles-evisa.com/video/understanding-authorized-entry-points/',
  },
  {
    specKey: 'albania-evisa',
    name: 'Albania E-Visa',
    url: 'https://albania-evisa.org/video/types-of-albania-e-visa/',
  },
];

const FORM_SELECTOR = 'form[id*="videoCommentForm" i]';
const COMMENT_RESPONSE = /video_cmt|video_feedback|save-feedback|save_feedback/i;
const SUCCESS_NODE =
  '[id*="inline_comment_success" i], [class*="comment-success" i], [class*="comment"][class*="success" i], .alert-success';

function fieldIn(form: Locator, selectors: string): Locator {
  return form.locator(selectors).first();
}

/** Read the JSON body of the comment POST without throwing. */
async function readJson(response: Response): Promise<any> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export async function submitWatchPageComment(page: Page, specKey: string): Promise<WatchPageResult> {
  const key = specKey.toLowerCase();
  const site = WATCH_PAGES.find((s) => s.specKey.toLowerCase() === key);
  if (!site) {
    return { status: 'FAIL', screenshotPath: null, reason: `No watch-page config for "${specKey}".` };
  }

  let shot: string | null = null;
  try {
    await page.goto(site.url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForTimeout(1500);

    const form = page.locator(FORM_SELECTOR).first();
    await form.waitFor({ state: 'attached', timeout: 20_000 });
    await form.scrollIntoViewIfNeeded().catch(() => {});

    const author = fieldIn(form, 'input[id$="author" i], input[name="author"]');
    const email = fieldIn(form, 'input[id$="email" i], input[name="email"]');
    const comment = fieldIn(form, 'textarea[id$="comment_act" i], textarea[id$="commentact" i], textarea');
    // The comment button lives OUTSIDE the form (div.form-submit), is type="button"
    // and is per-site prefixed: #video_submit_btn, #playhub_video_submit_btn,
    // #stream_video_submit_btn ... The in-form `#customerSubmit` is the newsletter
    // modal and must never be clicked here.
    const submit = page.locator('[id$="video_submit_btn" i], [id$="videoSubmitBtn" i]').first();

    await author.fill(WATCH_PAGE_NAME, { timeout: 15_000 });
    await email.fill(WATCH_PAGE_EMAIL, { timeout: 15_000 });
    // Typed, not filled: these widgets enable #video_submit_btn on keyup/input.
    await comment.click({ timeout: 15_000 });
    await comment.pressSequentially(WATCH_PAGE_MESSAGE, { timeout: 30_000 });

    // The widget posts through fetch(); the JSON reply is the strongest evidence.
    const responsePromise = page
      .waitForResponse((r) => COMMENT_RESPONSE.test(r.url()) && r.request().method() === 'POST', { timeout: 30_000 })
      .catch(() => null);

    await submit.click({ timeout: 15_000 });
    console.log(`[watch] ${key}: submitted comment as ${WATCH_PAGE_EMAIL}`);

    const response = await responsePromise;
    let evidence = '';

    if (response) {
      const ok = response.ok();
      const json = await readJson(response);
      console.log(`[watch] ${key}: POST ${response.status()} -> ${JSON.stringify(json)?.slice(0, 200)}`);
      const state = json ? String(json.status ?? json.result ?? '').toLowerCase() : '';
      if (ok && json && (state === 'success' || json.success === true)) {
        evidence = `POST ${new URL(response.url()).pathname} -> ${response.status()} status=${json.status ?? 'success'}${
          json.comment_id ? ` (comment_id ${json.comment_id})` : ''
        }`;
      } else if (json) {
        console.log(`[watch] ${key}: portal answered non-success: ${JSON.stringify(json).slice(0, 200)}`);
      }
    }

    if (!evidence) {
      const successNode = page.locator(SUCCESS_NODE).first();
      const nodeVisible = await successNode
        .waitFor({ state: 'visible', timeout: 15_000 })
        .then(() => true)
        .catch(() => false);
      if (nodeVisible) {
        const text = ((await successNode.innerText().catch(() => '')) || '').trim();
        evidence = `inline success node visible${text ? `: ${text.slice(0, 80)}` : ''}`;
      }
    }

    if (!evidence) {
      // Last resort: the submitted text showing up in the comment list.
      const seen = await page
        .getByText(WATCH_PAGE_MESSAGE.slice(0, 40), { exact: false })
        .first()
        .isVisible({ timeout: 10_000 })
        .catch(() => false);
      if (seen) evidence = 'submitted comment text is visible in the list';
    }

    shot = await captureScreenshot(page, `watch-page-${key}${evidence ? '-success' : '-result'}`).catch(() => null);

    if (!evidence) {
      const errText = (
        (await page
          .locator('form[id*="videoCommentForm" i] ~ * .err, form[id*="videoCommentForm" i] .err, [id$="CmtErr" i], [id$="_err"]')
          .allInnerTexts()
          .catch(() => [])) || []
      )
        .map((t) => t.trim())
        .filter(Boolean)
        .join(' | ');
      return {
        status: 'FAIL',
        screenshotPath: shot,
        reason: `Comment was submitted on ${site.url} but no success confirmation appeared (no success JSON, no inline success, no comment in the list).${
          errText ? ` Visible form errors: ${errText.slice(0, 200)}` : ''
        }`,
      };
    }

    return { status: 'PASS', screenshotPath: shot, evidence };
  } catch (err: any) {
    shot = await captureScreenshot(page, `watch-page-${key}-result`).catch(() => null);
    return { status: 'FAIL', screenshotPath: shot, reason: err?.message || 'Watch page submission failed.' };
  }
}
