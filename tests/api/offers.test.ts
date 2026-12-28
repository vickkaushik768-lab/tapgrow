import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createBusiness, makeHarness, registerUser, type Harness } from '../helpers';
import { CONSENT_NOTICE, consentCopy, consentHash } from '../../server/src/services/consent';
import { resetCaptureThrottle } from '../../server/src/services/customers';
import { deriveOfferCode, offerWording } from '../../server/src/services/offers';

/**
 * The capture offer: a discount the owner sets, and the code that makes it real.
 *
 * The rules being protected here:
 *   - off is the default, and off has to behave exactly like the page did before offers existed;
 *   - the discount is never the price of a marketing tick, so a customer who ticks nothing still
 *     gets a code;
 *   - the offer live at signup is frozen onto the customer and their evidence, so raising the
 *     percent next week cannot rewrite what an earlier customer was promised;
 *   - the code is not derived from the phone number in any way a customer could reverse.
 *
 * All numbers are fictional (the 98765xxxxx range).
 */

let h: Harness;
let seq = 0;

beforeEach(() => {
  h = makeHarness();
  resetCaptureThrottle();
});

async function publishedBusiness(name = 'Offer Cafe') {
  seq += 1;
  await registerUser(h.agent, `offer${seq}@example.com`);
  const created = await createBusiness(h.agent, name);
  const id = created.business.id as string;
  await h.agent.post(`/api/businesses/${id}/billing/trial`).send({});
  await h.agent.post(`/api/businesses/${id}/publish`).send({ published: true });
  return { id, slug: created.page.slug as string, name };
}

function setOffer(businessId: string, body: Record<string, unknown>) {
  return h.agent.patch(`/api/businesses/${businessId}/capture-offer`).send(body);
}

function capture(slug: string, body: Record<string, unknown> = {}) {
  return h.agent
    .post('/api/public/customers')
    .send({ slug, fullName: 'Asha Devi', phone: '98765 43210', ...body });
}

function landing(slug: string) {
  return h.agent.get(`/api/public/b/${slug}`);
}

function customerRow(businessId: string, phone = '+919876543210') {
  return h.db.get('SELECT * FROM customers WHERE business_id = ? AND phone_e164 = ?', [businessId, phone]) as any;
}

function consentRows(customerId: string) {
  return h.db.all('SELECT * FROM customer_consents WHERE customer_id = ? ORDER BY channel', [customerId]) as any[];
}

describe('a business with no offer', () => {
  it('is off by default and the public page says nothing about a discount', async () => {
    const { id, slug } = await publishedBusiness();
    const detail = await h.agent.get(`/api/businesses/${id}`);
    expect(detail.body.captureOffer).toMatchObject({ enabled: false, percent: 20 });

    const page = await landing(slug);
    expect(page.body.captureOffer).toBeNull();
  });

  it('captures exactly as before: no code, no offer text in the evidence', async () => {
    const { id, slug } = await publishedBusiness();
    const res = await capture(slug, { consent: { whatsapp: true } });
    expect(res.status).toBe(201);
    expect(res.body.offer).toBeNull();

    const row = customerRow(id);
    expect(row.offer_code).toBeNull();
    const evidence = consentRows(row.id);
    expect(evidence).toHaveLength(2);
    for (const row of evidence) {
      expect(row.offer_text).toBe('');
      // The hash is the one this wording produced before offers existed.
      expect(row.policy_hash).toBe(consentHash(consentCopy(row.channel).text, CONSENT_NOTICE));
    }
  });
});

describe('the owner sets the offer', () => {
  it('turns on at twenty percent by default and shows the wording back', async () => {
    const { id, slug, name } = await publishedBusiness('Chai Junction');
    const res = await setOffer(id, { enabled: true });
    expect(res.status).toBe(200);
    expect(res.body.captureOffer).toMatchObject({ enabled: true, percent: 20 });
    expect(res.body.captureOffer.preview).toContain('20% off your next order');

    const page = await landing(slug);
    expect(page.body.captureOffer).toEqual({
      percent: 20,
      headline: '20% off your next order',
      note: expect.stringContaining('optional'),
    });
    expect(page.body.captureOffer.note).not.toContain(name);
  });

  it('takes any whole percent from 5 to 90 and refuses the rest', async () => {
    const { id } = await publishedBusiness();
    for (const percent of [5, 12, 30, 90]) {
      const ok = await setOffer(id, { enabled: true, percent });
      expect(ok.status).toBe(200);
      expect(ok.body.captureOffer.percent).toBe(percent);
    }
    for (const percent of [0, 4, 91, 100, 12.5, -20]) {
      const bad = await setOffer(id, { enabled: true, percent });
      expect(bad.status).toBe(400);
    }
    // And the last good value is still what is stored: a rejected save changes nothing.
    const detail = await h.agent.get(`/api/businesses/${id}`);
    expect(detail.body.captureOffer.percent).toBe(90);
  });

  it('is not something another owner can change', async () => {
    const { id } = await publishedBusiness();
    await registerUser(h.agent, 'someone-else@example.com');
    const res = await setOffer(id, { enabled: true, percent: 50 });
    expect([403, 404]).toContain(res.status);
    const detail = await h.agent.get(`/api/businesses/${id}`);
    expect([403, 404]).toContain(detail.status);
  });

  it('switching it off takes the offer off the page and off new captures', async () => {
    const { id, slug } = await publishedBusiness();
    await setOffer(id, { enabled: true, percent: 25 });
    await setOffer(id, { enabled: false });
    expect((await landing(slug)).body.captureOffer).toBeNull();

    const res = await capture(slug);
    expect(res.body.offer).toBeNull();
    expect(customerRow(id).offer_code).toBeNull();
  });
});

