const { chromium } = require('playwright');

const BASE = process.env.BASE || 'http://localhost:8787';
const SLUG = process.env.SLUG || 'chai-junction';

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}/b/${SLUG}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);

  const thumb = page.getByRole('button', { name: /Open menu photo 1 of/i });
  await thumb.click();
  await page.waitForTimeout(400);

  const result = { errors };

  // The dialog exists, is labelled, and holds focus.
  result.dialogLabel = await page.getByRole('dialog').getAttribute('aria-label');
  result.focusOnOpen = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));

  // Focus trap: tab a few times and confirm focus never leaves the dialog.
  let escaped = false;
  for (let i = 0; i < 6; i += 1) {
    await page.keyboard.press('Tab');
    const inside = await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'));
    if (!inside) escaped = true;
  }
  result.focusStayedInside = !escaped;

  // Swipe left with a pointer drag (the same handler a thumb uses), then right.
  const box = await page.getByRole('dialog').boundingBox();
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width - 60, y);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, y, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  result.afterSwipeLeft = await page.getByRole('dialog').getAttribute('aria-label');

  await page.screenshot({ path: '/downloads/tapgrow-capture/17-viewer-second-page.png' });

  await page.mouse.move(box.x + 60, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 60, y, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  result.afterSwipeRight = await page.getByRole('dialog').getAttribute('aria-label');

  // A mostly vertical drag must not change the page.
  await page.mouse.move(box.x + box.width / 2, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 20, box.y + 420, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  result.afterVerticalDrag = await page.getByRole('dialog').getAttribute('aria-label');

  // Escape closes it and focus returns to the thumbnail.
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  result.dialogAfterEscape = await page.getByRole('dialog').count();
  result.focusAfterClose = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));

  // Previous and Next still work for anyone who does not swipe.
  await thumb.click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: /^Next$/ }).click();
  await page.waitForTimeout(300);
  result.afterNextButton = await page.getByRole('dialog').getAttribute('aria-label');
  await page.getByRole('button', { name: /^Previous$/ }).click();
  await page.waitForTimeout(300);
  result.afterPreviousButton = await page.getByRole('dialog').getAttribute('aria-label');
  await page.getByRole('button', { name: /Close menu photo/i }).click();
  await page.waitForTimeout(300);
  result.dialogAfterCloseButton = await page.getByRole('dialog').count();

  console.log(JSON.stringify(result, null, 2));
  await browser.close();
})().catch((err) => {
  console.error('FAILED', err.message);
  process.exit(1);
});
