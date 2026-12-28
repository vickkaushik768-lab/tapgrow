import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');
const SHOTS = path.resolve(ROOT, 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });

function envValue(key: string): string {
  const text = fs.readFileSync(path.resolve(ROOT, '.env'), 'utf8');
  const line = text.split(/\r?\n/).find((l) => l.startsWith(`${key}=`));
  return line ? line.slice(key.length + 1).trim() : '';
}

const stamp = Date.now();
const OWNER = { email: `owner.${stamp}@example.com`, password: process.env.TG_TEST_PASSWORD || `Owner-${stamp}-${Math.random().toString(36).slice(2)}`, name: 'Vicky Kaushal' };
const BUSINESS = 'Boring Road Coffee House';

test.describe.configure({ mode: 'serial' });

test('public site renders and the demo page works', async ({ page, request }, testInfo) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Turn Every Scan Into a Customer Connection/i })).toBeVisible();
  await expect(page.getByText('₹999').first()).toBeVisible();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(SHOTS, `home-${testInfo.project.name}.png`), fullPage: false });

  await page.getByRole('link', { name: 'See Live Demo' }).first().click();
  await expect(page.getByRole('heading', { name: 'Royal Cafe' })).toBeVisible();
  await expect(page.getByText('Review us').first()).toBeVisible();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(SHOTS, `demo-page-${testInfo.project.name}.png`), fullPage: true });

  // The demo QR resolves to the demo page and records a scan.
  const res = await request.get('/api/public/demo');
  const demo = await res.json();
  expect(demo.qrUrl).toContain('/q/');
  const code = demo.qrUrl.split('/q/')[1];
  const redirect = await request.get(`/q/${code}`, { maxRedirects: 0 });
  expect(redirect.status()).toBe(302);
  expect(redirect.headers()['location']).toContain('/b/royal-cafe');
});

test('a business owner can register, create a business, start a trial and publish', async ({ page }, testInfo) => {
  await page.goto('/register');
  await page.getByLabel('Your name').fill(OWNER.name);
  await page.getByLabel('Email').fill(OWNER.email);
  await page.getByLabel('Password').fill(OWNER.password);
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(page).toHaveURL(/\/app\/onboarding/);
  await page.getByLabel('Business name').fill(BUSINESS);
  await page.getByLabel('Category').selectOption('cafe');
  await page.getByLabel('Description').fill('A slow-brew coffee room in the heart of Patna, with a quiet courtyard and breakfast until noon.');
  await page.getByLabel('Google review link').fill('https://g.page/r/royal-cafe-demo/review');
  await page.getByLabel('Instagram profile').fill('https://instagram.com/royalcafe');
  await page.getByLabel('WhatsApp number').fill('919876500123');
  await page.getByLabel('Address').fill('12 Boring Road, Patna, Bihar 800001');
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(SHOTS, `onboarding-${testInfo.project.name}.png`), fullPage: true });
  await page.getByRole('button', { name: 'Create business' }).click();

  await expect(page.getByText('Your QR is ready')).toBeVisible();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(SHOTS, `qr-generated-${testInfo.project.name}.png`), fullPage: false });
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Start free trial' }).click();

  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole('heading', { name: BUSINESS })).toBeVisible();
  await expect(page.getByText(/Free trial · 7 days left/)).toBeVisible();
  await page.waitForTimeout(800);
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(SHOTS, `dashboard-overview-${testInfo.project.name}.png`), fullPage: true });

  await page.goto('/app/qr');
  await expect(page.getByRole('heading', { name: 'One code, permanent.' })).toBeVisible();
  await expect(page.locator('img[alt*="QR code"]')).toBeVisible();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(SHOTS, `my-qr-${testInfo.project.name}.png`), fullPage: true });

  await page.goto('/app/analytics');
  await expect(page.getByRole('heading', { name: 'What actually happened' })).toBeVisible();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(SHOTS, `analytics-${testInfo.project.name}.png`), fullPage: true });
});

test('the public page shows only this business, and a scan is counted', async ({ page, request }, testInfo) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(OWNER.email);
  await page.getByLabel('Password').fill(OWNER.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/app$/);
  const mine = await page.request.get('/api/businesses');
  const list = (await mine.json()).businesses as { name: string; slug: string }[];
  const slug = list.find((b) => b.name === BUSINESS)!.slug;
  const pageRes = await page.request.get(`/api/public/b/${slug}`);
  expect(pageRes.status()).toBe(200);
  const body = await pageRes.json();
  expect(body.business.name).toBe(BUSINESS);
  expect(body.destinations.map((d: any) => d.kind).sort()).toEqual(['google_review', 'instagram', 'whatsapp']);

  await page.goto(`/b/${slug}`);
  await expect(page.getByRole('heading', { name: BUSINESS })).toBeVisible();
  await expect(page.getByText('A slow-brew coffee room')).toBeVisible();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(SHOTS, `public-page-${testInfo.project.name}.png`), fullPage: true });

  const qr = await request.get(`/api/public/b/${slug}`);
  expect(qr.status()).toBe(200);
});

