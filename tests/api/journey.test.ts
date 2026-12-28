import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { ADMIN, createBusiness, makeHarness, registerUser, TEST_PASSWORD, TEST_NEW_PASSWORD, type Harness } from '../helpers';

const PNG_1PX =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8AAAwAB/gEBhLuhAAAAAElFTkSuQmCC';

/** supertest does not buffer binary bodies by default; this reads them as a Buffer. */
async function binaryGet(agent: any, url: string): Promise<{ status: number; contentType: string; body: Buffer }> {
  const res = await agent
    .get(url)
    .buffer(true)
    .parse((response: any, cb: any) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
      response.on('end', () => cb(null, Buffer.concat(chunks)));
    });
  return { status: res.status, contentType: String(res.headers['content-type'] || ''), body: res.body as Buffer };
}

let h: Harness;
beforeEach(() => {
  h = makeHarness();
});

describe('public site', () => {
  it('serves the single plan and a demo page', async () => {
    const site = await h.agent.get('/api/public/site');
    expect(site.status).toBe(200);
    expect(site.body.plan.amountPaise).toBe(99900);
    expect(site.body.plan.trialDays).toBe(7);
    const demo = await h.agent.get('/api/public/demo');
    expect(demo.status).toBe(200);
    expect(demo.body.business.name).toBe('Royal Cafe');
    // The sample business carries no destinations on purpose: every seeded one led somewhere that
    // is not ours, a dead review page, an unregistered Instagram, or a WhatsApp chat with a stranger.
    expect(demo.body.destinations).toHaveLength(0);
  });
});

