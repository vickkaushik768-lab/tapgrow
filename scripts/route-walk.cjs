// Walks every route after the code split: a lazy boundary that throws on a cold route is a worse
// bug than a slow page, so each one is opened fresh and checked for its own content and for errors.
const { chromium } = require('playwright');

const BASE = process.env.BASE || 'http://localhost:8787';
const OWNER = { email: process.env.TG_OWNER_EMAIL, password: process.env.TG_OWNER_PASSWORD };
if (!OWNER.email || !OWNER.password) {
  console.error('Set TG_OWNER_EMAIL and TG_OWNER_PASSWORD: this script signs in as the owner and holds no credentials of its own.');
  process.exit(1);
}
const ADMIN = { email: process.env.TG_ADMIN_EMAIL, password: process.env.TG_ADMIN_PASSWORD };
if (!ADMIN.email || !ADMIN.password) {
  console.error('Set TG_ADMIN_EMAIL and TG_ADMIN_PASSWORD: this script signs in as the administrator and holds no credentials of its own.');
  process.exit(1);
}


const results = [];
function check(name, pass, detail = '') {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

async function signIn(context, who) {
  const page = await context.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.getByLabel('Email').fill(who.email);
  await page.locator('input[type=password]').fill(who.password);
  await page.getByRole('button', { name: /Sign in/i }).click();
  await page.waitForTimeout(1800);
  return page;
}

(async () => {
  const browser = await chromium.launch();

  // ---- signed out: the public routes ----
  const anon = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const anonErrors = [];
  const anonPage = await anon.newPage();
  anonPage.on('pageerror', (e) => anonErrors.push(String(e)));
  for (const [path, text] of [
    ['/', 'TapGrow'],
    ['/pricing', 'Pricing'],
    ['/how-it-works', 'How it works'],
    ['/features', 'Features'],
    ['/contact', 'Contact'],
    ['/legal/privacy', 'Privacy'],
    ['/legal/terms', 'Terms'],
    ['/legal/refund', 'Refund'],
    ['/login', 'Sign in'],
    ['/register', 'Create'],
    ['/forgot-password', 'Reset'],
    ['/b/chai-junction', 'Chai Junction'],
    ['/demo', 'Royal Cafe'],
    ['/qr-not-found', 'QR'],
  ]) {
    await anonPage.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
    await anonPage.waitForTimeout(500);
    const body = await anonPage.locator('body').innerText();
    check(`public route ${path} loads`, body.toLowerCase().includes(String(text).toLowerCase()), body.slice(0, 60).replace(/\n/g, ' '));
  }
  check('no page errors signed out', anonErrors.length === 0, anonErrors.join(' | '));

  // ---- the owner's dashboard ----
  const ownerCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const owner = await signIn(ownerCtx, OWNER);
  const ownerErrors = [];
  const ownerHeadings = [];
  owner.on('pageerror', (e) => ownerErrors.push(String(e)));
  for (const [path, text] of [
    ['/app', 'Overview'],
    ['/app/qr', 'QR'],
    ['/app/page', 'What customers see'],
    ['/app/details', 'Business'],
    ['/app/analytics', 'Analytics'],
    ['/app/subscription', 'Subscription'],
    ['/app/card', 'card'],
    ['/app/settings', 'Settings'],
    ['/app/help', 'Help'],
    ['/app/feedback', 'Feedback'],
    ['/app/customers', 'People who left their number'],
  ]) {
    await owner.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
    await owner.waitForTimeout(900);
    const body = await owner.locator('body').innerText();
    const heading = (await owner.locator('h1').first().innerText().catch(() => '')).trim();
    // The sidebar carries every label, so the heading is what proves this route rendered its own page.
    check(`owner route ${path} loads`, heading.length > 0 && !/something went wrong|could not load/i.test(body), `h1="${heading}"`);
    ownerHeadings.push([path, heading]);
  }

  // The menu upload still works after the split: the file input is the WebView-safe one.
  await owner.goto(`${BASE}/app/page`, { waitUntil: 'networkidle' });
  await owner.waitForTimeout(1200);
  const fileInputs = await owner.locator('input[type=file]').count();
  check('menu upload input is present on My digital page', fileInputs > 0, `${fileInputs} inputs`);
  const offerVisible = await owner.getByText('Discount for leaving a number').isVisible().catch(() => false);
  check('the offer card still renders on My digital page', offerVisible);
  const ownerDistinct = new Set(ownerHeadings.map(([, h]) => h));
  check('every owner route has its own heading', ownerDistinct.size === ownerHeadings.length, ownerHeadings.map(([p, h]) => `${p}=${h}`).join(' | '));
  check('no page errors for the owner', ownerErrors.length === 0, ownerErrors.join(' | '));

  // ---- the admin ----
  const adminCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const admin = await signIn(adminCtx, ADMIN);
  const adminErrors = [];
  const adminHeadings = [];
  admin.on('pageerror', (e) => adminErrors.push(String(e)));
  for (const [path, text] of [
    ['/admin', 'Overview'],
    ['/admin/businesses', 'Business'],
    ['/admin/customers', 'Customer'],
    ['/admin/payments', 'Payment'],
    ['/admin/orders', 'Order'],
    ['/admin/users', 'User'],
    ['/admin/tickets', 'Ticket'],
    ['/admin/feedback', 'Feedback'],
    ['/admin/audit', 'Audit'],
    ['/admin/settings', 'Settings'],
  ]) {
    await admin.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
    await admin.waitForTimeout(900);
    const body = await admin.locator('body').innerText();
    const heading = (await admin.locator('h1').first().innerText().catch(() => '')).trim();
    check(`admin route ${path} loads`, heading.length > 0 && !/something went wrong|could not load/i.test(body), `h1="${heading}"`);
    adminHeadings.push([path, heading]);
  }
  const adminDistinct = new Set(adminHeadings.map(([, h]) => h));
  check('every admin route has its own heading', adminDistinct.size === adminHeadings.length, adminHeadings.map(([p, h]) => `${p}=${h}`).join(' | '));
  check('no page errors for the admin', adminErrors.length === 0, adminErrors.join(' | '));

  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} route checks passed`);
  await browser.close();
  process.exit(failed.length ? 1 : 0);
})().catch((err) => {
  console.error('FAILED', err);
  process.exit(1);
});
