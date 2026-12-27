import { chromium, devices } from 'playwright';
import path from 'node:path';

const BASE = 'https://tapgrow.onrender.com';
const SHOTS = '/workspace/live-proof';
const stamp = Date.now();
console.log('EMAIL', `live.${stamp}@example.com`);
const email = `live.${stamp}@example.com`;
const password = 'Sunrise-Pass-2026';
const name = `Live Proof Cafe ${String(stamp).slice(-5)}`;

const browser = await chromium.launch();
const context = await browser.newContext({ ...devices['Pixel 7'] });
const page = await context.newPage();

await page.goto(`${BASE}/register`);
await page.getByLabel('Your name').fill('Vicky Kaushal');
await page.getByLabel('Email').fill(email);
await page.getByLabel('Password').fill(password);
await page.getByRole('button', { name: 'Create account' }).click();
await page.waitForURL(/\/app\/onboarding/);

await page.getByLabel('Business name').fill(name);
await page.getByLabel('Category').selectOption('cafe');
await page.getByLabel('Description').fill('A live storage proof on the deployed TapGrow site.');
await page.getByLabel('Instagram profile').fill('https://instagram.com/liveproof');
await page.getByLabel('Google review link').fill('https://g.page/r/live-proof/review');
await page.getByLabel('WhatsApp number').fill('919876500555');
await page.getByLabel('Address').fill('5 Fraser Road, Patna, Bihar 800001');
await page.getByRole('button', { name: 'Create business' }).click();
await page.getByRole('button', { name: 'Continue' }).click();
await page.getByRole('button', { name: 'Start free trial' }).click();
await page.waitForURL(/\/app$/);

await page.goto(`${BASE}/app/details`);
await page.waitForTimeout(1500);
await page.screenshot({ path: path.join(SHOTS, '1-form-before.png'), fullPage: false });

const files = page.locator('input[type=file]');
await files.nth(0).setInputFiles('/workspace/live-proof/logo.png');
await page.waitForTimeout(4000);
await files.nth(1).setInputFiles('/workspace/live-proof/cover.png');
await page.waitForTimeout(5000);
await page.getByRole('button', { name: 'Save business' }).click().catch(() => {});
await page.waitForTimeout(2500);
await page.screenshot({ path: path.join(SHOTS, '2-form-after-upload.png'), fullPage: false });

const info = await (await page.request.get(`${BASE}/api/uploads/config`)).json();
console.log('UPLOADS_CONFIG', JSON.stringify(info));

const list = await (await page.request.get(`${BASE}/api/businesses`)).json();
const biz = list.businesses[list.businesses.length - 1];
console.log('SLUG', biz.slug, 'LOGO', biz.logoUrl, 'COVER', biz.coverImageUrl);

await page.goto(`${BASE}/b/${biz.slug}`);
await page.waitForTimeout(2500);
await page.screenshot({ path: path.join(SHOTS, '3-public-page.png'), fullPage: false });

const statuses = {};
for (const [k, u] of Object.entries({ logo: biz.logoUrl, cover: biz.coverImageUrl })) {
  statuses[k] = u ? (await page.request.get(u)).status() : 'none';
}
console.log('IMAGE_STATUS', JSON.stringify(statuses));
console.log('DONE', JSON.stringify({ email, password, slug: biz.slug, logo: biz.logoUrl, cover: biz.coverImageUrl }));
await browser.close();