describe('core customer journey', () => {
  it('registers, creates a business, starts a trial, publishes, and serves the page', async () => {
    await registerUser(h.agent, 'owner@example.com');
    const created = await createBusiness(h.agent);
    const id = created.business.id as string;
    expect(created.qr.code).toMatch(/^TG/);
    expect(created.page.published).toBe(false);
    expect(created.destinations.map((d: any) => d.kind).sort()).toEqual(['google_review', 'instagram', 'whatsapp']);

    const beforePublish = await h.agent.get(`/api/public/b/${created.page.slug}`);
    expect(beforePublish.status).toBe(404);

    // Nothing in the dashboard is editable before the trial or a paid month exists.
    const blocked = await h.agent.patch(`/api/businesses/${id}`).send({ description: 'Nope' });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('subscription_required');

    const trial = await h.agent.post(`/api/businesses/${id}/billing/trial`).send({});
    expect(trial.status).toBe(201);
    expect(trial.body.entitlement.status).toBe('trialing');
    expect(trial.body.entitlement.entitled).toBe(true);
    expect(trial.body.entitlement.daysLeft).toBe(7);

    const published = await h.agent.post(`/api/businesses/${id}/publish`).send({ published: true });
    expect(published.status).toBe(200);
    expect(published.body.page.published).toBe(true);

    const page = await h.agent.get(`/api/public/b/${created.page.slug}`);
    expect(page.status).toBe(200);
    expect(page.body.business.name).toBe('Royal Cafe Test');
    expect(page.body.destinations.length).toBe(3);

    // QR resolves to the right business and records a privacy-safe scan.
    const scan = await h.agent
      .get(`/q/${created.qr.code}`)
      .set('user-agent', 'Mozilla/5.0 (Linux; Android 13; Pixel 7) Mobile')
      .redirects(0);
    expect(scan.status).toBe(302);
    expect(scan.headers.location).toContain(`/b/${created.page.slug}`);
    const scanId = new URL(scan.headers.location, 'http://localhost').searchParams.get('s');
    expect(scanId).toBeTruthy();

    const click = await h.agent
      .post('/api/public/events')
      .set('user-agent', 'Mozilla/5.0 (Linux; Android 13; Pixel 7) Mobile')
      .send({ slug: created.page.slug, destinationId: created.destinations[0].id, kind: 'google_review', scanId });
    expect(click.status).toBe(202);

    const overview = await h.agent.get(`/api/businesses/${id}/overview`);
    expect(overview.status).toBe(200);
    expect(overview.body.scans.total).toBe(1);
    expect(overview.body.clicks.total).toBe(1);
    expect(overview.body.topDestination.kind).toBe('google_review');

    const analytics = await h.agent.get(`/api/businesses/${id}/analytics?range=7d`);
    expect(analytics.status).toBe(200);
    expect(analytics.body.totals.scans).toBe(1);
    expect(analytics.body.devices[0]).toEqual({ device: 'mobile', count: 2 });
  });

  it('keeps the QR stable when destinations change', async () => {
    await registerUser(h.agent, 'stable@example.com');
    const created = await createBusiness(h.agent, 'Stable Salon');
    const id = created.business.id;
    await h.agent.post(`/api/businesses/${id}/billing/trial`).send({});
    const patched = await h.agent.patch(`/api/businesses/${id}`).send({ instagramUrl: 'https://instagram.com/new-handle' });
    expect(patched.status).toBe(200);
    const qr = await h.agent.get(`/api/businesses/${id}/qr`);
    expect(qr.body.code).toBe(created.qr.code);
    expect(patched.body.destinations.find((d: any) => d.kind === 'instagram').url).toContain('new-handle');
  });

  it('downloads PNG, SVG and print-ready PDF for the QR', async () => {
    await registerUser(h.agent, 'downloads@example.com');
    const created = await createBusiness(h.agent, 'Download Cafe');
    const id = created.business.id;
    const png = await binaryGet(h.agent, `/api/businesses/${id}/qr.png`);
    expect(png.status).toBe(200);
    expect(png.contentType).toContain('image/png');
    expect(png.body.subarray(1, 4).toString()).toBe('PNG');
    const svg = await binaryGet(h.agent, `/api/businesses/${id}/qr.svg`);
    expect(svg.body.toString()).toContain('<svg');
    const pdf = await binaryGet(h.agent, `/api/businesses/${id}/qr.pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
  });
});

describe('business naming', () => {
  it('keeps the display name exactly as typed and only suffixes the slug', async () => {
    await registerUser(h.agent, 'names@example.com');
    const first = await createBusiness(h.agent, 'Royal Cafe');
    expect(first.business.name).toBe('Royal Cafe');
    // A second owner with the same name gets a different slug, never a numbered display name.
    const other = request.agent(h.app);
    await registerUser(other as any, 'names-two@example.com');
    const second = await createBusiness(other as any, 'Royal Cafe');
    expect(second.business.name).toBe('Royal Cafe');
    expect(second.business.slug).not.toBe(first.business.slug);
    expect(second.page.slug).toMatch(/^royal-cafe-\d+$/);
    expect(second.business.name).not.toMatch(/\d{6,}/);
  });
});

describe('tenant isolation', () => {
  it('never lets one business read or change another', async () => {
    const a = request.agent(h.app);
    const b = request.agent(h.app);
    await registerUser(a as any, 'tenant-a@example.com');
    await registerUser(b as any, 'tenant-b@example.com');
    const businessA = await createBusiness(a as any, 'Alpha Cafe');

    for (const call of [
      b.get(`/api/businesses/${businessA.business.id}`),
      b.patch(`/api/businesses/${businessA.business.id}`).send({ description: 'hijack' }),
      b.get(`/api/businesses/${businessA.business.id}/qr`),
      b.get(`/api/businesses/${businessA.business.id}/analytics`),
      b.get(`/api/businesses/${businessA.business.id}/billing`),
    ]) {
      const res = await call;
      expect([403, 404]).toContain(res.status);
    }
    const list = await b.get('/api/businesses');
    expect(list.body.businesses).toHaveLength(0);
  });

  it('gives each business its own trial and its own subscription', async () => {
    await registerUser(h.agent, 'multi@example.com');
    const one = await createBusiness(h.agent, 'Business One');
    const two = await createBusiness(h.agent, 'Business Two');
    const t1 = await h.agent.post(`/api/businesses/${one.business.id}/billing/trial`).send({});
    expect(t1.status).toBe(201);
    const again = await h.agent.post(`/api/businesses/${one.business.id}/billing/trial`).send({});
    expect(again.status).toBe(409);
    const billingTwo = await h.agent.get(`/api/businesses/${two.business.id}/billing`);
    expect(billingTwo.body.entitlement.status).toBe('none');
    expect(billingTwo.body.entitlement.entitled).toBe(false);
  });

  it('locks the dashboard when the trial has ended but keeps the public page live', async () => {
    await registerUser(h.agent, 'expired@example.com');
    const created = await createBusiness(h.agent, 'Expired Cafe');
    const id = created.business.id;
    await h.agent.post(`/api/businesses/${id}/billing/trial`).send({});
    await h.agent.post(`/api/businesses/${id}/publish`).send({ published: true });
    h.db.run('UPDATE subscriptions SET trial_ends_at = ? WHERE business_id = ?', ['2020-01-01T00:00:00.000Z', id]);

    const read = await h.agent.get(`/api/businesses/${id}`);
    expect(read.status).toBe(200);
    expect(read.body.entitlement.status).toBe('expired');
    expect(read.body.entitlement.entitled).toBe(false);

    const write = await h.agent.patch(`/api/businesses/${id}`).send({ description: 'blocked' });
    expect(write.status).toBe(403);
    expect(write.body.error.code).toBe('subscription_required');

    const page = await h.agent.get(`/api/public/b/${created.page.slug}`);
    expect(page.status).toBe(200);
    const scan = await h.agent
      .get(`/q/${created.qr.code}`)
      .set('user-agent', 'Mozilla/5.0 (Linux; Android 13; Pixel 7) Mobile')
      .redirects(0);
    expect(scan.status).toBe(302);
  });
});

describe('UPI payments', () => {
  it('creates an intent with the live VPA, records it on the payment, and only an admin can verify', async () => {
    await registerUser(h.agent, 'paying@example.com');
    const created = await createBusiness(h.agent, 'Paying Cafe');
    const id = created.business.id;
    await h.agent.post(`/api/businesses/${id}/billing/trial`).send({});

    const intent = await h.agent.post(`/api/businesses/${id}/billing/intent`).send({});
    expect(intent.status).toBe(200);
    expect(intent.body.intent.payload.vpa).toBe('vicky876@fam');
    expect(intent.body.intent.payload.amount).toBe('999.00');
    expect(intent.body.intent.payload.note).toContain('TAPGROW');
    expect(intent.body.intent.qrDataUrl).toContain('data:image/png;base64,');

    const submit = await h.agent.post(`/api/businesses/${id}/billing/payments`).send({
      upiReference: '412345678901', intentId: intent.body.intent.id,
    });
    expect(submit.status).toBe(201);
    expect(submit.body.payment.status).toBe('submitted');
    expect(submit.body.payment.upiVpa).toBe('vicky876@fam');

    // A business can never mark itself paid.
    const billing = await h.agent.get(`/api/businesses/${id}/billing`);
    expect(billing.body.entitlement.entitled).toBe(true); // still in trial, not because of the claim
    expect(billing.body.subscription.status).toBe('trialing');
    const selfVerify = await h.agent.post(`/api/admin/payments/${submit.body.payment.id}/verify`).send({});
    expect(selfVerify.status).toBe(403);

    // Duplicate reference is refused.
    const dup = await h.agent.post(`/api/businesses/${id}/billing/payments`).send({ upiReference: '412345678901' });
    expect(dup.status).toBe(409);

    // Admin verifies and the paid month opens.
    const admin = request.agent(h.app);
    const login = await admin.post('/api/auth/login').send(ADMIN);
    expect(login.status).toBe(200);
    const pending = await admin.get('/api/admin/payments?status=submitted');
    expect(pending.body.payments).toHaveLength(1);
    expect(pending.body.payments[0].upiVpa).toBe('vicky876@fam');
    const verify = await admin.post(`/api/admin/payments/${submit.body.payment.id}/verify`).send({});
    expect(verify.status).toBe(200);
    expect(verify.body.payment.status).toBe('verified');
    expect(verify.body.payment.invoice_no).toMatch(/^TG\/\d{4}-\d{2}\/\d{4}$/);

    const after = await h.agent.get(`/api/businesses/${id}/billing`);
    expect(after.body.subscription.status).toBe('active');
    expect(after.body.entitlement.entitled).toBe(true);
    expect(after.body.payments[0].upiVpa).toBe('vicky876@fam');
    expect(after.body.payments[0].invoiceNo).toBe(verify.body.payment.invoice_no);

    const receipt = await binaryGet(h.agent, `/api/businesses/${id}/billing/invoices/${submit.body.payment.id}.pdf`);
    expect(receipt.status).toBe(200);
    expect(receipt.body.subarray(0, 5).toString()).toBe('%PDF-');

    const rejectVerified = await admin.post(`/api/admin/payments/${submit.body.payment.id}/reject`).send({ note: 'already verified' });
    expect(rejectVerified.status).toBe(409);
  });

  it('changes the receiving VPA without a rebuild and keeps old records truthful', async () => {
    await registerUser(h.agent, 'swap@example.com');
    const created = await createBusiness(h.agent, 'Swap Cafe');
    const id = created.business.id;
    await h.agent.post(`/api/businesses/${id}/billing/trial`).send({});

    const first = await h.agent.post(`/api/businesses/${id}/billing/intent`).send({});
    expect(first.body.intent.payload.vpa).toBe('vicky876@fam');
    await h.agent.post(`/api/businesses/${id}/billing/payments`).send({ upiReference: 'REF000001', intentId: first.body.intent.id });

    const admin = request.agent(h.app);
    await admin.post('/api/auth/login').send(ADMIN);
    await admin.put('/api/admin/settings').send({ key: 'upi_vpa', value: 'vicky.alt@okaxis' });

    const second = await h.agent.post(`/api/businesses/${id}/billing/intent`).send({});
    expect(second.body.intent.payload.vpa).toBe('vicky.alt@okaxis');
    await h.agent.post(`/api/businesses/${id}/billing/payments`).send({ upiReference: 'REF000002', intentId: second.body.intent.id });

    const billing = await h.agent.get(`/api/businesses/${id}/billing`);
    const refs = billing.body.payments.map((p: any) => [p.upiReference, p.upiVpa]);
    expect(refs).toContainEqual(['REF000001', 'vicky876@fam']);
    expect(refs).toContainEqual(['REF000002', 'vicky.alt@okaxis']);
    expect(billing.body.upi.payeeName).toBe('TapGrow');

    await admin.put('/api/admin/settings').send({ key: 'upi_vpa', value: 'vicky876@fam' });
  });

  it('fails loudly when no receiving VPA is configured', async () => {
    const previous = process.env.UPI_VPA;
    process.env.UPI_VPA = '';
    await registerUser(h.agent, 'novpa@example.com');
    const created = await createBusiness(h.agent, 'No VPA Cafe');
    const res = await h.agent.post(`/api/businesses/${created.business.id}/billing/intent`).send({});
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('not_configured');
    expect(res.body.error.details.missing).toContain('UPI_VPA');
    process.env.UPI_VPA = previous;
  });
});

describe('admin panel', () => {
  it('is closed to ordinary users and open to an administrator', async () => {
    await registerUser(h.agent, 'notadmin@example.com');
    const denied = await h.agent.get('/api/admin/stats');
    expect(denied.status).toBe(403);

    const admin = request.agent(h.app);
    await admin.post('/api/auth/login').send(ADMIN);
    const stats = await admin.get('/api/admin/stats');
    expect(stats.status).toBe(200);
    expect(stats.body.users).toBeGreaterThanOrEqual(2);
    expect(stats.body.demoBusinesses).toBe(3);
    const users = await admin.get('/api/admin/users');
    expect(users.body.users.some((u: any) => u.role === 'admin')).toBe(true);
    const logs = await admin.get('/api/admin/audit-logs');
    expect(logs.body.logs.length).toBeGreaterThan(0);
    const integrations = await admin.get('/api/admin/integrations');
    expect(integrations.body.integrations.razorpay.implemented).toBe(false);
    expect(integrations.body.integrations.payments.configured).toBe(true);
  });

  it('suspends a business and takes its public page down', async () => {
    await registerUser(h.agent, 'suspended@example.com');
    const created = await createBusiness(h.agent, 'Suspended Cafe');
    const id = created.business.id;
    await h.agent.post(`/api/businesses/${id}/billing/trial`).send({});
    await h.agent.post(`/api/businesses/${id}/publish`).send({ published: true });

    const admin = request.agent(h.app);
    await admin.post('/api/auth/login').send(ADMIN);
    const suspend = await admin.post(`/api/admin/businesses/${id}/suspend`).send({});
    expect(suspend.status).toBe(200);

    const page = await h.agent.get(`/api/public/b/${created.page.slug}`);
    expect(page.status).toBe(404);
    const blocked = await h.agent.patch(`/api/businesses/${id}`).send({ description: 'x' });
    expect(blocked.status).toBe(403);

    await admin.post(`/api/admin/businesses/${id}/reinstate`).send({});
    const back = await h.agent.get(`/api/public/b/${created.page.slug}`);
    expect(back.status).toBe(200);
  });
});

describe('auth', () => {
  it('rejects weak passwords and duplicate emails', async () => {
    const weak = await h.agent.post('/api/auth/register').send({ email: 'weak@example.com', password: 'short', fullName: 'Weak One' });
    expect(weak.status).toBe(400);
    await registerUser(h.agent, 'dup@example.com');
    const dup = await request(h.app).post('/api/auth/register').send({ email: 'dup@example.com', password: TEST_PASSWORD, fullName: 'Dup' });
    expect(dup.status).toBe(409);
  });

  it('resets a password through the admin link and revokes old sessions', async () => {
    // TapGrow sends no email, so the only way back in is the link an admin mints on the Users
    // screen. This is that flow end to end, including the part that matters: the old session dies.
    const owner = await registerUser(h.agent, 'reset@example.com');
    const admin = request.agent(h.app);
    await admin.post('/api/auth/login').send(ADMIN);
    const minted = await admin.post(`/api/admin/users/${owner.id}/password-reset`).send({});
    expect(minted.status).toBe(200);
    const token = /token=([A-Za-z0-9_-]+)/.exec(minted.body.url as string)![1];

    const confirm = await request(h.app).post('/api/auth/password-reset/confirm').send({ token, password: TEST_NEW_PASSWORD });
    expect(confirm.status).toBe(200);
    const oldLogin = await request(h.app).post('/api/auth/login').send({ email: 'reset@example.com', password: TEST_PASSWORD });
    expect(oldLogin.status).toBe(401);
    const newLogin = await request(h.app).post('/api/auth/login').send({ email: 'reset@example.com', password: TEST_NEW_PASSWORD });
    expect(newLogin.status).toBe(200);
    const reused = await request(h.app).post('/api/auth/password-reset/confirm').send({ token, password: `${TEST_NEW_PASSWORD}-reuse` });
    expect(reused.status).toBe(400);
    // The session that existed before the reset is gone.
    expect((await h.agent.get('/api/auth/me')).body.user ?? null).toBeNull();
  });

  it('does not send mail on signup and does not ask anyone to confirm an address', async () => {
    // The old flow wrote a verification token and a queued email. Neither happens now: an account
    // is simply an account, and the only recovery is the admin reset.
    const owner = await registerUser(h.agent, 'no-mail@example.com');
    const outbox = h.db.get("SELECT COUNT(*) AS c FROM email_outbox WHERE to_email = 'no-mail@example.com'")!;
    expect(Number(outbox.c)).toBe(0);
    const tokens = h.db.get("SELECT COUNT(*) AS c FROM auth_tokens WHERE profile_id = ?", [owner.id])!;
    expect(Number(tokens.c)).toBe(0);
    // Signing up still signs you in.
    expect((await h.agent.get('/api/auth/me')).body.user.email).toBe('no-mail@example.com');
  });
});

describe('uploads', () => {
  it('accepts a real PNG and rejects SVG', async () => {
    await registerUser(h.agent, 'logo@example.com');
    const svg = await h.agent.post('/api/uploads/logo').send({ dataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' });
    expect(svg.status).toBe(400);
    const png = await h.agent.post('/api/uploads/logo').send({ dataUrl: `data:image/png;base64,${PNG_1PX}` });
    expect(png.status).toBe(201);
    expect(png.body.url).toMatch(/^\/uploads\/.+\.png$/);
    const served = await h.agent.get(png.body.url);
    expect(served.status).toBe(200);
  });
});

describe('public landing page, opening hours and private feedback', () => {
  it('publishes cover, maps link and opening hours on the public page', async () => {
    await registerUser(h.agent, 'hours@example.com');
    const created = await createBusiness(h.agent, 'Hours Cafe');
    const id = created.business.id as string;
    await h.agent.post(`/api/businesses/${id}/billing/trial`).send({});
    const hours = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '10:00', close: '22:00', closed: day === 0 }));
    const patched = await h.agent
      .patch(`/api/businesses/${id}`)
      .send({ address: '12 Boring Road, Patna, Bihar 800001', openingHours: hours });
    expect(patched.status).toBe(200);
    await h.agent.post(`/api/businesses/${id}/publish`).send({ published: true });

    const page = await h.agent.get(`/api/public/b/${created.page.slug}`);
    expect(page.status).toBe(200);
    expect(page.body.openingHours).toHaveLength(7);
    expect(page.body.openingHours[0].closed).toBe(true);
    expect(page.body.mapsUrl).toContain('google.com/maps/search');
    expect(decodeURIComponent(page.body.mapsUrl)).toContain('Boring Road, Patna');
    expect(page.body.feedbackEnabled).toBe(true);

    await h.agent.patch(`/api/businesses/${id}`).send({ mapsUrl: 'https://maps.app.goo.gl/abc123' });
    const again = await h.agent.get(`/api/public/b/${created.page.slug}`);
    expect(again.body.mapsUrl).toBe('https://maps.app.goo.gl/abc123');
  });

  it('rejects malformed opening hours', async () => {
    await registerUser(h.agent, 'badhours@example.com');
    const created = await createBusiness(h.agent, 'Bad Hours');
    await h.agent.post(`/api/businesses/${created.business.id}/billing/trial`).send({});
    const bad = await h.agent
      .patch(`/api/businesses/${created.business.id}`)
      .send({ openingHours: [{ day: 9, open: '25:00', close: '9am' }] });
    expect(bad.status).toBe(400);
  });

  it('takes private feedback from the public page and keeps it private to that business', async () => {
    await registerUser(h.agent, 'fb-owner@example.com');
    const created = await createBusiness(h.agent, 'Feedback Cafe');
    const id = created.business.id as string;
    await h.agent.post(`/api/businesses/${id}/billing/trial`).send({});
    await h.agent.post(`/api/businesses/${id}/publish`).send({ published: true });

    const posted = await request(h.app).post('/api/public/feedback').send({
      slug: created.page.slug,
      name: 'A customer',
      phone: '919876500999',
      rating: 4,
      message: 'The filter coffee was great but the wait was long.',
    });
    expect(posted.status).toBe(201);

    const list = await h.agent.get(`/api/businesses/${id}/feedback`);
    expect(list.status).toBe(200);
    expect(list.body.feedback).toHaveLength(1);
    expect(list.body.feedback[0].status).toBe('new');
    const feedbackId = list.body.feedback[0].id as string;

    const resolved = await h.agent.patch(`/api/businesses/${id}/feedback/${feedbackId}`).send({ status: 'resolved' });
    expect(resolved.status).toBe(200);
    const reply = await h.agent.post(`/api/businesses/${id}/feedback/${feedbackId}/replies`).send({ body: 'Sorry about the wait.' });
    expect(reply.status).toBe(201);
    const after = await h.agent.get(`/api/businesses/${id}/feedback`);
    expect(after.body.feedback[0].status).toBe('resolved');
    expect(after.body.feedback[0].replies).toHaveLength(1);

    const other = request.agent(h.app);
    await registerUser(other as any, 'fb-other@example.com');
    const foreignList = await other.get(`/api/businesses/${id}/feedback`);
    expect([403, 404]).toContain(foreignList.status);
    const foreignPatch = await other.patch(`/api/businesses/${id}/feedback/${feedbackId}`).send({ status: 'read' });
    expect([403, 404]).toContain(foreignPatch.status);

    const tooShort = await request(h.app).post('/api/public/feedback').send({ slug: created.page.slug, message: 'ok' });
    expect(tooShort.status).toBe(400);
  });

  it('shows feedback to the administrator only', async () => {
    await registerUser(h.agent, 'fb-admin@example.com');
    const created = await createBusiness(h.agent, 'Admin Feedback Cafe');
    await h.agent.post(`/api/businesses/${created.business.id}/billing/trial`).send({});
    await h.agent.post(`/api/businesses/${created.business.id}/publish`).send({ published: true });
    await request(h.app).post('/api/public/feedback').send({ slug: created.page.slug, message: 'Please clean the tables.' });

    const denied = await h.agent.get('/api/admin/feedback');
    expect(denied.status).toBe(403);

    const admin = request.agent(h.app);
    const login = await admin.post('/api/auth/login').send({ email: ADMIN.email, password: ADMIN.password });
    expect(login.status).toBe(200);
    const all = await admin.get('/api/admin/feedback');
    expect(all.status).toBe(200);
    const row = all.body.feedback.find((f: any) => f.businessName === 'Admin Feedback Cafe');
    expect(row).toBeTruthy();
    const patched = await admin.patch(`/api/admin/feedback/${row.id}`).send({ status: 'read' });
    expect(patched.status).toBe(200);
  });
});

describe('referral programme', () => {
  it('earns a month for the referrer only after the referred business pays, and never touches reviews', async () => {
    await registerUser(h.agent, 'ref-a@example.com');
    const a = await createBusiness(h.agent, 'Referrer Cafe');
    const aId = a.business.id as string;
    const summary = await h.agent.get(`/api/businesses/${aId}/referrals`);
    expect(summary.status).toBe(200);
    expect(summary.body.code).toMatch(/^TG[A-Z0-9]{6}$/);
    expect(summary.body.link).toContain(`ref=${summary.body.code}`);

    const other = request.agent(h.app);
    await registerUser(other as any, 'ref-b@example.com');
    const b = await other.post('/api/businesses').send({
      name: 'Referred Cafe', category: 'cafe', instagramUrl: 'https://instagram.com/referred', referralCode: summary.body.code,
    });
    expect(b.status).toBe(201);
    const bId = b.body.business.id as string;
    await other.post(`/api/businesses/${bId}/billing/trial`).send({});

    // Signing up earns nothing yet.
    let mine = await h.agent.get(`/api/businesses/${aId}/referrals`);
    expect(mine.body.creditsAvailable).toBe(0);
    expect(mine.body.invited).toHaveLength(1);
    expect(mine.body.invited[0].status).toBe('signed_up');

    // An unknown code is ignored rather than rejected.
    const stranger = request.agent(h.app);
    await registerUser(stranger as any, 'ref-c@example.com');
    const c = await stranger.post('/api/businesses').send({ name: 'Stranger Cafe', category: 'cafe', instagramUrl: 'https://instagram.com/c', referralCode: 'TGNOPE00' });
    expect(c.status).toBe(201);

    // The reward lands only when the referred business actually pays.
    const intent = await other.post(`/api/businesses/${bId}/billing/intent`).send({});
    const pay = await other.post(`/api/businesses/${bId}/billing/payments`).send({ upiReference: '412345678902', intentId: intent.body.intent.id });
    expect(pay.status).toBe(201);
    const admin = request.agent(h.app);
    const login = await admin.post('/api/auth/login').send(ADMIN);
    expect(login.status).toBe(200);
    const verify = await admin.post(`/api/admin/payments/${pay.body.payment.id}/verify`).send({});
    expect(verify.status).toBe(200);

    mine = await h.agent.get(`/api/businesses/${aId}/referrals`);
    expect(mine.body.invited[0].status).toBe('rewarded');
    // The credit exists but is not spendable until an admin approves it.
    expect(mine.body.pendingApproval).toBe(1);
    expect(mine.body.creditsAvailable).toBe(0);

    await h.agent.post(`/api/businesses/${aId}/billing/trial`).send({});
    const adminApprove = request.agent(h.app);
    await adminApprove.post('/api/auth/login').send(ADMIN);
    const pendingRewards = await adminApprove.get('/api/admin/referrals');
    const credit = pendingRewards.body.rewards.find((c: any) => c.businessName === 'Referrer Cafe');
    expect((await adminApprove.post(`/api/admin/rewards/${credit.id}/approve`).send({})).status).toBe(200);
    const applied = await h.agent.post(`/api/businesses/${aId}/referrals/apply-credit`).send({});
    expect(applied.status).toBe(200);
    expect(applied.body.monthsAdded).toBe(1);
    expect(applied.body.entitlement.daysLeft).toBeGreaterThan(30);

    const none = await h.agent.post(`/api/businesses/${aId}/referrals/apply-credit`).send({});
    expect(none.status).toBe(400);
  });
});

describe('dashboard analytics from recorded events', () => {
  it('counts scans, unique visitors, review clicks and referral traffic from real rows only', async () => {
    await registerUser(h.agent, 'stats@example.com');
    const created = await createBusiness(h.agent, 'Stats Cafe');
    const id = created.business.id as string;
    await h.agent.post(`/api/businesses/${id}/billing/trial`).send({});
    await h.agent.post(`/api/businesses/${id}/publish`).send({ published: true });

    let stats = await h.agent.get(`/api/businesses/${id}/analytics?range=30d`);
    expect(stats.status).toBe(200);
    expect(stats.body.totals.scans).toBe(0);
    expect(stats.body.totals.visitors).toBe(0);
    expect(stats.body.totals.reviewClicks).toBe(0);
    expect(stats.body.referrals.visits).toBe(0);
    expect(stats.body.referrals.conversionRate).toBeNull();

    const qrCode = created.qr.code as string;
    const first = await h.agent.get(`/q/${qrCode}`);
    expect(first.status).toBe(302);
    const scanId = new URL(first.headers.location, 'http://x').searchParams.get('s')!;
    await h.agent.get(`/q/${qrCode}`);

    const review = created.destinations.find((d: any) => d.kind === 'google_review');
    await h.agent.post('/api/public/events').send({ slug: created.page.slug, destinationId: review.id, kind: 'google_review', scanId });
    await h.agent.post('/api/public/events').send({ slug: created.page.slug, destinationId: review.id, kind: 'google_review', scanId });

    const referrals = await h.agent.get(`/api/businesses/${id}/referrals`);
    const code = referrals.body.code as string;
    const visitOne = await h.agent.post('/api/public/referral-visit').send({ code });
    const visitTwo = await h.agent.post('/api/public/referral-visit').send({ code });
    expect(visitOne.body.recorded).toBe(true);
    expect(visitTwo.body.recorded).toBe(false);
    const unknownCode = await h.agent.post('/api/public/referral-visit').send({ code: 'TGNOSUCH' });
    expect(unknownCode.body.recorded).toBe(false);

    stats = await h.agent.get(`/api/businesses/${id}/analytics?range=30d`);
    expect(stats.body.totals.scans).toBe(2);
    expect(stats.body.totals.visitors).toBe(1);
    expect(stats.body.totals.clicks).toBe(2);
    expect(stats.body.totals.reviewClicks).toBe(2);
    expect(stats.body.referrals.visits).toBe(1);
    expect(stats.body.referrals.signups).toBe(0);
    expect(stats.body.referrals.conversionRate).toBe(0);
    expect(stats.body.referrals.monthsEarned).toBe(0);
    expect(stats.body.referrals.pendingRewards).toBe(0);

    const scan = h.db.get('SELECT visitor_hash FROM scan_events WHERE business_id = ? LIMIT 1', [id]);
    expect(String(scan!.visitor_hash)).toMatch(/^[a-f0-9]{20}$/);
    expect(h.db.all('PRAGMA table_info(scan_events)').map((c: any) => c.name)).not.toContain('ip');
  });
});

describe('admin referral controls', () => {
  it('holds a reward until an admin approves it, and can flag a fraudulent referral', async () => {
    await registerUser(h.agent, 'adminref-a@example.com');
    const a = await createBusiness(h.agent, 'Admin Ref Referrer');
    const aId = a.business.id as string;
    const summary = await h.agent.get(`/api/businesses/${aId}/referrals`);
    const code = summary.body.code as string;

    const other = request.agent(h.app);
    await registerUser(other as any, 'adminref-b@example.com');
    const b = await other.post('/api/businesses').send({
      name: 'Admin Ref Referred', category: 'cafe', instagramUrl: 'https://instagram.com/ar', referralCode: code,
    });
    const bId = b.body.business.id as string;
    await other.post(`/api/businesses/${bId}/billing/trial`).send({});
    const intent = await other.post(`/api/businesses/${bId}/billing/intent`).send({});
    const pay = await other.post(`/api/businesses/${bId}/billing/payments`).send({ upiReference: '412345678903', intentId: intent.body.intent.id });

    const admin = request.agent(h.app);
    await admin.post('/api/auth/login').send(ADMIN);
    await admin.post(`/api/admin/payments/${pay.body.payment.id}/verify`).send({});

    await h.agent.post(`/api/businesses/${aId}/billing/trial`).send({});
    let mine = await h.agent.get(`/api/businesses/${aId}/referrals`);
    expect(mine.body.pendingApproval).toBe(1);
    expect(mine.body.creditsAvailable).toBe(0);
    const blocked = await h.agent.post(`/api/businesses/${aId}/referrals/apply-credit`).send({});
    expect(blocked.status).toBe(400);

    const list = await admin.get('/api/admin/referrals');
    expect(list.status).toBe(200);
    const reward = list.body.rewards.find((c: any) => c.businessName === 'Admin Ref Referrer');
    expect(reward.status).toBe('pending');
    const approved = await admin.post(`/api/admin/rewards/${reward.id}/approve`).send({});
    expect(approved.status).toBe(200);

    mine = await h.agent.get(`/api/businesses/${aId}/referrals`);
    expect(mine.body.creditsAvailable).toBe(1);
    const applied = await h.agent.post(`/api/businesses/${aId}/referrals/apply-credit`).send({});
    expect(applied.status).toBe(200);

    const referral = list.body.referrals.find((r: any) => r.referrerName === 'Admin Ref Referrer');
    const flagged = await admin.post(`/api/admin/referrals/${referral.id}/flag`).send({ reason: 'Same owner as the referrer' });
    expect(flagged.status).toBe(200);
    const after = await admin.get('/api/admin/referrals');
    expect(after.body.referrals.find((r: any) => r.id === referral.id).flaggedReason).toBe('Same owner as the referrer');

    const off = await admin.patch(`/api/admin/businesses/${aId}/referrals`).send({ enabled: false });
    expect(off.status).toBe(200);
    const third = request.agent(h.app);
    await registerUser(third as any, 'adminref-c@example.com');
    await third.post('/api/businesses').send({ name: 'Admin Ref Third', category: 'cafe', instagramUrl: 'https://instagram.com/ar3', referralCode: code });
    const finalList = await admin.get('/api/admin/referrals');
    expect(finalList.body.referrals.filter((r: any) => r.referrerName === 'Admin Ref Referrer')).toHaveLength(1);

    const denied = await h.agent.get('/api/admin/referrals');
    expect(denied.status).toBe(403);
  });
});

describe('section 7 security checks', () => {
  it('refuses every business-scoped read and write to another owner', async () => {
    await registerUser(h.agent, 'owner-a@example.com');
    const mine = await createBusiness(h.agent, 'Isolation Cafe A');
    const id = mine.business.id as string;
    await h.agent.post(`/api/businesses/${id}/billing/trial`).send({});
    const stranger = request.agent(h.app);
    await registerUser(stranger as any, 'owner-b@example.com');

    const reads = [
      `/api/businesses/${id}`,
      `/api/businesses/${id}/overview`,
      `/api/businesses/${id}/analytics?range=7d`,
      `/api/businesses/${id}/referrals`,
      `/api/businesses/${id}/feedback`,
      `/api/businesses/${id}/tickets`,
      `/api/businesses/${id}/billing`,
      `/api/businesses/${id}/destinations`,
      `/api/businesses/${id}/qr.png`,
    ];
    for (const path of reads) {
      const res = await stranger.get(path);
      expect([403, 404], `${path} leaked to another owner (${res.status})`).toContain(res.status);
    }

    const writes = [
      stranger.patch(`/api/businesses/${id}`).send({ name: 'Hijacked' }),
      stranger.post(`/api/businesses/${id}/publish`).send({ published: false }),
      stranger.post(`/api/businesses/${id}/billing/trial`).send({}),
      stranger.post(`/api/businesses/${id}/referrals/apply-credit`).send({}),
    ];
    for (const pending of writes) {
      const res = await pending;
      expect([403, 404], `a write to another owner's business was allowed (${res.status})`).toContain(res.status);
    }
  });

  it('rejects an oversized upload and keeps the size limit server-side', async () => {
    await registerUser(h.agent, 'big@example.com');
    const big = Buffer.alloc(600 * 1024, 1);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(big, 0);
    const res = await h.agent.post('/api/uploads/logo').send({ dataUrl: `data:image/png;base64,${big.toString('base64')}` });
    expect(res.status).toBe(400);
    expect(String(res.body.error?.message || '')).toMatch(/larger than/i);
  });

  it('never lets a client set its own reward or referral credit', async () => {
    await registerUser(h.agent, 'maths@example.com');
    const created = await createBusiness(h.agent, 'Maths Cafe');
    const id = created.business.id as string;
    await h.agent.post(`/api/businesses/${id}/billing/trial`).send({});
    const patched = await h.agent.patch(`/api/businesses/${id}`).send({ monthsEarned: 12, creditsAvailable: 12, referralMonths: 12 });
    expect(patched.status).toBe(200);
    const summary = await h.agent.get(`/api/businesses/${id}/referrals`);
    expect(summary.body.monthsEarned).toBe(0);
    expect(summary.body.creditsAvailable).toBe(0);
    const applied = await h.agent.post(`/api/businesses/${id}/referrals/apply-credit`).send({});
    expect(applied.status).toBe(400);
  });
});

