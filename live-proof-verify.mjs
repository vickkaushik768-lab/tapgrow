import { chromium, devices } from 'playwright';
const BASE = 'https://tapgrow.onrender.com';
const SHOTS = '/workspace/live-proof';
const email = process.argv[2];
const password = 'Sunrise-Pass-2026';

const browser = await chromium.launch();
const context = await browser.newContext({ ...devices['Pixel 7'] });
const page = await context.newPage();

await page.goto(`${BASE}/login`);
await page.getByLabel('Email').fill(email);
await page.getByLabel('Password').fill(password);
await page.getByRole('button', { name: 'Sign in' }).click();
await page.waitForTimeout(4000);
console.log('URL_AFTER_LOGIN', page.url());
console.log('BODY', (await page.locator('body').innerText()).slice(0, 300).replace(/\n+/g, ' | '));
if (!/\/app/.test(page.url())) { await page.screenshot({ path: `${SHOTS}/login-failed.png` }); await browser.close(); process.exit(1); }

const list = await (await page.request.get(`${BASE}/api/businesses`)).json();
const biz = list.businesses[list.businesses.length - 1];
console.log('BIZ', JSON.stringify({ slug: biz.slug, logo: biz.logoUrl, cover: biz.coverImageUrl }));

const cfg = await (await page.request.get(`${BASE}/api/uploads/config`)).json();
console.log('CONFIG', JSON.stringify(cfg));

for (const [k, u] of Object.entries({ logo: biz.logoUrl, cover: biz.coverImageUrl })) {
  const r = u ? await page.request.get(u) : null;
  console.log('IMAGE', k, u ? r.status() : 'none');
}

await page.goto(`${BASE}/app/details`);
await page.waitForTimeout(2500);
await page.screenshot({ path: `${SHOTS}/4-details-after-restart.png`, fullPage: false });

await page.goto(`${BASE}/b/${biz.slug}`);
await page.waitForTimeout(2500);
await page.screenshot({ path: `${SHOTS}/5-public-after-restart.png`, fullPage: false });
await browser.close();
