import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createHash } from 'node:crypto';
import { ADMIN, createBusiness, makeHarness, registerUser, type Harness } from '../helpers';
import { CONSENT_NOTICE, CONSENT_POLICY_VERSION } from '../../server/src/services/consent';
import { captureCustomer, normalizeIndianMobile, resetCaptureThrottle } from '../../server/src/services/customers';

/**
 * Customer capture on the public page.
 *
 * All numbers here are fictional (the 98765xxxxx range). No real customer data is used, and the
 * tests assert the rules that matter: a captured number is never marketing-eligible on its own, an
 * unauthenticated capture can only ever add consent, and the evidence is written atomically.
 */

let h: Harness;
let businessCount = 0;

beforeEach(() => {
  h = makeHarness();
  resetCaptureThrottle();
});

async function publishedBusiness(name = 'Capture Cafe') {
  businessCount += 1;
  await registerUser(h.agent, `capture${businessCount}@example.com`);
  const created = await createBusiness(h.agent, name);
  const id = created.business.id as string;
  await h.agent.post(`/api/businesses/${id}/billing/trial`).send({});
  await h.agent.post(`/api/businesses/${id}/publish`).send({ published: true });
  return { id, slug: created.page.slug as string };
}

function capture(slug: string, body: Record<string, unknown>) {
  return h.agent.post('/api/public/customers').send({ slug, fullName: 'Asha Devi', phone: '98765 43210', ...body });
}

function customerRow(businessId: string) {
  return h.db.get('SELECT * FROM customers WHERE business_id = ?', [businessId]) as any;
}

function consentRows(customerId: string) {
  return h.db.all('SELECT * FROM customer_consents WHERE customer_id = ? ORDER BY channel, created_at', [customerId]) as any[];
}

describe('mobile number normalisation', () => {
  it('accepts the shapes people actually type', () => {
    expect(normalizeIndianMobile('9876543210')).toBe('+919876543210');
    expect(normalizeIndianMobile('98765 43210')).toBe('+919876543210');
    expect(normalizeIndianMobile('+91 98765-43210')).toBe('+919876543210');
    expect(normalizeIndianMobile('09876543210')).toBe('+919876543210');
    expect(normalizeIndianMobile('919876543210')).toBe('+919876543210');
  });

  it('rejects anything that is not a 10-digit Indian mobile', () => {
    expect(normalizeIndianMobile('5876543210')).toBeNull();
    expect(normalizeIndianMobile('98765')).toBeNull();
    expect(normalizeIndianMobile('+1 415 555 0132')).toBeNull();
    expect(normalizeIndianMobile('')).toBeNull();
  });
});

describe('consent copy', () => {
  it('is served with a version, a notice and one entry per channel', async () => {
    const res = await h.agent.get('/api/public/consent');
    expect(res.status).toBe(200);
    expect(res.body.version).toBe(CONSENT_POLICY_VERSION);
    expect(res.body.channels.map((c: any) => c.channel)).toEqual(['whatsapp', 'sms']);
    for (const channel of res.body.channels) expect(channel.text.length).toBeGreaterThan(40);
    expect(res.body.notice).toMatch(/optional/i);
    expect(res.body.withdrawal.notice).toMatch(/stop/i);
  });
});