describe('signing in after signing up', () => {
  const password = TEST_PASSWORD;

  it('signs up, throws the session away, and signs in again', async () => {
    const email = 'comeback@example.com';
    await registerUser(h.agent, email, password);
    // A fresh agent is the app after it was closed and reopened: no session cookie at all.
    const reopened = request.agent(h.app);
    const me = await reopened.get('/api/auth/me');
    expect(me.body.user).toBeNull();
    const res = await reopened.post('/api/auth/login').send({ email, password });
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(email);
  });

  it('ignores spaces around the password at signup and at sign-in', async () => {
    const email = 'spaced@example.com';
    await registerUser(h.agent, email, `  ${password}  `);
    const reopened = request.agent(h.app);
    const res = await reopened.post('/api/auth/login').send({ email, password: `${password} ` });
    expect(res.status).toBe(200);
  });

  it('still refuses a wrong password', async () => {
    const email = 'wrongpass@example.com';
    await registerUser(h.agent, email, password);
    const reopened = request.agent(h.app);
    const res = await reopened.post('/api/auth/login').send({ email, password: `${TEST_PASSWORD}-wrong` });
    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe('Email or password is incorrect.');
  });

  it('finds the account whatever case the email is typed in', async () => {
    const email = 'case@example.com';
    await registerUser(h.agent, email, password);
    const reopened = request.agent(h.app);
    const res = await reopened.post('/api/auth/login').send({ email: '  CaSe@Example.COM ', password });
    expect(res.status).toBe(200);
  });
});

