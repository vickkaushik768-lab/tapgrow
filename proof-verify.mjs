import { chromium, devices } from 'playwright';
const BASE = 'https://tapgrow.onrender.com';
const S = '/workspace/live-proof';
const email = process.argv[2];
const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['Pixel 7'] });
const page = await ctx.newPage();
await page.goto(`${BASE}/login`);
await page.getByLabel('Email').fill(email);
await page.getByLabel('Password').fill('Sunrise-Pass-2026');
await page.getByRole('button', { name: 'Sign in' }).click();
await page.waitForTimeout(6000);
console.log('URL_AFTER_LOGIN', page.url());
if (/\/login/.test(page.url())) {
  await page.goto(`${BASE}/app`);
  await page.waitForTimeout(5000);
  console.log('URL_AFTER_APP_NAV', page.url());
}
if (!/\/app/.test(page.url())) {
  console.log('BODY', (await page.locator('body').innerText()).slice(0, 200).replace(/\n+/g, ' | '));
  await page.screenshot({ path: `${S}/8-login-failed.png` });
  await browser.close();
  process.exit(1);
}
await page.screenshot({ path: `${S}/8-dashboard-after-restart.png`, fullPage: false });
const list = await (await page.request.get(`${BASE}/api/businesses`)).json();
const biz = list.businesses[list.businesses.length - 1];
console.log('BUSINESS', biz.name, biz.slug);
await page.goto(`${BASE}/b/${biz.slug}`);
await page.waitForTimeout(2000);
const heading = await page.locator('h1').first().innerText();
console.log('PUBLIC_HEADING', heading);
await page.screenshot({ path: `${S}/9-public-after-restart.png`, fullPage: false });
await browser.close();