describe('the code a customer shows', () => {
  it('comes back with a capture and is short enough to read out', async () => {
    const { id, slug } = await publishedBusiness();
    await setOffer(id, { enabled: true, percent: 20 });
    const res = await capture(slug);
    expect(res.status).toBe(201);
    expect(res.body.offer.percent).toBe(20);
    expect(res.body.offer.code).toMatch(/^[ACDEFGHJKLMNPQRTUVWXY34679]{6}$/);
    expect(customerRow(id).offer_code).toBe(res.body.offer.code);
  });

  it('is given even when the customer ticks nothing, so the discount is not the price of consent', async () => {
    const { id, slug } = await publishedBusiness();
    await setOffer(id, { enabled: true, percent: 30 });
    const res = await capture(slug, { consent: { whatsapp: false, sms: false } });
    expect(res.body.offer.code).toBeTruthy();

    const row = customerRow(id);
    expect(row.marketing_eligible).toBe(0);
    expect(row.whatsapp_marketing_consent).toBe(0);
    expect(row.offer_code).toBe(res.body.offer.code);
  });

  it('is the same code when the same customer comes back', async () => {
    const { id, slug } = await publishedBusiness();
    await setOffer(id, { enabled: true, percent: 20 });
    const first = await capture(slug);
    const second = await capture(slug, { consent: { whatsapp: true } });
    expect(second.body.offer.code).toBe(first.body.offer.code);
    // Nothing in the answer says whether this number was seen before.
    expect(first.body.offer).not.toHaveProperty('existing');
    expect(second.body.offer).not.toHaveProperty('existing');
    expect(second.body.message).toBe(first.body.message);
  });

  it('still answers a removed customer with a code, without saying they were removed', async () => {
    const { id, slug } = await publishedBusiness();
    await setOffer(id, { enabled: true, percent: 20 });
    const first = await capture(slug, { consent: { whatsapp: true } });
    await h.agent.post('/api/public/customers/withdrawal').send({ slug, phone: '9876543210' });
    const again = await capture(slug, { consent: { whatsapp: true } });
    expect(again.status).toBe(201);
    expect(again.body.offer.code).toBe(first.body.offer.code);
    expect(customerRow(id).unsubscribed_at).toBeTruthy();
  });

  it('answers a first capture and a repeat capture identically, byte for byte', async () => {
    // The earlier suite closed this leak for new, known and removed numbers; the offer response must
    // not reopen it by carrying a flag, a different shape or a different message.
    const { id, slug } = await publishedBusiness();
    await setOffer(id, { enabled: true, percent: 20 });

    const first = await capture(slug, { phone: '9876500051' });
    const second = await capture(slug, { phone: '9876500051' });
    expect(second.status).toBe(first.status);
    expect(JSON.stringify(second.body)).toBe(JSON.stringify(first.body));
    // The ticket carries its own expiry and state now, and a repeat capture hands back the same one.
    expect(Object.keys(second.body.offer).sort()).toEqual(['code', 'expiresAt', 'issuedAt', 'percent', 'redeemedAt', 'state']);

    // A number that has never been seen gets the same shape and the same message. Only the customer
    // id differs, and that is a fresh identifier rather than a fact about the number.
    const stranger = await capture(slug, { phone: '9876500052' });
    expect(Object.keys(stranger.body).sort()).toEqual(Object.keys(first.body).sort());
    expect(Object.keys(stranger.body.offer).sort()).toEqual(['code', 'expiresAt', 'issuedAt', 'percent', 'redeemedAt', 'state']);
    expect(stranger.body.message).toBe(first.body.message);
    expect(customerRow(id, '+919876500051').offer_code).toBe(first.body.offer.code);
  });

  it('reports the percent the code was issued at, not the one live now', async () => {
    const { id, slug } = await publishedBusiness();
    await setOffer(id, { enabled: true, percent: 10 });
    const first = await capture(slug);
    expect(first.body.offer.percent).toBe(10);

    // The owner raises it. The customer's code and its percent do not move, and the answer says
    // nothing about whether this number had been seen before.
    await setOffer(id, { enabled: true, percent: 30 });
    const again = await capture(slug);
    expect(again.body.offer.code).toBe(first.body.offer.code);
    expect(again.body.offer.percent).toBe(10);
    expect(again.body.offer).not.toHaveProperty('existing');
    expect(customerRow(id).offer_percent).toBe(10);
  });

  it('is unique per customer and cannot be worked back from the number', async () => {
    const { id, slug } = await publishedBusiness();
    await setOffer(id, { enabled: true, percent: 20 });
    const a = await capture(slug, { phone: '9876500001' });
    const b = await capture(slug, { phone: '9876500002' });
    expect(a.body.offer.code).not.toBe(b.body.offer.code);

    // Nothing about the phone survives into the code, and a second business gives a different one
    // for the same person.
    const codes = h.db.all('SELECT offer_code FROM customers WHERE business_id = ?', [id]).map((r: any) => r.offer_code);
    expect(codes.join('')).not.toContain('98765');
    const other = await publishedBusiness('Second Cafe');
    await setOffer(other.id, { enabled: true, percent: 20 });
    const samePhone = await capture(other.slug, { phone: '9876500001' });
    expect(samePhone.body.offer.code).not.toBe(a.body.offer.code);
  });

  it('derives deterministically from the secret, so it is reproducible but not guessable', () => {
    const code = deriveOfferCode('business-1', 'customer-1');
    expect(deriveOfferCode('business-1', 'customer-1')).toBe(code);
    expect(deriveOfferCode('business-1', 'customer-2')).not.toBe(code);
    expect(deriveOfferCode('business-2', 'customer-1')).not.toBe(code);
  });
});

