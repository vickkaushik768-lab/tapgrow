import { chromium, devices } from 'playwright';
const BASE = 'https://tapgrow.onrender.com';
const SHOTS = '/workspace/live-proof';
const email = process.argv[2];
const browser = await chromium.launch();
const context = await browser.newContext({ ...devices['Pixel 7'] });
const page = await context.newPage();
await page.goto(`${BASE}/login`);
await page.getByLabel('Email').fill(email);
await page.getByLabel('Password').fill('Sunrise-Pass-2026');
await page.getByRole('button', { name: 'Sign in' }).click();
await page.waitForURL(/\/app$/);
const list = await (await page.request.get(`${BASE}/api/businesses`)).json();
const id = list.businesses[list.businesses.length - 1].id;
const detail = await (await page.request.get(`${BASE}/api/businesses/${id}`)).json();
const b = detail.business;
console.log('DETAIL', JSON.stringify({ slug: b.slug, logo: b.logoUrl, cover: b.coverImageUrl }));
const pub = await (await page.request.get(`${BASE}/api/public/b/${b.slug}`)).json();
console.log('PUBLIC', JSON.stringify({ logo: pub.business.logoUrl, cover: pub.coverImageUrl }));
for (const [k, u] of Object.entries({ logo: b.logoUrl, cover: b.coverImageUrl })) {
  console.log('IMAGE', k, u ? (await page.request.get(u)).status() : 'none', u || '');
}
await page.goto(`${BASE}/app/details`);
await page.waitForTimeout(2500);
await page.screenshot({ path: `${SHOTS}/2-form-after-upload.png`, fullPage: false });
await page.goto(`${BASE}/b/${b.slug}`);
await page.waitForTimeout(3000);
await page.screenshot({ path: `${SHOTS}/3-public-page.png`, fullPage: false });
await browser.close();
