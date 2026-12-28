const { chromium } = require('playwright');

const OUT = '/downloads/tapgrow-capture';
const BASE = process.env.BASE || 'http://localhost:8787';
const SLUG = process.env.SLUG;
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


function menuHtml(title, subtitle, sections) {
  const rows = sections
    .map(
      ([name, price]) => `
      <div class="row"><span>${name}</span><i></i><b>${price}</b></div>`,
    )
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{width:800px;height:1100px;background:#f6f1e6;display:flex;align-items:center;justify-content:center;
         font-family:Georgia,'Times New Roman',serif;color:#2a2620}
    .card{width:660px;padding:56px 52px;background:#fffdf8;border:1px solid #e3d9c4;box-shadow:0 10px 30px rgba(0,0,0,.06)}
    .brand{font-size:34px;letter-spacing:.22em;text-align:center}
    .sub{margin-top:8px;text-align:center;font-size:12px;letter-spacing:.3em;text-transform:uppercase;color:#8a7a55}
    .rule{height:1px;background:#e3d9c4;margin:26px 0 22px}
    h2{font-size:13px;letter-spacing:.28em;text-transform:uppercase;color:#8a7a55;margin:22px 0 10px}
    .row{display:flex;align-items:baseline;font-size:19px;padding:7px 0}
    .row span{white-space:nowrap}
    .row i{flex:1;border-bottom:1px dotted #cfc3a8;margin:0 10px;transform:translateY(-4px)}
    .row b{font-weight:400}
    .foot{margin-top:30px;text-align:center;font-size:12px;color:#8a7a55}
  </style></head><body><div class="card">
    <div class="brand">${title}</div>
    <div class="sub">${subtitle}</div>
    <div class="rule"></div>
    ${rows}
    <div class="foot">All prices in rupees · GST extra · 14 Boring Road, Patna</div>
  </div></body></html>`;
}

async function login(page, who) {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.getByLabel('Email').fill(who.email);
  await page.locator('input[type=password]').fill(who.password);
  await page.getByRole('button', { name: /Sign in/i }).click();
  await page.waitForTimeout(2000);
}

(async () => {
  const browser = await chromium.launch();
  const errors = [];

  // ---- render two menu cards as photos ----
  const renderCtx = await browser.newContext({ viewport: { width: 800, height: 1100 } });
  const renderer = await renderCtx.newPage();
  await renderer.setContent(
    menuHtml('CHAI JUNCTION', 'Since 2019 · Patna', [
      ['Cutting chai', '15'],
      ['Special masala chai', '25'],
      ['Bun maska', '40'],
      ['Aloo paratha (2)', '70'],
      ['Paneer paratha', '90'],
      ['Samosa (2)', '30'],
      ['Veg sandwich', '60'],
      ['Cold coffee', '80'],
      ['Lassi (sweet)', '55'],
    ]),
  );
  const front = await renderer.screenshot({ type: 'png' });
  await renderer.setContent(
    menuHtml('CHAI JUNCTION', 'Snacks & combos', [
      ['Chai + bun maska', '50'],
      ['Chai + samosa', '40'],
      ['Chai + paratha', '80'],
      ['Family chai flask (4 cups)', '90'],
      ['Maggi masala', '45'],
      ['Cheese maggi', '65'],
      ['Poha', '40'],
      ['Upma', '40'],
      ['Chai + maggi combo', '80'],
    ]),
  );
  const back = await renderer.screenshot({ type: 'png' });
  await renderCtx.close();

  // ---- owner: upload the two photos through the real API, then look at the screens ----
  const ownerCtx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  const owner = await ownerCtx.newPage();
  owner.on('pageerror', (e) => errors.push(`owner pageerror: ${e.message}`));
  await login(owner, OWNER);

  const businessId = await owner.evaluate(async () => {
    const res = await fetch('/api/businesses', { credentials: 'include' });
    const body = await res.json();
    return body.businesses[0].id;
  });

  for (const buffer of [front, back]) {
    const status = await owner.evaluate(
      async ({ id, dataUrl }) => {
        const res = await fetch(`/api/businesses/${id}/menu-images`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ dataUrl, width: 800, height: 1100 }),
        });
        return res.status;
      },
      { id: businessId, dataUrl: `data:image/png;base64,${buffer.toString('base64')}` },
    );
    if (status !== 201) throw new Error(`menu upload failed: ${status}`);
  }

  await owner.goto(`${BASE}/app/page`, { waitUntil: 'networkidle' });
  await owner.waitForTimeout(900);
  await owner.screenshot({ path: `${OUT}/11-owner-menu-upload.png`, fullPage: true });

  await owner.goto(`${BASE}/app/customers`, { waitUntil: 'networkidle' });
  await owner.waitForTimeout(900);
  await owner.screenshot({ path: `${OUT}/12-owner-customers.png`, fullPage: true });

  // ---- public page: the menu as photos, then the full-screen viewer ----
  const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const phone = await phoneCtx.newPage();
  phone.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  phone.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await phone.goto(`${BASE}/b/${SLUG}`, { waitUntil: 'networkidle' });
  await phone.waitForTimeout(600);
  await phone.screenshot({ path: `${OUT}/13-public-menu.png`, fullPage: true });

  await phone.getByRole('button', { name: /Open menu photo 1 of/i }).click();
  await phone.waitForTimeout(500);
  await phone.screenshot({ path: `${OUT}/14-public-menu-full.png` });
  await phone.getByRole('button', { name: /Close menu photo/i }).click();
  await phone.waitForTimeout(300);
  await phoneCtx.close();

  // ---- owner page editor on a phone ----
  const smallOwnerCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const smallOwner = await smallOwnerCtx.newPage();
  await login(smallOwner, OWNER);
  await smallOwner.goto(`${BASE}/app/page`, { waitUntil: 'networkidle' });
  await smallOwner.waitForTimeout(900);
  await smallOwner.screenshot({ path: `${OUT}/15-owner-menu-phone.png`, fullPage: true });
  await smallOwnerCtx.close();

  // ---- admin: removal requests as individual rows ----
  const adminCtx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  const admin = await adminCtx.newPage();
  admin.on('pageerror', (e) => errors.push(`admin pageerror: ${e.message}`));
  await login(admin, ADMIN);
  await admin.goto(`${BASE}/admin/customers`, { waitUntil: 'networkidle' });
  await admin.waitForTimeout(900);
  await admin.screenshot({ path: `${OUT}/16-admin-withdrawals.png`, fullPage: true });

  await browser.close();
  console.log(JSON.stringify({ ok: true, errors }, null, 2));
})().catch((err) => {
  console.error('FAILED', err.message);
  process.exit(1);
});
