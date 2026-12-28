// Three questions for the accent override, answered against a live instance:
// can the public write it, does a bad value ever reach the database, and does a null
// (or corrupt) value still give the business its own colour rather than a grey.
import { chromium } from 'playwright';
import { DatabaseSync } from 'node:sqlite';

const BASE = 'http://localhost:8788';
const out = [];
const say = (name, pass, detail = '') => {
  out.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

const login = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: process.env.TG_OWNER_EMAIL, password: process.env.TG_OWNER_PASSWORD }),
});
const cookies = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
if (!login.ok) console.log('login body:', await login.text());
say('owner signed in', login.ok, String(login.status));
const me = await (await fetch(`${BASE}/api/businesses`, { headers: { cookie: cookies } })).json();
const biz = me.businesses.find((b) => b.slug === 'chai-junction') || me.businesses[0];
const id = biz.id;

const patch = async (body, cookie = cookies) => {
  const res = await fetch(`${BASE}/api/businesses/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, json };
};

// 1. The public has no way in.
const anon = await patch({ themeAccent: '#ff0000' }, '');
say('anonymous PATCH refused', anon.status === 401, `${anon.status}`);

// 2. Nothing but a hex reaches the column.
const bad = ['red', '#12345', '#GGGGGG', 'rgb(1,2,3)', '#1D3B2A; background:url(x)', 'javascript:alert(1)', '', '#1234567', '#1D3B2'];
for (const value of bad) {
  const r = await patch({ themeAccent: value });
  const ok = r.status === 400;
  say(`refused ${JSON.stringify(value)}`, ok, `${r.status}`);
}

// 3. A valid hex lands, and nothing else in the body comes with it.
const good = await patch({ themeAccent: '#1D3B2A', status: 'suspended', isDemo: 1, published: true });
say('valid hex accepted', good.status === 200 && good.json?.business?.themeAccent === '#1D3B2A', `${good.status} ${good.json?.business?.themeAccent}`);
say('status not settable through PATCH', good.json?.business?.status !== 'suspended', `status=${good.json?.business?.status}`);
say('isDemo not settable through PATCH', !good.json?.business?.isDemo, `isDemo=${good.json?.business?.isDemo}`);

// 4. Null clears it back to derived.
const cleared = await patch({ themeAccent: null });
say('null clears the override', cleared.status === 200 && cleared.json?.business?.themeAccent === null, `${cleared.json?.business?.themeAccent}`);

// 5. What the page actually paints, in a browser.
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const read = async (label) => {
  await page.goto(`${BASE}/b/chai-junction`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  const v = await page.evaluate(() => {
    const el = document.querySelector('.pp, [style*="--pp-accent"]') || document.body;
    const cs = getComputedStyle(el);
    return { accent: cs.getPropertyValue('--pp-accent').trim(), soft: cs.getPropertyValue('--pp-accent-soft').trim() };
  });
  console.log(`      ${label}: accent=${v.accent} soft=${v.soft}`);
  return v;
};

const derived = await read('null accent, cover photo present');
say('null accent gives a colour, not grey', /^hsl\(/.test(derived.accent) && derived.accent !== 'hsl(0 0% 50%)', derived.accent);

await patch({ themeAccent: '#1D3B2A' });
const owned = await read('override #1D3B2A');
// The owner picks the hue; the world decides how bright it has to be to work on its own ground.
const hueOf = (value) => Number(/hsl\((\d+)/.exec(value)?.[1] ?? -1);
say('override keeps the owner\'s hue', hueOf(owned.accent) === 146, owned.accent);
say('override differs from the derived colour', owned.accent !== derived.accent, `${derived.accent} -> ${owned.accent}`);

// 6. A value that somehow got past the API anyway: written straight into the column.
const db = new DatabaseSync(process.env.DATABASE_PATH || '/tmp/shot/tapgrow.db');
db.prepare('UPDATE businesses SET theme_accent = ? WHERE id = ?').run('banana; background:#000', id);
db.close();
const corrupt = await read('corrupt stored value');
say('corrupt stored value falls back to the photograph', corrupt.accent === derived.accent, `${corrupt.accent} vs derived ${derived.accent}`);

await patch({ themeAccent: null });
await browser.close();
const failed = out.filter((r) => !r.pass);
console.log(`\n${out.length - failed.length} / ${out.length} checks passed`);
process.exit(failed.length ? 1 : 0);
