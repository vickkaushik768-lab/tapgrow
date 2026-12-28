const { chromium } = require('playwright');

const OUT = '/downloads/tapgrow-capture';
const BASE = process.env.BASE || 'http://localhost:8787';
const SLUG = process.env.SLUG;

async function login(page) {
  if (!process.env.TG_ADMIN_EMAIL || !process.env.TG_ADMIN_PASSWORD) {
    console.error('Set TG_ADMIN_EMAIL and TG_ADMIN_PASSWORD: this script signs in and holds no credentials of its own.');
    process.exit(1);
  }
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.getByLabel('Email').fill(process.env.TG_ADMIN_EMAIL);
  await page.locator('input[type=password]').fill(process.env.TG_ADMIN_PASSWORD);
  await page.getByRole('button', { name: /Sign in/i }).click();
  await page.waitForTimeout(2000);
}

async function openCard(page) {
  await page.getByRole('button', { name: /Get offers from/i }).click();
  await page.waitForTimeout(400);
}

(async () => {
  const browser = await chromium.launch();
  const errors = [];

  // ---- phone viewport: the customer page ----
  const phone = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await phone.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

  await page.goto(`${BASE}/b/${SLUG}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/01-page-phone.png` });
  await page.screenshot({ path: `${OUT}/02-page-phone-full.png`, fullPage: true });

  const hours = page.getByRole('button', { name: /Opening hours/i });
  if (await hours.count()) {
    await hours.click();
    await page.waitForTimeout(300);
  }
  await page.screenshot({ path: `${OUT}/03-hours-open.png`, fullPage: true });

  // Customer one: ticks WhatsApp only.
  await openCard(page);
  await page.screenshot({ path: `${OUT}/04-form-open.png`, fullPage: true });
  await page.getByLabel('Your name').fill('Asha Devi');
  await page.getByLabel('Mobile number').fill('98765 43210');
  await page.getByLabel('Birth day').selectOption('6');
  await page.getByLabel('Birth month').selectOption('6');
  await page.getByRole('checkbox').nth(0).check();
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${OUT}/05-form-filled.png`, fullPage: true });
  await page.getByRole('button', { name: /Save my details/i }).click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/06-saved.png`, fullPage: true });

  // Customer two: no ticks, then asks to be removed.
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  await openCard(page);
  await page.getByLabel('Your name').fill('Ravi Kumar');
  await page.getByLabel('Mobile number').fill('98765 43211');
  await page.getByRole('button', { name: /Save my details/i }).click();
  await page.waitForTimeout(1200);

  await page.getByRole('button', { name: /remove my details/i }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/07-removal-form.png`, fullPage: true });
  await page.getByRole('button', { name: /Ask to be removed/i }).click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/08-removed.png`, fullPage: true });
  await phone.close();

  // ---- desktop viewport: the admin list ----
  const desk = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const admin = await desk.newPage();
  admin.on('pageerror', (e) => errors.push(`admin pageerror: ${e.message}`));
  await login(admin);
  await admin.goto(`${BASE}/admin/customers`, { waitUntil: 'networkidle' });
  await admin.waitForTimeout(800);
  await admin.screenshot({ path: `${OUT}/09-admin-customers.png`, fullPage: true });

  // ---- narrow admin viewport ----
  const narrow = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const small = await narrow.newPage();
  await login(small);
  await small.goto(`${BASE}/admin/customers`, { waitUntil: 'networkidle' });
  await small.waitForTimeout(800);
  await small.screenshot({ path: `${OUT}/10-admin-customers-phone.png`, fullPage: true });

  await browser.close();
  console.log(JSON.stringify({ ok: true, errors }, null, 2));
})().catch((err) => {
  console.error('FAILED', err.message);
  process.exit(1);
});