describe('whatsapp connections', () => {
  it('lists every business, refuses a connection without a number or approved templates, and records one', async () => {
    await registerUser(h.agent, 'wa-owner@example.com');
    const created = await createBusiness(h.agent, 'Wa Cafe');
    const id = created.business.id as string;

    const admin = request.agent(h.app);
    await admin.post('/api/auth/login').send(ADMIN);

    const list = await admin.get('/api/admin/whatsapp');
    expect(list.status).toBe(200);
    const row = list.body.connections.find((c: any) => c.businessId === id);
    expect(row).toBeTruthy();
    expect(row.connection).toBeNull();
    expect(list.body.summary.businesses).toBeGreaterThan(0);

    const noNumber = await admin.put(`/api/admin/whatsapp/${id}`).send({ status: 'connected', templateStatus: 'approved' });
    expect(noNumber.status).toBe(400);

    const noTemplate = await admin.put(`/api/admin/whatsapp/${id}`).send({ number: '919876500999', status: 'connected', templateStatus: 'none' });
    expect(noTemplate.status).toBe(400);

    const pending = await admin.put(`/api/admin/whatsapp/${id}`).send({ number: '919876500999', status: 'pending', templateStatus: 'submitted' });
    expect(pending.status).toBe(200);

    const connected = await admin.put(`/api/admin/whatsapp/${id}`).send({ status: 'connected', templateStatus: 'approved' });
    expect(connected.status).toBe(200);

    const after = await admin.get('/api/admin/whatsapp');
    const updated = after.body.connections.find((c: any) => c.businessId === id);
    expect(updated.connection.status).toBe('connected');
    expect(updated.connection.number).toBe('919876500999');
    expect(updated.connection.templateStatus).toBe('approved');
    expect(updated.connection.connectedAt).toBeTruthy();

    const denied = await h.agent.get('/api/admin/whatsapp');
    expect(denied.status).toBe(403);
  });
});