describe('customer capture', () => {
  it('captures a number without making it marketing-eligible', async () => {
    const { id, slug } = await publishedBusiness();
    const res = await capture(slug, {});
    expect(res.status).toBe(201);

    const row = customerRow(id);
    expect(row.phone_e164).toBe('+919876543210');
    expect(Number(row.whatsapp_marketing_consent)).toBe(0);
    expect(Number(row.sms_marketing_consent)).toBe(0);
    expect(Number(row.marketing_eligible)).toBe(0);

    // Both channels were asked, and the "no" is recorded as evidence too.
    const consents = consentRows(row.id);
    expect(consents).toHaveLength(2);
    expect(consents.every((c) => Number(c.granted) === 0)).toBe(true);
    expect(consents.every((c) => c.policy_version === CONSENT_POLICY_VERSION)).toBe(true);
    expect(consents.every((c) => c.notice_text === CONSENT_NOTICE)).toBe(true);
  });

  it('records the exact wording, the notice and a hash of both when a box is ticked', async () => {
    const { id, slug } = await publishedBusiness();
    const policy = await h.agent.get('/api/public/consent');
    const whatsappText = policy.body.channels.find((c: any) => c.channel === 'whatsapp').text;

    const res = await capture(slug, { consent: { whatsapp: true } });
    expect(res.status).toBe(201);

    const row = customerRow(id);
    expect(Number(row.whatsapp_marketing_consent)).toBe(1);
    expect(Number(row.sms_marketing_consent)).toBe(0);
    expect(Number(row.marketing_eligible)).toBe(1);

    const granted = consentRows(row.id).find((c) => c.channel === 'whatsapp');
    expect(granted.granted).toBe(1);
    expect(granted.policy_text).toBe(whatsappText);
    expect(granted.notice_text).toBe(CONSENT_NOTICE);
    expect(granted.policy_hash).toBe(
      createHash('sha256').update(`${whatsappText}\n\n${CONSENT_NOTICE}`, 'utf8').digest('hex'),
    );
    // The salted, daily-rotating visitor key (20 chars), never a bare sha256 of the IP (32).
    expect(String(granted.ip_hash)).toHaveLength(20);
    expect(granted.source).toBe('qr_page');
  });

  it('never lets a stranger rename a customer or add a birthday to one', async () => {
    const { id, slug } = await publishedBusiness();
    await capture(slug, { fullName: 'Asha Devi', birthMonth: 6, birthDay: 6 });
    const before = customerRow(id);

    // Someone else knows the number and submits a different name and birthday.
    const again = await capture(slug, { fullName: 'Ravi Kumar', birthMonth: 12, birthDay: 25 });
    expect(again.status).toBe(201);

    const after = customerRow(id);
    expect(after.full_name).toBe('Asha Devi');
    expect(Number(after.birth_month)).toBe(6);
    expect(Number(after.birth_day)).toBe(6);
    expect(Number(after.capture_count)).toBe(2);
    expect(after.id).toBe(before.id);
  });

  it('keeps one record per business and number, and only ever adds consent', async () => {
    const { id, slug } = await publishedBusiness();
    await capture(slug, { consent: { whatsapp: true } });
    const again = await capture(slug, { consent: { whatsapp: true } });
    expect(again.status).toBe(201);

    const rows = h.db.all('SELECT * FROM customers WHERE business_id = ?', [id]) as any[];
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].marketing_eligible)).toBe(1);
    // The second visit repeated the same two answers, so it adds nothing: evidence is written when
    // it says something new, not every time a number is typed again. One visit, two channels.
    expect(consentRows(rows[0].id)).toHaveLength(2);

    // A submission that changes an answer is new evidence for each channel it changes: the third
    // visit ticks SMS and leaves WhatsApp empty, so both channels get a row and the total is four.
    await capture(slug, { consent: { sms: true } });
    expect(consentRows(rows[0].id)).toHaveLength(4);
  });

  it('answers a new number, a known number and a removed number identically', async () => {
    const { slug } = await publishedBusiness();
    const first = await capture(slug, { phone: '9876500011' });
    const known = await capture(slug, { phone: '9876500011' });
    await h.agent.post('/api/public/customers/withdrawal').send({ slug, phone: '9876500012' });
    const removed = await capture(slug, { phone: '9876500012' });

    for (const res of [first, known, removed]) {
      expect(res.status).toBe(201);
      expect(res.body.message).toBe(first.body.message);
      expect(Object.keys(res.body.customer)).toEqual(['id']);
    }
  });

  it('throttles per business, so one person cannot block another business', async () => {
    const a = await publishedBusiness('First Cafe');
    const b = await publishedBusiness('Second Cafe');
    for (let i = 0; i < 5; i += 1) await capture(a.slug, {});
    expect((await capture(a.slug, {})).status).toBe(400);
    // The same number at a different business is unaffected.
    expect((await capture(b.slug, {})).status).toBe(201);
  });

  it('keeps the same number separate for different businesses', async () => {
    const first = await publishedBusiness('First Cafe');
    const second = await publishedBusiness('Second Cafe');
    await capture(first.slug, { consent: { sms: true } });
    await capture(second.slug, {});
    const smsBusiness = customerRow(first.id);
    const plainBusiness = customerRow(second.id);
    expect(Number(smsBusiness.marketing_eligible)).toBe(1);
    expect(Number(plainBusiness.marketing_eligible)).toBe(0);
  });

  it('rejects a bad number, a fake birthday and a name that is too short', async () => {
    const { slug } = await publishedBusiness();
    expect((await capture(slug, { phone: '12345' })).status).toBe(400);
    expect((await capture(slug, { phone: '+1 415 555 0132' })).status).toBe(400);
    expect((await capture(slug, { birthMonth: 2, birthDay: 30 })).status).toBe(400);
    expect((await capture(slug, { fullName: 'A' })).status).toBe(400);
  });

  it('stores a birthday as day and month only', async () => {
    const { id, slug } = await publishedBusiness();
    await capture(slug, { birthMonth: 6, birthDay: 6 });
    const row = customerRow(id);
    expect(Number(row.birth_month)).toBe(6);
    expect(Number(row.birth_day)).toBe(6);
    expect(row.birthday).toBeUndefined();
  });

  it('ignores a stray scan id instead of failing the capture', async () => {
    const { id, slug } = await publishedBusiness();
    const res = await capture(slug, { scanId: 'not-a-uuid' });
    expect(res.status).toBe(201);
    expect(customerRow(id).scan_id).toBeNull();
  });

  it('refuses a page that is not published, suspended, or a sample', async () => {
    await registerUser(h.agent, 'draft@example.com');
    const draft = await createBusiness(h.agent, 'Draft Cafe');
    expect((await capture(draft.page.slug, {})).status).toBe(404);
    expect((await capture('royal-cafe', {})).status).toBe(404);
  });
});

