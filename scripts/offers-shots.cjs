const { chromium } = require('playwright');

const OUT = '/downloads/tapgrow-capture';
const BASE = process.env.BASE || 'http://localhost:8787';
const OWNER = { email: process.env.TG_OWNER_EMAIL, password: process.env.TG_OWNER_PASSWORD };
if (!OWNER.email || !OWNER.password) {
  console.error('Set TG_OWNER_EMAIL and TG_OWNER_PASSWORD: this script signs in as the owner and holds no credentials of its own.');
  process.exit(1);
}

const BUSINESS = 'Chai Junction';

const log = (...args) => console.log(...args);

async function ensureBusiness(context) {
  // Register or sign in, then make sure Chai Junction exists, is on trial and is published.
  const api = context.request;
  let res = await api.post(`${BASE}/api/auth/register`, {
    data: { email: OWNER.email, password: OWNER.password, fullName: 'Chai Junction Owner' },
  });
  if (res.status() !== 201) {
    res = await api.post(`${BASE}/api/auth/login`, { data: { email: OWNER.email, password: OWNER.password } });
    if (res.status() !== 200) throw new Error(`login failed: ${res.status()} ${await res.text()}`);
  }

  const list = await (await api.get(`${BASE}/api/businesses`)).json();
  let business = (list.businesses || []).find((b) => b.name === BUSINESS);
  if (!business) {
    res = await api.post(`${BASE}/api/businesses`, {
      data: {
        name: BUSINESS,
        category: 'cafe',
        description: 'Cutting chai, masala chai and bun maska on Boring Road. Open from seven in the morning.',
        address: '14 Boring Road, Patna, Bihar 800001',
        phone: '+919876500123',
        instagramUrl: 'https://instagram.com/chaijunction',
        googleReviewUrl: 'https://g.page/r/chai-junction/review',
        whatsappNumber: '919876500123',
      },
    });
    if (res.status() !== 201) throw new Error(`business failed: ${res.status()} ${await res.text()}`);
    business = (await res.json()).business;
  }
  const id = business.id;
  await api.post(`${BASE}/api/businesses/${id}/billing/trial`, { data: {} });
  await api.post(`${BASE}/api/businesses/${id}/publish`, { data: { published: true } });
  const detail = await (await api.get(`${BASE}/api/businesses/${id}`)).json();
  return { id, slug: detail.page.slug };
}

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  context.on('page', (p) => p.on('pageerror', (e) => errors.push(String(e))));

  const { id, slug } = await ensureBusiness(context);
  log('business', id, slug);

  // ---- owner sets the offer, on the real screen ----
  const owner = await context.newPage();
  owner.on('pageerror', (e) => errors.push(`owner: ${e}`));
  await owner.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await owner.getByLabel('Email').fill(OWNER.email);
  await owner.locator('input[type=password]').fill(OWNER.password);
  await owner.getByRole('button', { name: /Sign in/i }).click();
  await owner.waitForTimeout(1500);
  await owner.goto(`${BASE}/app/page`, { waitUntil: 'networkidle' });
  await owner.waitForTimeout(1200);

  await owner.getByText('Discount for leaving a number').scrollIntoViewIfNeeded();
  await owner.waitForTimeout(400);

  const tick = owner.getByLabel(/Offer a discount on the next order/);
  await tick.check();
  await owner.waitForTimeout(300);
  await owner.getByRole('button', { name: '25%' }).click();
  await owner.waitForTimeout(200);
  await owner.getByRole('button', { name: 'Save offer' }).click();
  await owner.waitForTimeout(1500);
  await owner.locator('#capture-offer').scrollIntoViewIfNeeded();
  await owner.waitForTimeout(400);
  await owner.screenshot({ path: `${OUT}/21-owner-offer-desktop.png`, fullPage: false });
  await owner.locator('#capture-offer').screenshot({ path: `${OUT}/21b-owner-offer-card.png` });

  // The card on its own, phone width, for the owner setting it.
  const phoneOwner = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: await context.storageState() });
  const ownerPhone = await phoneOwner.newPage();
  await ownerPhone.goto(`${BASE}/app/page`, { waitUntil: 'networkidle' });
  await ownerPhone.waitForTimeout(1200);
  await ownerPhone.locator('#capture-offer').scrollIntoViewIfNeeded();
  await ownerPhone.waitForTimeout(500);
  await ownerPhone.screenshot({ path: `${OUT}/22-owner-offer-phone.png`, fullPage: false });
  await ownerPhone.locator('#capture-offer').screenshot({ path: `${OUT}/22b-owner-offer-card-phone.png` });

  // ---- the public card, as a customer sees it ----
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const pub = await phone.newPage();
  pub.on('pageerror', (e) => errors.push(`public: ${e}`));
  await pub.goto(`${BASE}/b/${slug}`, { waitUntil: 'networkidle' });
  await pub.waitForTimeout(800);
  await pub.getByText('25% off your next order').scrollIntoViewIfNeeded();
  await pub.waitForTimeout(400);
  await pub.screenshot({ path: `${OUT}/23-public-offer.png`, fullPage: false });

  // open the form: the offer stays above it, and the tick is obviously unticked
  await pub.getByText('25% off your next order').click();
  await pub.waitForTimeout(600);
  await pub.getByLabel('Your name').scrollIntoViewIfNeeded();
  await pub.waitForTimeout(300);
  await pub.screenshot({ path: `${OUT}/24-public-offer-form.png`, fullPage: false });

  // The part that matters most: the discount is not the price of the tick.
  await pub.getByText('Messages', { exact: true }).scrollIntoViewIfNeeded();
  await pub.waitForTimeout(400);
  await pub.screenshot({ path: `${OUT}/24b-public-offer-consent.png`, fullPage: false });
  await pub.getByLabel('Your name').scrollIntoViewIfNeeded();
  await pub.waitForTimeout(300);

  // ---- capture, and the code on the thank-you ----
  await pub.getByLabel('Your name').fill('Asha Devi');
  await pub.getByLabel('Mobile number').fill('98765 43210');
  await pub.getByRole('button', { name: 'Save my details' }).click();
  await pub.waitForTimeout(1800);
  const code = await pub.locator('.font-mono.text-2xl').first().innerText().catch(() => '');
  log('code', code);
  await pub.getByText('Thank you.').scrollIntoViewIfNeeded();
  await pub.waitForTimeout(300);
  await pub.screenshot({ path: `${OUT}/25-public-thankyou-code.png`, fullPage: false });

  // ---- the owner finds that code in Customers ----
  await owner.goto(`${BASE}/app/customers`, { waitUntil: 'networkidle' });
  await owner.waitForTimeout(1000);
  await owner.getByLabel('Search').fill(code);
  await owner.waitForTimeout(1500);
  await owner.screenshot({ path: `${OUT}/26-owner-customers-code.png`, fullPage: false });

  const found = await owner.locator('tbody tr').count();
  log('rows for code', found);
  log('errors', errors.length ? errors : 'none');
  await browser.close();
})().catch((err) => {
  console.error('FAILED', err);
  process.exit(1);
});