describe('campaigns, dry run only', () => {
  it('counts the audience by consent and previews without sending', async () => {
    await registerUser(h.agent, 'camp-owner@example.com');
    const created = await createBusiness(h.agent, 'Campaign Cafe');
    const id = created.business.id as string;
    const slug = created.page.slug as string;
    // Capture only works on a published page, which is the rule the product enforces.
    await h.agent.post(`/api/businesses/${id}/billing/trial`).send({});
    const published = await h.agent.post(`/api/businesses/${id}/publish`).send({ published: true });
    expect(published.status).toBe(200);

    // Three captures: one WhatsApp consent, one SMS only, one with both.
    const capture = (phone: string, consent: Record<string, boolean>, day?: number, month?: number) =>
      request(h.app).post('/api/public/customers').send({
        slug, fullName: 'Customer ' + phone.slice(-4), phone, consent,
        birthDay: day ?? null, birthMonth: month ?? null,
      });

    const first = await capture('9876500101', { whatsapp: true });
    const second = await capture('9876500102', { sms: true });
    const third = await capture('9876500103', { whatsapp: true, sms: true }, 14, 3);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(second.status).toBe(201);
    expect(third.status).toBe(201);

    const admin = request.agent(h.app);
    await admin.post('/api/auth/login').send(ADMIN);

    const audience = await admin.get(`/api/admin/campaigns/audience?businessId=${id}&kind=festival`);
    expect(audience.status).toBe(200);
    expect(audience.body.audience.total).toBe(3);
    expect(audience.body.audience.whatsappOnly).toBe(1);
    expect(audience.body.audience.smsOnly).toBe(1);
    expect(audience.body.audience.both).toBe(1);
    expect(audience.body.audience.reachable).toBe(2);
    expect(audience.body.audience.forKind).toBe(2);

    const birthday = await admin.get(`/api/admin/campaigns/audience?businessId=${id}&kind=birthday`);
    expect(birthday.body.audience.forKind).toBe(1);

    const preview = await admin.post('/api/admin/campaigns/preview').send({
      businessId: id, kind: 'festival', body: 'Hi {{name}}, {{business}} says hello.',
    });
    expect(preview.status).toBe(200);
    expect(preview.body.count).toBe(2);
    expect(preview.body.recipients).toHaveLength(2);
    expect(preview.body.recipients[0].rendered).toContain('Campaign Cafe');

    const draft = await admin.post('/api/admin/campaigns').send({ businessId: id, kind: 'festival', name: 'Diwali', body: 'Hi {{name}}' });
    expect(draft.status).toBe(201);
    expect(draft.body.campaign.status).toBe('draft');

    const denied = await h.agent.get(`/api/admin/campaigns/audience?businessId=${id}&kind=festival`);
    expect(denied.status).toBe(403);
  });
});

