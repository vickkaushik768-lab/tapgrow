import { chromium, devices } from 'playwright';
const BASE = 'https://tapgrow.onrender.com';
const email = process.argv[2];
const browser = await chromium.launch();
const context = await browser.newContext({ ...devices['Pixel 7'] });
const page = await context.newPage();
page.on('response', async (r) => {
  if (r.url().includes('/api/uploads') || r.url().includes('/api/businesses/')) {
    let body = '';
    if (r.request().method() === 'PATCH') body = (r.request().postData() || '').slice(0, 200);
    console.log('RESP', r.request().method(), r.url().replace(BASE, ''), r.status(), body);
  }
});
await page.goto(`${BASE}/login`);
await page.getByLabel('Email').fill(email);
await page.getByLabel('Password').fill('Sunrise-Pass-2026');
await page.getByRole('button', { name: 'Sign in' }).click();
await page.waitForURL(/\/app$/);
await page.goto(`${BASE}/app/details`);
await page.waitForTimeout(2000);
const n = await page.locator('input[type=file]').count();
console.log('FILE_INPUTS', n);
const cover = page.locator('input[type=file]').nth(1);
console.log('COVER_ACCEPT', await cover.getAttribute('accept'));
await cover.setInputFiles('/workspace/live-proof/cover.png');
await page.waitForTimeout(6000);
await page.getByRole('button', { name: 'Save details' }).click();
await page.waitForTimeout(3000);
const list = await (await page.request.get(`${BASE}/api/businesses`)).json();
const biz = list.businesses[list.businesses.length - 1];
console.log('COVER_URL', biz.coverImageUrl || 'none');
console.log('LOGO_URL', biz.logoUrl || 'none');
await browser.close();