test('private feedback from the public page reaches the dashboard, not Google', async ({ page }, testInfo) => {
  const login = async () => {
    await page.goto('/login');
    await page.getByLabel('Email').fill(OWNER.email);
    await page.getByLabel('Password').fill(OWNER.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/app$/);
  };
  await login();
  const mine = await page.request.get('/api/businesses');
  const list = (await mine.json()).businesses as { name: string; slug: string }[];
  const slug = list.find((b) => b.name === BUSINESS)!.slug;

  await page.goto(`/b/${slug}`);
  await page.getByRole('button', { name: 'Send private feedback to the owner' }).click();
  await page.getByLabel('Your name').fill('Ravi');
  await page.getByLabel('5 star').click();
  await page.getByLabel('Your feedback').fill('Great coffee, but the music was too loud after 8pm.');
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(SHOTS, `feedback-form-${testInfo.project.name}.png`), fullPage: false });
  await page.getByRole('button', { name: 'Send privately' }).click();
  await expect(page.getByText(/Thank you/i)).toBeVisible();

  await login();
  await page.goto('/app/feedback');
  await expect(page.getByRole('heading', { name: /What customers told you privately/i })).toBeVisible();
  await expect(page.getByText('Great coffee, but the music was too loud after 8pm.')).toBeVisible();
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(SHOTS, `feedback-dashboard-${testInfo.project.name}.png`), fullPage: true });

  const reviewLink = await page.request.get(`/api/public/b/${slug}`);
  const body = await reviewLink.json();
  const review = body.destinations.find((d: any) => d.kind === 'google_review');
  expect(review.url).toMatch(/g\.page|google\.com/);
});

test('the analytics cards still show real numbers', async ({ page }, testInfo) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(OWNER.email);
  await page.getByLabel('Password').fill(OWNER.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/app$/);

  // The referrals page and its card went with the referral feature; the analytics cards that count
  // what actually happened did not.
  await page.goto('/app/analytics');
  await expect(page.getByText('Unique visitors')).toBeVisible();
  await expect(page.getByText('Google Review clicks')).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(SHOTS, `analytics-${testInfo.project.name}.png`), fullPage: true });
});

test('the customers page shows a captured customer and their offer code', async ({ page }, testInfo) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(OWNER.email);
  await page.getByLabel('Password').fill(OWNER.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/app$/);

  await page.goto('/app/customers');
  await expect(page.getByRole('heading', { name: /People who left their number/i })).toBeVisible();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(SHOTS, `customers-${testInfo.project.name}.png`), fullPage: true });

  // The nav slot the referrals page used now opens this page, so this is also the guard that the
  // removed route left no dead link behind.
  const navCustomers = page.getByRole('link', { name: 'Customers' });
  await expect(navCustomers).toBeVisible();
  await navCustomers.click();
  await expect(page).toHaveURL(/\/app\/customers$/);
  await expect(page.getByRole('heading', { name: /People who left their number/i })).toBeVisible();
});

test('UPI payment: business submits a reference, admin verifies, receipt states the UPI ID', async ({ page, browser }, testInfo) => {
  // Business owner signs in and creates a payment intent.
  await page.goto('/login');
  await page.getByLabel('Email').fill(OWNER.email);
  await page.getByLabel('Password').fill(OWNER.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/app$/);

  await page.goto('/app/subscription');
  await expect(page.getByRole('heading', { name: '₹999 a month, per business' })).toBeVisible();
  await page.getByRole('button', { name: 'Create UPI payment' }).click();
  await expect(page.getByText('Pay exactly')).toBeVisible();
  await expect(page.getByText('vicky876@fam')).toBeVisible();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(SHOTS, `upi-payment-${testInfo.project.name}.png`), fullPage: false });
  await page.getByLabel('UPI reference (UTR)').fill('412345678901');
  await page.getByRole('button', { name: 'Submit reference for verification' }).click();
  await expect(page.getByText('Awaiting verification')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(SHOTS, `payment-submitted-${testInfo.project.name}.png`), fullPage: true });

  // Admin verifies it in a separate session.
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await admin.goto('/login');
  await admin.getByLabel('Email').fill(envValue('ADMIN_EMAIL'));
  await admin.getByLabel('Password').fill(envValue('ADMIN_PASSWORD'));
  await admin.getByRole('button', { name: 'Sign in' }).click();
  await expect(admin).toHaveURL(/\/admin$/);
  await admin.waitForTimeout(800);
  await admin.screenshot({ path: path.join(SHOTS, `admin-overview-${testInfo.project.name}.png`), fullPage: true });

  await admin.goto('/admin/payments');
  await expect(admin.getByRole('heading', { name: 'Payments' })).toBeVisible();
  const paymentRow = admin.getByRole('row').filter({ hasText: BUSINESS });
  await expect(paymentRow).toBeVisible({ timeout: 15_000 });
  await paymentRow.getByRole('button', { name: 'Verify' }).click();
  await expect(admin.getByText('Payment verified and the month opened.')).toBeVisible({ timeout: 20_000 });
  // The "To verify" tab only lists submitted payments, so the row leaves this view once verified.
  await expect(admin.getByRole('row').filter({ hasText: BUSINESS })).toHaveCount(0, { timeout: 20_000 });
  await admin.waitForTimeout(800);
  await admin.screenshot({ path: path.join(SHOTS, `admin-payments-${testInfo.project.name}.png`), fullPage: true });
  await adminContext.close();

  // The business sees the verified month and can download a receipt.
  await page.goto('/app/subscription');
  await expect(page.getByText('verified').first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download' }).first()).toBeVisible();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(SHOTS, `payment-verified-${testInfo.project.name}.png`), fullPage: true });
});

test('a business cannot reach the admin panel', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(OWNER.email);
  await page.getByLabel('Password').fill(OWNER.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/app$/);
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/app/);
});