describe('the offer is frozen into the evidence', () => {
  it('records the exact wording and percent with the consent', async () => {
    const { id, slug, name } = await publishedBusiness('Chai Junction');
    await setOffer(id, { enabled: true, percent: 25 });
    await capture(slug, { consent: { whatsapp: true } });

    const row = customerRow(id);
    const evidence = consentRows(row.id).find((c) => c.channel === 'whatsapp')!;
    const wording = offerWording(name, 25, 'off your next order');
    expect(evidence.offer_text).toBe(wording.text);
    expect(evidence.offer_percent).toBe(25);
    // The hash covers the offer, so the wording cannot be swapped later and still verify.
    expect(evidence.policy_hash).toBe(consentHash(consentCopy('whatsapp').text, CONSENT_NOTICE, wording.text));
    expect(evidence.policy_hash).not.toBe(consentHash(consentCopy('whatsapp').text, CONSENT_NOTICE));
  });

  it('leaves an earlier customer showing the offer that was live at their signup', async () => {
    const { id, slug, name } = await publishedBusiness('Chai Junction');
    await setOffer(id, { enabled: true, percent: 25 });
    const first = await capture(slug, { phone: '9876500011' });
    await setOffer(id, { enabled: true, percent: 40 });
    await capture(slug, { phone: '9876500012' });

    const early = customerRow(id, '+919876500011');
    const late = customerRow(id, '+919876500012');
    expect(early.offer_percent).toBe(25);
    expect(late.offer_percent).toBe(40);
    expect(early.offer_code).toBe(first.body.offer.code);

    const earlyEvidence = consentRows(early.id)[0];
    expect(earlyEvidence.offer_percent).toBe(25);
    expect(earlyEvidence.offer_text).toBe(offerWording(name, 25, 'off your next order').text);
  });

  it('keeps the earlier percent and code even after the owner switches the offer off', async () => {
    const { id, slug } = await publishedBusiness();
    await setOffer(id, { enabled: true, percent: 25 });
    const first = await capture(slug);
    await setOffer(id, { enabled: false });

    const row = customerRow(id);
    expect(row.offer_percent).toBe(25);
    expect(row.offer_code).toBe(first.body.offer.code);
    for (const evidence of consentRows(row.id)) expect(evidence.offer_percent).toBe(25);
  });
});

