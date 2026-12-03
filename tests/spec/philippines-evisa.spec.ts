import { test, expect } from '../../utils/baseTest';

// Watch-page spec: this portal has no application flow built yet, so the only
// section here is the video watch page (same shared helper as the other specs).
// 
// // =====================================
// // SECTION: Watch Page
// // =====================================
// // Opens the portal's video "watch page" and posts one comment through the page's
// // own widget (name + email + the shared common message), then asserts the portal
// // accepted it. Same shape as the Contact Us block above; email is always
// // dm443790@gmail.com and the message is the shared WATCH_PAGE_MESSAGE.
// // Run alone with: npx playwright test philippines-evisa --grep "Watch Page"
// test.describe('Watch Page', () => {
//   test.describe.configure({ retries: 0 });
// 
//   test('posts one comment on the video watch page', async ({ page }) => {
//     const { submitWatchPageComment } = await import('../../utils/watchPage');
//     const result = await submitWatchPageComment(page, 'philippines-evisa');
//     expect(result.status, result.reason || 'Philippines E-Visa watch page comment failed').toBe('PASS');
//   });
// });
