import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { ADMIN, makeHarness } from '../helpers';

/**
 * A stop the operator read off a reply is the same stop the counts read.
 *
 * There is no WhatsApp connection, so a reply lands on the operator's phone and never reaches this
 * app. The half that can be closed without Meta is this: recording it sets the customer's own flag,
 * so the campaign screen cannot keep counting someone as messageable after they asked to stop.
 */
describe('a stop recorded by the operator', () => {
  it('takes the customer out of the reachable counts immediately', async () => {
    const { app, db } = makeHarness();
    const admin = request.agent(app);
    await admin.post('/api/auth/login').send(ADMIN);
    const businessId = (await admin.get('/api/admin/businesses?limit=5')).body.businesses[0].id;
    const now = new Date().toISOString();

    // Two customers who consented, one of whom is about to ask to stop.
    for (const [i, name] of ['Asha', 'Bilal'].entries()) {
      db.run(
        `INSERT INTO customers (id, business_id, full_name, phone_e164, phone_raw, source, whatsapp_marketing_consent,
            sms_marketing_consent, marketing_eligible, capture_count, last_capture_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'qr_page', 1, 0, 1, 1, ?, ?, ?)`,
        [`stop-customer-${i}`, businessId, name, `91987650012${i}`, `987650012${i}`, now, now, now],
      );
    }

    const campaign = await admin.post('/api/admin/campaigns').send({
      businessId,
      kind: 'festival',
      name: 'Diwali greeting',
      occasion: 'Diwali',
      body: '{{name}}, {{business}} wishes you a happy Diwali.',
    });
    const campaignId = campaign.body.campaign.id;
    for (const i of [0, 1]) {
      db.run(
        `INSERT INTO whatsapp_queue (id, business_id, campaign_id, customer_id, phone, rendered, status, reason, cost_paise, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'queued', NULL, 78, ?, ?)`,
        [`stop-row-${i}`, businessId, campaignId, `stop-customer-${i}`, `91987650012${i}`, `Hi ${i}`, now, now],
      );
    }

    const before = await admin.get(`/api/admin/campaigns/audience?businessId=${businessId}&kind=festival`);
    const reachableBefore = before.body.audience.reachable as number;
    const stoppedBefore = before.body.audience.removed as number;

    const stopped = await admin.post(`/api/admin/campaigns/${campaignId}/queue/stop-row-0/asked-to-stop`).send({ note: 'replied STOP' });
    expect(stopped.status).toBe(200);
    expect(stopped.body.rows[0].stopped).toBe(true);
    // The row keeps the note, so the operator can see why it is out.
    expect(stopped.body.customer.unsubscribed_at).toBeTruthy();

    const after = await admin.get(`/api/admin/campaigns/audience?businessId=${businessId}&kind=festival`);
    expect(after.body.audience.reachable).toBe(reachableBefore - 1);
    expect(after.body.audience.removed).toBe(stoppedBefore + 1);

    // The consent flags are cleared too, so no other screen can treat them as messageable.
    const customer = db.get("SELECT whatsapp_marketing_consent, marketing_eligible, unsubscribed_at FROM customers WHERE id = 'stop-customer-0'")!;
    expect(Number(customer.whatsapp_marketing_consent)).toBe(0);
    expect(Number(customer.marketing_eligible)).toBe(0);
    expect(customer.unsubscribed_at).toBeTruthy();

    // And it is on the audit log, with the operator's identity and the note.
    const log = db.get("SELECT * FROM audit_logs WHERE action = 'customer.stopped_by_operator' ORDER BY created_at DESC LIMIT 1")!;
    expect(log.entity_id).toBe('stop-customer-0');
    expect(log.actor_email).toBe(ADMIN.email);
    expect(String(log.metadata)).toContain('replied STOP');
  });

  it('keeps a reply note on the row without changing consent', async () => {
    const { app, db } = makeHarness();
    const admin = request.agent(app);
    await admin.post('/api/auth/login').send(ADMIN);
    const businessId = (await admin.get('/api/admin/businesses?limit=5')).body.businesses[0].id;
    const now = new Date().toISOString();
    db.run(
      `INSERT INTO customers (id, business_id, full_name, phone_e164, phone_raw, source, whatsapp_marketing_consent,
          sms_marketing_consent, marketing_eligible, capture_count, last_capture_at, created_at, updated_at)
       VALUES ('reply-customer', ?, 'Chandra', '919876500199', '9876500199', 'qr_page', 1, 0, 1, 1, ?, ?, ?)`,
      [businessId, now, now, now],
    );
    const campaign = await admin.post('/api/admin/campaigns').send({
      businessId,
      kind: 'festival',
      name: 'Holi greeting',
      occasion: 'Holi',
      body: 'Happy Holi, {{name}}.',
    });
    const campaignId = campaign.body.campaign.id;
    db.run(
      `INSERT INTO whatsapp_queue (id, business_id, campaign_id, customer_id, phone, rendered, status, reason, cost_paise, created_at, updated_at)
       VALUES ('reply-row', ?, ?, 'reply-customer', '919876500199', 'Happy Holi, Chandra.', 'queued', NULL, 78, ?, ?)`,
      [businessId, campaignId, now, now],
    );

    const saved = await admin.post(`/api/admin/campaigns/${campaignId}/queue/reply-row/reply`).send({ note: 'asked for the offer details' });
    expect(saved.status).toBe(200);
    expect(saved.body.rows[0].replyNote).toBe('asked for the offer details');
    expect(saved.body.rows[0].repliedAt).toBeTruthy();
    // A reply is not a stop: consent is untouched.
    const customer = db.get("SELECT whatsapp_marketing_consent, unsubscribed_at FROM customers WHERE id = 'reply-customer'")!;
    expect(Number(customer.whatsapp_marketing_consent)).toBe(1);
    expect(customer.unsubscribed_at).toBeNull();
  });
});