describe('atomicity', () => {
  it('rolls the customer row back when the consent evidence cannot be written', async () => {
    const { id } = await publishedBusiness();
    const originalRun = h.db.run.bind(h.db);
    let consentInserts = 0;
    (h.db as any).run = (sql: string, params?: any[]) => {
      if (/INSERT INTO customer_consents/.test(sql)) {
        consentInserts += 1;
        if (consentInserts === 2) throw new Error('simulated evidence failure');
      }
      return originalRun(sql, params);
    };
    try {
      expect(() =>
        captureCustomer(h.db, {
          businessId: id,
          landingSlug: 'capture-cafe',
          scanId: null,
          fullName: 'Asha Devi',
          phone: '9876543210',
          birthMonth: null,
          birthDay: null,
          consent: { whatsapp: true },
          ipHash: 'testhash',
          userAgent: 'test',
        }),
      ).toThrow('simulated evidence failure');
    } finally {
      (h.db as any).run = originalRun;
    }
    // Nothing survives the failure: no customer, and no half-written consent row.
    expect(h.db.get('SELECT COUNT(*) AS c FROM customers') as any).toMatchObject({ c: 0 });
    expect(h.db.get('SELECT COUNT(*) AS c FROM customer_consents') as any).toMatchObject({ c: 0 });
  });

  it('has a transaction primitive that rolls back on throw', () => {
    expect(() =>
      h.db.transaction(() => {
        h.db.run('INSERT INTO platform_settings (key, value, updated_at) VALUES (?, ?, ?)', ['txn_test', 'x', 'now']);
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(h.db.get("SELECT value FROM platform_settings WHERE key = 'txn_test'")).toBeUndefined();
  });
});

describe('withdrawal', () => {
  it('stops marketing immediately and records the request', async () => {
    const { id, slug } = await publishedBusiness();
    await capture(slug, { consent: { whatsapp: true, sms: true } });
    const row = customerRow(id);
    expect(Number(row.marketing_eligible)).toBe(1);

    const res = await h.agent.post('/api/public/customers/withdrawal').send({ slug, phone: '9876543210' });
    expect(res.status).toBe(202);

    const after = customerRow(id);
    expect(after.unsubscribed_at).toBeTruthy();
    expect(Number(after.marketing_eligible)).toBe(0);
    expect(Number(after.whatsapp_marketing_consent)).toBe(0);
    expect(Number(after.sms_marketing_consent)).toBe(0);

    const withdrawalRow = h.db.get('SELECT * FROM customer_withdrawals WHERE customer_id = ?', [row.id]) as any;
    expect(withdrawalRow).toBeTruthy();
    expect(withdrawalRow.notice_hash).toHaveLength(64);
    expect(withdrawalRow.phone_e164).toBe('+919876543210');
  });

  it('cannot be undone by a fresh tick on the page', async () => {
    const { id, slug } = await publishedBusiness();
    await capture(slug, { consent: { whatsapp: true } });
    await h.agent.post('/api/public/customers/withdrawal').send({ slug, phone: '9876543210' });

    const again = await capture(slug, { consent: { whatsapp: true, sms: true } });
    expect(again.status).toBe(201);
    const row = customerRow(id);
    expect(row.unsubscribed_at).toBeTruthy();
    expect(Number(row.marketing_eligible)).toBe(0);
    expect(Number(row.whatsapp_marketing_consent)).toBe(0);
  });

  it('answers identically for a number that was never captured', async () => {
    const { slug } = await publishedBusiness();
    const unknown = await h.agent.post('/api/public/customers/withdrawal').send({ slug, phone: '9876500099' });
    expect(unknown.status).toBe(202);
    expect(unknown.body.message).toMatch(/if that number is on/i);
  });

  it('is restored by an admin as a cleared block with no consent', async () => {
    const { id, slug } = await publishedBusiness();
    await capture(slug, { consent: { whatsapp: true } });
    await h.agent.post('/api/public/customers/withdrawal').send({ slug, phone: '9876543210' });
    const row = customerRow(id);

    const admin = request.agent(h.app);
    await admin.post('/api/auth/login').send(ADMIN);
    const res = await admin.post(`/api/admin/customers/${row.id}/restore`).send({ note: 'Customer called the shop' });
    expect(res.status).toBe(200);

    const after = customerRow(id);
    expect(after.unsubscribed_at).toBeNull();
    expect(Number(after.marketing_eligible)).toBe(0);
    expect(Number(after.whatsapp_marketing_consent)).toBe(0);

    const logged = h.db.get("SELECT * FROM audit_logs WHERE action = 'customer.restored'") as any;
    expect(logged).toBeTruthy();
    expect(logged.metadata).toContain('Customer called the shop');

    const withdrawalRow = h.db.get('SELECT * FROM customer_withdrawals WHERE customer_id = ?', [row.id]) as any;
    expect(withdrawalRow.honoured_at).toBeTruthy();
  });
});

describe('admin customer views', () => {
  it('is closed to anonymous callers and to signed-in business owners', async () => {
    const { slug } = await publishedBusiness();
    await capture(slug, { consent: { whatsapp: true } });

    const anon = await request(h.app).get('/api/admin/customers');
    expect([401, 403]).toContain(anon.status);

    // h.agent is signed in as the business owner (role user) by publishedBusiness().
    expect((await h.agent.get('/api/admin/customers')).status).toBe(403);
    expect((await h.agent.get('/api/admin/customers.csv')).status).toBe(403);
    expect((await h.agent.get('/api/admin/customers/stats')).status).toBe(403);
    expect((await h.agent.get('/api/admin/customers/withdrawals')).status).toBe(403);

    const admin = request.agent(h.app);
    await admin.post('/api/auth/login').send(ADMIN);
    const list = await admin.get('/api/admin/customers');
    expect(list.status).toBe(200);
    expect(list.body.total).toBe(1);
    expect(list.body.customers[0].phone).toBe('+919876543210');
    expect(list.body.customers[0].consentVersion).toBe(CONSENT_POLICY_VERSION);
  });

  it('pages the list and reports the real total', async () => {
    const { slug } = await publishedBusiness();
    for (let i = 0; i < 3; i += 1) await capture(slug, { phone: `98765001${i}0` });

    const admin = request.agent(h.app);
    await admin.post('/api/auth/login').send(ADMIN);
    const page1 = await admin.get('/api/admin/customers?limit=2&offset=0');
    expect(page1.body.customers).toHaveLength(2);
    expect(page1.body.total).toBe(3);
    expect(page1.body.hasMore).toBe(true);
    const page2 = await admin.get('/api/admin/customers?limit=2&offset=2');
    expect(page2.body.customers).toHaveLength(1);
    expect(page2.body.hasMore).toBe(false);
    expect(page2.body.stats.total).toBe(3);
  });

  it('filters by consent, by birthday month and by removed', async () => {
    const { slug } = await publishedBusiness();
    await capture(slug, { phone: '9876500001', consent: { whatsapp: true }, birthMonth: 6, birthDay: 6 });
    await capture(slug, { phone: '9876500002', consent: {} });
    await capture(slug, { phone: '9876500003', consent: { whatsapp: true } });
    await h.agent.post('/api/public/customers/withdrawal').send({ slug, phone: '9876500003' });

    const admin = request.agent(h.app);
    await admin.post('/api/auth/login').send(ADMIN);

    const none = await admin.get('/api/admin/customers?consent=none');
    expect(none.body.total).toBe(1);
    expect(none.body.customers[0].phone).toBe('+919876500002');

    const june = await admin.get('/api/admin/customers?birthdayMonth=6');
    expect(june.body.total).toBe(1);
    expect(june.body.customers[0].phone).toBe('+919876500001');

    const removed = await admin.get('/api/admin/customers?consent=removed');
    expect(removed.body.total).toBe(1);
    expect(removed.body.customers[0].unsubscribed).toBe(true);

    expect((await admin.get('/api/admin/customers?birthdayMonth=13')).status).toBe(400);
  });

  it('exports per-channel evidence, neutralises formulas and audits the export', async () => {
    const { id, slug } = await publishedBusiness();
    await capture(slug, { fullName: '=HYPERLINK("http://x")', consent: { whatsapp: true } });

    const admin = request.agent(h.app);
    await admin.post('/api/auth/login').send(ADMIN);
    const res = await admin.get(`/api/admin/customers.csv?businessId=${id}`);
    expect(res.status).toBe(200);
    expect(String(res.headers['content-type'])).toContain('text/csv');
    const body = res.text;

    // Per-channel evidence, not one summary.
    expect(body).toContain('WhatsApp wording');
    expect(body).toContain('SMS wording');
    expect(body).toContain(CONSENT_POLICY_VERSION);
    expect(body).toMatch(/[a-f0-9]{64}/);
    // A cell starting with = is neutralised, and a +91 number is forced to text.
    expect(body).toContain("'=HYPERLINK");
    expect(body).toContain("'+919876543210");

    const logged = h.db.get("SELECT * FROM audit_logs WHERE action = 'customers.exported'") as any;
    expect(logged).toBeTruthy();
    expect(logged.business_id).toBe(id);
  });
});

describe('withdrawal abuse and scoping', () => {
  function withdraw(slug: string, phone: string) {
    return h.agent.post('/api/public/customers/withdrawal').send({ slug, phone });
  }

  it('records a refused tick as refused, not as consent', async () => {
    const { id, slug } = await publishedBusiness();
    await capture(slug, { consent: { whatsapp: true } });
    await withdraw(slug, '9876543210');

    // The removed customer comes back and ticks both boxes.
    const again = await capture(slug, { consent: { whatsapp: true, sms: true } });
    expect(again.status).toBe(201);

    const row = customerRow(id);
    expect(Number(row.whatsapp_marketing_consent)).toBe(0);
    expect(Number(row.marketing_eligible)).toBe(0);

    const whatsapp = consentRows(row.id).filter((c) => c.channel === 'whatsapp');
    const latest = whatsapp[whatsapp.length - 1];
    // The evidence must not claim consent that was refused.
    expect(Number(latest.granted)).toBe(0);
  });

  it('caps withdrawals per number', async () => {
    const { slug } = await publishedBusiness();
    for (let i = 0; i < 5; i += 1) expect((await withdraw(slug, '9876500021')).status).toBe(202);
    expect((await withdraw(slug, '9876500021')).status).toBe(400);
  });

  it('caps withdrawals per business, so one attacker cannot walk a list', async () => {
    const { slug } = await publishedBusiness();
    for (let i = 0; i < 20; i += 1) {
      expect((await withdraw(slug, String(9876500100 + i))).status).toBe(202);
    }
    expect((await withdraw(slug, '9876500999')).status).toBe(400);
  });

  it('tells the owner every time someone asks to stop', async () => {
    const { id, slug } = await publishedBusiness();
    await capture(slug, { consent: { whatsapp: true } });
    await withdraw(slug, '9876543210');
    const owner = h.db.get('SELECT owner_id FROM businesses WHERE id = ?', [id]) as any;
    const notice = h.db.get("SELECT * FROM notifications WHERE kind = 'customer_withdrawal'") as any;
    expect(notice).toBeTruthy();
    expect(notice.profile_id).toBe(owner.owner_id);
    expect(notice.business_id).toBe(id);
  });

  it('refuses a removal request on a page that is not published', async () => {
    await registerUser(h.agent, 'draft-wd@example.com');
    const draft = await createBusiness(h.agent, 'Draft Removal Cafe');
    expect((await withdraw(draft.page.slug, '9876500031')).status).toBe(404);
  });
});

describe('owner scoping', () => {
  it('shows an owner their own customers and never another business', async () => {
    const mine = await publishedBusiness('Mine Cafe');
    await capture(mine.slug, { phone: '9876500041' });

    const other = request.agent(h.app) as unknown as request.SuperAgentTest;
    await registerUser(other, 'other-owner@example.com');
    const theirs = await createBusiness(other, 'Theirs Cafe');

    // A different owner cannot read this business's rows.
    expect((await other.get(`/api/businesses/${mine.id}/customers`)).status).toBe(403);
    expect((await other.get(`/api/businesses/${mine.id}/customers/withdrawals`)).status).toBe(403);

    // Their own list is empty, and their totals do not include the other business's customer.
    const own = await other.get(`/api/businesses/${theirs.business.id}/customers`);
    expect(own.status).toBe(200);
    expect(own.body.total).toBe(0);
    expect(own.body.stats.total).toBe(0);
    expect(own.body.stats.eligible).toBe(0);

    const ownView = await h.agent.get(`/api/businesses/${mine.id}/customers`);
    expect(ownView.body.total).toBe(1);
    expect(ownView.body.stats.total).toBe(1);
    expect(ownView.body.stats.byBusiness).toHaveLength(1);
    expect(ownView.body.stats.byBusiness[0].id).toBe(mine.id);
  });

  it('scopes the admin totals to the filtered business', async () => {
    const first = await publishedBusiness('First Stats Cafe');
    await capture(first.slug, { phone: '9876500051' });
    const second = await publishedBusiness('Second Stats Cafe');
    await capture(second.slug, { phone: '9876500052' });

    const admin = request.agent(h.app);
    await admin.post('/api/auth/login').send(ADMIN);

    const all = await admin.get('/api/admin/customers');
    expect(all.body.stats.total).toBe(2);

    const scoped = await admin.get(`/api/admin/customers?businessId=${first.id}`);
    expect(scoped.body.stats.total).toBe(1);
    expect(scoped.body.total).toBe(1);
  });
});