describe('message wallet and queue', () => {
  it('tops up, queues a campaign, blocks it while the business is not connected, and spends nothing', async () => {
    await registerUser(h.agent, 'wallet-owner@example.com');
    const created = await createBusiness(h.agent, 'Wallet Cafe');
    const id = created.business.id as string;
    const slug = created.page.slug as string;
    await h.agent.post(`/api/businesses/${id}/billing/trial`).send({});
    await h.agent.post(`/api/businesses/${id}/publish`).send({ published: true });

    await request(h.app).post('/api/public/customers').send({ slug, fullName: 'Wallet One', phone: '9876500301', consent: { whatsapp: true } });
    await request(h.app).post('/api/public/customers').send({ slug, fullName: 'Wallet Two', phone: '9876500302', consent: { whatsapp: true } });

    const admin = request.agent(h.app);
    await admin.post('/api/auth/login').send(ADMIN);

    const before = await admin.get(`/api/admin/whatsapp/wallet?businessId=${id}`);
    expect(before.status).toBe(200);
    expect(before.body.wallet.balance).toBe(0);
    expect(before.body.wallet.costPaise).toBeGreaterThan(0);

    const topped = await admin.post('/api/admin/whatsapp/wallet').send({ businessId: id, messages: 25, note: 'opening balance' });
    expect(topped.status).toBe(201);
    expect(topped.body.wallet.balance).toBe(25);
    expect(topped.body.wallet.entries[0].reason).toBe('top_up');

    const draft = await admin.post('/api/admin/campaigns').send({ businessId: id, kind: 'festival', name: 'Diwali', body: 'Hi {{name}}' });
    expect(draft.status).toBe(201);

    // Not connected yet: every row is blocked, and the balance is untouched.
    const queued = await admin.post(`/api/admin/campaigns/${draft.body.campaign.id}/queue`);
    expect(queued.status).toBe(201);
    expect(queued.body.connected).toBe(false);
    expect(queued.body.queued).toBe(0);
    expect(queued.body.blocked).toBe(2);
    expect(queued.body.wouldSpendPaise).toBe(0);
    expect(queued.body.rows[0].reason).toMatch(/not connected/i);

    const after = await admin.get(`/api/admin/whatsapp/wallet?businessId=${id}`);
    expect(after.body.wallet.balance).toBe(25);

    // Queueing the same campaign twice is refused rather than double-counted.
    const again = await admin.post(`/api/admin/campaigns/${draft.body.campaign.id}/queue`);
    expect(again.status).toBe(400);

    const denied = await h.agent.post('/api/admin/whatsapp/wallet').send({ businessId: id, messages: 10 });
    expect(denied.status).toBe(403);
  });
});