describe('the owner can find the code', () => {
  it('searches their own customers by the code the customer reads out', async () => {
    const { id, slug } = await publishedBusiness();
    await setOffer(id, { enabled: true, percent: 20 });
    await capture(slug, { phone: '9876500021' });
    await capture(slug, { phone: '9876500022' });
    const wanted = customerRow(id, '+919876500021');

    const res = await h.agent.get(`/api/businesses/${id}/customers`).query({ q: wanted.offer_code.toLowerCase() });
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(1);
    expect(res.body.customers[0].phone).toBe('+919876500021');
    expect(res.body.customers[0].offerCode).toBe(wanted.offer_code);
    expect(res.body.customers[0].offerPercent).toBe(20);
  });

  it('cannot be searched by another business', async () => {
    const a = await publishedBusiness('First Cafe');
    await setOffer(a.id, { enabled: true, percent: 20 });
    await capture(a.slug, { phone: '9876500031' });
    const code = customerRow(a.id, '+919876500031').offer_code;

    const b = await publishedBusiness('Second Cafe');
    const res = await h.agent.get(`/api/businesses/${b.id}/customers`).query({ q: code });
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(0);
  });
});

/**
 * The life of a ticket: it runs out, it is used once, the owner can reset it, and a dead code is
 * never handed a scannable QR. These are the four behaviours the counter depends on and the four
 * that were only ever driven by hand.
 */
describe('the life of a ticket', () => {
  it('goes expired when its window closes, and cannot be redeemed after that', async () => {
    const { id, slug } = await publishedBusiness('Expiry Cafe');
    await setOffer(id, { enabled: true, percent: 20, expiryDays: 7 });
    const first = await capture(slug);
    expect(first.status).toBe(201);
    const code = first.body.offer.code as string;
    expect(first.body.offer.state).toBe('valid');

    // Push the ticket past its window, the way a week passing would.
    h.db.run('UPDATE customers SET offer_expires_at = ? WHERE business_id = ?', [
      new Date(Date.now() - 60_000).toISOString(), id,
    ]);

    const again = await capture(slug);
    expect(again.body.offer.code).toBe(code);
    expect(again.body.offer.state).toBe('expired');

    // And the counter cannot redeem it: the shop is told it has run out, not shown a dead code.
    const refused = await h.agent.post('/api/businesses/redeem').send({ code });
    expect(refused.status).toBe(400);
    expect(String(refused.body.error?.message || '')).toMatch(/expired/i);
  });

  it('is used once: a second redemption does not redeem it again', async () => {
    const { id, slug } = await publishedBusiness('Once Cafe');
    await setOffer(id, { enabled: true, percent: 25, expiryDays: 7 });
    const first = await capture(slug);
    const code = first.body.offer.code as string;

    const redeemed = await h.agent.post('/api/businesses/redeem').send({ code });
    expect(redeemed.status).toBe(200);
    expect(redeemed.body.ticket.state).toBe('used');
    const usedAt = redeemed.body.ticket.redeemedAt;
    expect(usedAt).toBeTruthy();

    const second = await h.agent.post('/api/businesses/redeem').send({ code });
    expect(second.status).toBe(200);
    expect(second.body.ticket.state).toBe('used');
    // The second call reports the same redemption rather than writing a new one.
    expect(second.body.ticket.redeemedAt).toBe(usedAt);
  });

  it('gives a different code after the owner resets it', async () => {
    const { id, slug } = await publishedBusiness('Reset Cafe');
    await setOffer(id, { enabled: true, percent: 20, expiryDays: 7 });
    const first = await capture(slug);
    const code = first.body.offer.code as string;

    await h.agent.post('/api/businesses/redeem').send({ code });
    const reset = await h.agent.post('/api/businesses/redeem/reset').send({ code });
    expect(reset.status).toBe(200);

    const next = await capture(slug);
    expect(next.body.offer.code).toBeTruthy();
    expect(next.body.offer.code).not.toBe(code);
    expect(next.body.offer.state).toBe('valid');
  });

  it('serves a QR for a live code and refuses a dead one', async () => {
    const { id, slug } = await publishedBusiness('Qr Cafe');
    await setOffer(id, { enabled: true, percent: 20, expiryDays: 7 });
    const first = await capture(slug);
    const code = first.body.offer.code as string;

    const live = await h.agent.get(`/api/public/ticket/qr?slug=${slug}&code=${code}`);
    expect(live.status).toBe(200);
    expect(String(live.body.dataUrl)).toMatch(/^data:image\/png;base64,/);
    expect(String(live.body.url)).toContain(`/app/redeem?c=${code}`);

    await h.agent.post('/api/businesses/redeem').send({ code });
    const dead = await h.agent.get(`/api/public/ticket/qr?slug=${slug}&code=${code}`);
    expect(dead.status).toBe(400);

    h.db.run('UPDATE customers SET offer_redeemed_at = NULL, offer_expires_at = ? WHERE business_id = ?', [
      new Date(Date.now() - 60_000).toISOString(), id,
    ]);
    const expired = await h.agent.get(`/api/public/ticket/qr?slug=${slug}&code=${code}`);
    expect(expired.status).toBe(400);
  });
});
