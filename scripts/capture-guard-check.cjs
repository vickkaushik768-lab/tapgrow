// Re-checks bf2a036's four behaviours in a real browser, with the capture offer live on the page.
// Nothing here is mocked: it drives the built app the way a customer on a phone does.
const { chromium } = require('playwright');

const BASE = process.env.BASE || 'http://localhost:8787';
const SLUG = process.env.SLUG || 'chai-junction';

const results = [];
function check(name, pass, detail = '') {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });

  // Count the capture requests that actually leave the browser.
  let captures = 0;
  context.on('request', (req) => {
    if (req.method() === 'POST' && req.url().endsWith('/api/public/customers')) captures += 1;
  });
  // Record external navigations so the Maps and destination links can be checked.
  const external = [];
  context.on('request', (req) => {
    const url = req.url();
    if (!url.startsWith(BASE) && /^https?:/.test(url)) external.push(url);
  });

  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto(`${BASE}/b/${SLUG}`, { waitUntil: 'networkidle' });

  // The offer is on the page, above the form.
  const headline = page.getByText(/% off your next order/).first();
  check('offer headline is on the public card', await headline.isVisible());

  // ---- 1. an empty submit is refused in the page, with no request sent ----
  await headline.click();
  await page.waitForTimeout(400);
  const before = captures;
  // Native validation would stop this before the app sees it. A WebView can skip that check, which
  // is exactly the case bf2a036 fixed, so take the browser's own validation out of the way.
  await page.locator('form').evaluate((form) => form.setAttribute('novalidate', 'novalidate'));
  await page.locator('form input[required]').evaluateAll((els) => els.forEach((el) => el.removeAttribute('required')));
  await page.getByRole('button', { name: 'Save my details' }).click();
  await page.waitForTimeout(600);
  let errorText = await page.locator('form .text-danger').first().innerText().catch(() => '');
  check('empty submit is refused in the page', /name/i.test(errorText), errorText.trim());
  check('empty submit sends no capture request', captures === before, `${captures} requests`);

  // ---- 2. a five-digit number is refused, with no request sent ----
  await page.getByLabel('Your name').fill('Asha Devi');
  await page.getByLabel('Mobile number').fill('98765');
  const beforeShort = captures;
  await page.getByRole('button', { name: 'Save my details' }).click();
  await page.waitForTimeout(600);
  errorText = await page.locator('form .text-danger').first().innerText().catch(() => '');
  check('short number is refused in the page', /10-digit/.test(errorText), errorText.trim());
  check('short number sends no capture request', captures === beforeShort, `${captures} requests`);

  // ---- 3. both boxes are unticked on every fresh open ----
  const boxes = page.getByRole('checkbox');
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await page.getByText('25% off your next order').first().click(); // close
  await page.waitForTimeout(300);
  await page.getByText('25% off your next order').first().click(); // open again
  await page.waitForTimeout(400);
  const reopened = await page.getByRole('checkbox').evaluateAll((els) => els.map((el) => el.checked));
  check('a fresh open has both boxes unticked', reopened.length === 2 && reopened.every((v) => v === false), JSON.stringify(reopened));
  const fieldsCleared = await page.getByLabel('Your name').inputValue();
  check('a fresh open has empty fields', fieldsCleared === '', `name="${fieldsCleared}"`);

  // ---- 4. a real capture works, shows the code, and the tick does not survive the save ----
  await page.getByLabel('Your name').fill('Asha Devi');
  await page.getByLabel('Mobile number').fill('98765 43210');
  await page.getByRole('checkbox').nth(0).check();
  await page.getByRole('button', { name: 'Save my details' }).click();
  await page.waitForTimeout(1500);
  check('a valid capture is accepted', captures === beforeShort + 1, `${captures} requests`);
  const code = await page.locator('.font-mono.text-2xl').first().innerText().catch(() => '');
  check('the thank-you shows a code', /^[A-Z0-9]{6}$/.test(code.trim()), code.trim());
  check('the code is 6 characters from the safe alphabet', /^[ACDEFGHJKLMNPQRTUVWXY34679]{6}$/.test(code.trim()));

  // Come back to the page and open the form again: the tick from the saved visit must be gone.
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  const cardToggle = page.locator('button[aria-expanded]').first();
  await cardToggle.click();
  await page.waitForTimeout(400);
  const afterSave = await page.getByRole('checkbox').evaluateAll((els) => els.map((el) => el.checked));
  check('the tick does not survive a save', afterSave.length === 2 && afterSave.every((v) => v === false), JSON.stringify(afterSave));

  // ---- 5. the outside links leave the page ----
  if ((await cardToggle.getAttribute('aria-expanded')) === 'true') {
    await cardToggle.click();
    await page.waitForTimeout(300);
  }

  const popups = [];
  context.on('page', (p) => popups.push(p));

  const mapsLink = page.getByRole('link', { name: /Open in Google Maps/i });
  if (await mapsLink.count()) {
    const [popup] = await Promise.all([
      context.waitForEvent('page', { timeout: 5000 }).catch(() => null),
      mapsLink.click(),
    ]);
    check('Maps opens outside the page', Boolean(popup) || external.some((u) => /google\.com\/maps|maps\.google/.test(u)),
      popup ? popup.url() : external.slice(-1)[0] || 'no navigation');
    if (popup) await popup.close();
  } else {
    check('Maps link is present', false, 'no address on this business');
  }

  for (const [label, pattern] of [
    ['WhatsApp', /wa\.me|whatsapp/],
    ['Review', /google\./],
    ['Instagram', /instagram/],
  ]) {
    const link = page.getByRole('button', { name: new RegExp(label, 'i') }).or(page.getByRole('link', { name: new RegExp(label, 'i') })).first();
    if (!(await link.count())) {
      check(`${label} link is present`, false, 'not rendered for this business');
      continue;
    }
    const seen = external.length;
    const [popup] = await Promise.all([
      context.waitForEvent('page', { timeout: 5000 }).catch(() => null),
      link.click(),
    ]);
    await page.waitForTimeout(400);
    const target = popup ? popup.url() : external.slice(seen).find((u) => pattern.test(u)) || '';
    check(`${label} opens outside the page`, Boolean(target) && pattern.test(target), target || 'no navigation');
    if (popup) await popup.close();
  }

  check('no page errors', errors.length === 0, errors.join(' | '));
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  await browser.close();
  process.exit(failed.length ? 1 : 0);
})().catch((err) => {
  console.error('FAILED', err);
  process.exit(1);
});
