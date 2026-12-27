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
await page.goto(`${BASE}/app/details`);
await page.waitForTimeout(2000);
await page.locator('input[type=file]').nth(1).setInputFiles('/workspace/live-proof/cover.png');
await page.waitForTimeout(5000);
await page.getByRole('button', { name: 'Save details' }).click();
await page.waitForTimeout(3000);
const list = await (await page.request.get(`${BASE}/api/businesses`)).json();
const biz = list.businesses[list.businesses.length - 1];
console.log('BIZ', JSON.stringify({ slug: biz.slug, logo: biz.logoUrl, cover: biz.coverImageUrl }));
for (const [k, u] of Object.entries({ logo: biz.logoUrl, cover: biz.coverImageUrl })) {
  console.log('IMAGE', k, u ? (await page.request.get(u)).status() : 'none', u || '');
}
await page.screenshot({ path: `${SHOTS}/2-form-after-upload.png`, fullPage: false });
await page.goto(`${BASE}/b/${biz.slug}`);
await page.waitForTimeout(2500);
await page.screenshot({ path: `${SHOTS}/3-public-page.png`, fullPage: false });
await browser.close();