describe('win-back and loyalty mean what they say', () => {
  it('filters win-back by the lapsed window, counts the no-visit group, and picks returning customers for loyalty', async () => {
    await registerUser(h.agent, 'winback-owner@example.com');
    const created = await createBusiness(h.agent, 'Winback Cafe');
    const id = created.business.id as string;
    const slug = created.page.slug as string;
    await h.agent.post(`/api/businesses/${id}/billing/trial`).send({});
    await h.agent.post(`/api/businesses/${id}/publish`).send({ published: true });

    const capture = (phone: string, name: string) =>
      request(h.app).post('/api/public/customers').send({ slug, fullName: name, phone, consent: { whatsapp: true } });

    await capture('9876500401', 'Recent Visitor');
    await capture('9876500402', 'Old Visitor');
    await capture('9876500403', 'Repeat Visitor');
    await capture('9876500403', 'Repeat Visitor'); // second capture: a recorded return
    await capture('9876500404', 'Never Came Back');

    // The old visitor last came in 60 days ago; the fourth was added 90 days ago and never captured
    // again, so there is no recorded visit at all.
    const old = h.db.get("SELECT id FROM customers WHERE phone_e164 = ?", ['+919876500402']);
    h.db.run('UPDATE customers SET last_capture_at = ? WHERE id = ?', [new Date(Date.now() - 60 * 86400000).toISOString(), old!.id]);
    const never = h.db.get("SELECT id FROM customers WHERE phone_e164 = ?", ['+919876500404']);
    h.db.run('UPDATE customers SET last_capture_at = NULL, created_at = ? WHERE id = ?', [
      new Date(Date.now() - 90 * 86400000).toISOString(), never!.id,
    ]);

    const admin = request.agent(h.app);
    await admin.post('/api/auth/login').send(ADMIN);

    const festival = await admin.get(`/api/admin/campaigns/audience?businessId=${id}&kind=festival`);
    expect(festival.body.audience.forKind).toBe(4);

    const winback = await admin.get(`/api/admin/campaigns/audience?businessId=${id}&kind=win_back&lapsedDays=30`);
    expect(winback.body.audience.winbackDays).toBe(30);
    // The 60-day-old visitor is lapsed, and so is the customer added 90 days ago with no visit since;
    // the two recent captures are not.
    expect(winback.body.audience.lapsed).toBe(2);
    expect(winback.body.audience.lapsedWithoutVisit).toBe(1);
    expect(winback.body.audience.forKind).toBe(2);

    const wider = await admin.get(`/api/admin/campaigns/audience?businessId=${id}&kind=win_back&lapsedDays=3650`);
    expect(wider.body.audience.lapsed).toBe(0);

    const loyalty = await admin.get(`/api/admin/campaigns/audience?businessId=${id}&kind=loyalty`);
    expect(loyalty.body.audience.returning).toBe(1);
    expect(loyalty.body.audience.forKind).toBe(1);

    const preview = await admin.post('/api/admin/campaigns/preview').send({
      businessId: id, kind: 'win_back', body: 'Hi {{name}}', lapsedDays: 30,
    });
    expect(preview.body.count).toBe(2);
    expect(preview.body.recipients.map((r: any) => r.name).sort()).toEqual(['Never Came Back', 'Old Visitor']);

    const saved = await admin.put('/api/admin/campaigns/settings').send({ businessId: id, winbackDays: 45 });
    expect(saved.status).toBe(200);
    expect(saved.body.winbackDays).toBe(45);
    const after = await admin.get(`/api/admin/campaigns/audience?businessId=${id}&kind=win_back`);
    expect(after.body.audience.winbackDays).toBe(45);
  });
});

