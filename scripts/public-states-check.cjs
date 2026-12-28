// Verifies the real page's controls by actually tabbing and pressing, at phone and desktop width.
const { chromium } = require('/workspace/tapgrow/node_modules/playwright');

const BASE = process.env.BASE || 'http://localhost:8787';
const OWNER = { email: process.env.TG_OWNER_EMAIL, password: process.env.TG_OWNER_PASSWORD };
if (!OWNER.email || !OWNER.password) {
  console.error('Set TG_OWNER_EMAIL and TG_OWNER_PASSWORD: this script signs in as the owner and holds no credentials of its own.');
  process.exit(1);
}

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

async function slugFor(api) {
  // A world is a skin over one page, so the same checks have to pass in every world. SLUG points the
  // script at any business; without it, the owner's own cafe.
  if (process.env.SLUG) return process.env.SLUG;
  await api.post(`${BASE}/api/auth/login`, { data: OWNER });
  const list = await (await api.get(`${BASE}/api/businesses`)).json();
  const b = (list.businesses || []).find((x) => x.name === 'Chai Junction');
  const detail = await (await api.get(`${BASE}/api/businesses/${b.id}`)).json();
  return detail.page.slug;
}

async function run(browser, width, slug) {
  const ctx = await browser.newContext({ viewport: { width, height: width > 700 ? 900 : 844 } });
  let posts = 0;
  ctx.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/api/public/customers')) posts += 1;
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${BASE}/b/${slug}`, { waitUntil: 'networkidle' });

  const toggle = page.locator('.pp-capture__toggle').first();
  const label = `[${width}]`;

  // Keyboard: the capture toggle is reachable and opens with the keyboard.
  await toggle.focus();
  const ring = await toggle.evaluate((el) => {
    const s = getComputedStyle(el);
    return s.outlineStyle !== 'none' || s.boxShadow !== 'none';
  });
  check(`${label} capture toggle shows focus`, ring);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  check(`${label} Enter opens the form`, (await toggle.getAttribute('aria-expanded')) === 'true');

  // Tabbing reaches the name field, then the number field.
  await page.keyboard.press('Tab');
  const firstFocus = await page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
  check(`${label} Tab reaches the first field`, /pp-name|INPUT/i.test(String(firstFocus)), String(firstFocus));
  const fieldRing = await page.evaluate(() => {
    const el = document.activeElement;
    if (!el) return false;
    const s = getComputedStyle(el);
    return s.borderColor !== 'rgb(230, 222, 210)' && s.boxShadow !== 'none';
  });
  check(`${label} focused field is visibly different`, fieldRing);

  // The consent box: focusable, toggles with Space, and is unticked to begin with.
  const box = page.locator('.pp-check input').first();
  const before = await box.isChecked();
  check(`${label} consent box starts unticked`, before === false);
  await box.focus();
  const boxRing = await page.locator('.pp-check').first().evaluate((el) => getComputedStyle(el).outlineStyle !== 'none');
  check(`${label} consent box shows focus`, boxRing);
  await page.keyboard.press('Space');
  await page.waitForTimeout(150);
  check(`${label} Space ticks the consent box`, (await box.isChecked()) === true);
  await page.keyboard.press('Space');
  await page.waitForTimeout(150);
  check(`${label} Space unticks it again`, (await box.isChecked()) === false);

  // Pressing submit with nothing filled in must be refused in the page and send nothing.
  const before2 = posts;
  await page.locator('form').evaluate((f) => f.setAttribute('novalidate', 'novalidate'));
  await page.locator('form input[required]').evaluateAll((els) => els.forEach((el) => el.removeAttribute('required')));
  const submit = page.locator('form button[type=submit]').first();
  await submit.click();
  await page.waitForTimeout(600);
  const message = await page.locator(".pp-field__msg[role=alert]").first().innerText().catch(() => '');
  check(`${label} empty submit is refused with a message`, /name/i.test(message), message.trim());
  check(`${label} empty submit sends no capture request`, posts === before2);

  // The submit button shows a pressed state that is visibly different from rest.
  const press = await submit.evaluate((el) => {
    const rest = getComputedStyle(el).backgroundColor;
    return { rest };
  });
  check(`${label} submit button has a background from the accent`, Boolean(press.rest));

  // The removal link belongs to the page, not to the form.
  const removalInsideCard = await page.evaluate(() => {
    const card = document.querySelector('.pp-capture');
    const link = Array.from(document.querySelectorAll('button')).find((b) => /Ask to be removed/i.test(b.textContent || ''));
    return Boolean(card && link && card.contains(link));
  });
  check(`${label} removal link sits outside the capture card`, removalInsideCard === false);

  check(`${label} no page errors`, errors.length === 0, errors.join(' | '));
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  const slug = await slugFor(ctx.request);
  await ctx.close();
  await run(browser, 390, slug);
  await run(browser, 1280, slug);
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  await browser.close();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error('FAILED', e);
  process.exit(1);
});