describe('campaign copy comes from the library', () => {
  it('offers frames for the kind, hides the offer frames without an offer, and renders the discount as a percentage', async () => {
    await registerUser(h.agent, 'copy-owner@example.com');
    const created = await createBusiness(h.agent, 'Copy Cafe');
    const id = created.business.id as string;
    const slug = created.page.slug as string;
    await h.agent.post(`/api/businesses/${id}/billing/trial`).send({});
    await h.agent.post(`/api/businesses/${id}/publish`).send({ published: true });

    const admin = request.agent(h.app);
    await admin.post('/api/auth/login').send(ADMIN);

    const noOffer = await admin.get(`/api/admin/campaigns/copy?businessId=${id}&kind=festival&occasion=Diwali`);
    expect(noOffer.status).toBe(200);
    expect(noOffer.body.source).toBe('library');
    expect(noOffer.body.suggestions.length).toBeGreaterThan(0);
    for (const s of noOffer.body.suggestions) expect(s).not.toContain('{{offer}}');

    // Turn the offer on: the offer frames appear.
    await h.agent.patch(`/api/businesses/${id}/capture-offer`).send({ enabled: true, percent: 20, expiryDays: 7 });
    const withOffer = await admin.get(`/api/admin/campaigns/copy?businessId=${id}&kind=festival&occasion=Diwali`);
    expect(withOffer.body.suggestions.some((s: string) => s.includes('{{offer}}'))).toBe(true);

    // The offer variable renders as the customer's discount, never as their ticket code.
    await request(h.app).post('/api/public/customers').send({ slug, fullName: 'Copy One', phone: '9876500501', consent: { whatsapp: true } });
    const preview = await admin.post('/api/admin/campaigns/preview').send({
      businessId: id, kind: 'festival', body: 'Hi {{name}}, {{offer}} off at {{business}}.',
    });
    expect(preview.status).toBe(200);
    expect(preview.body.recipients[0].rendered).toContain('20% off at Copy Cafe');
    expect(preview.body.recipients[0].rendered).not.toMatch(/[A-Z0-9]{6} off at/);
  });
});
