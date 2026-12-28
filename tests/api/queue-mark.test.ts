import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { ADMIN, TEST_PASSWORD, makeHarness } from '../helpers';

/**
 * The queue is sent by hand, so the tick is the operator's own record.
 *
 * TapGrow does not send WhatsApp messages yet: that needs a Meta Business account and money for
 * per-message charges. Until then the operator copies each row into their own WhatsApp, and this is
 * the mark that says they did. It records an action taken outside the product; it is not evidence
 * that TapGrow sent anything, which is why the column is marked_sent and the screen says so.
 */
describe('marking a queue row sent', () => {
  it('records who marked it and when, and can be undone', async () => {
    const { app, db } = makeHarness();
    const admin = request.agent(app);
    expect((await admin.post('/api/auth/login').send(ADMIN)).status).toBe(200);

    const businesses = await admin.get('/api/admin/businesses?limit=5');
    const businessId = businesses.body.businesses[0].id;
    const created = await admin.post('/api/admin/campaigns').send({
      businessId,
      kind: 'festival',
      name: 'Diwali greeting',
      occasion: 'Diwali',
      body: '{{name}}, {{business}} wishes you a happy Diwali.',
    });
    expect(created.status).toBe(201);
    const campaignId = created.body.campaign.id;

    // A queue row as queueing would have written it; this test is about the mark, not the queueing.
    db.run(
      `INSERT INTO whatsapp_queue (id, business_id, campaign_id, customer_id, phone, rendered, status, reason, cost_paise, created_at, updated_at)
       VALUES ('queue-row-1', ?, ?, 'customer-1', '919876500123', 'Asha, Chai Junction wishes you a happy Diwali.', 'queued', NULL, 78, ?, ?)`,
      [businessId, campaignId, new Date().toISOString(), new Date().toISOString()],
    );

    const marked = await admin.post(`/api/admin/campaigns/${campaignId}/queue/queue-row-1/marked-sent`).send({ sent: true });
    expect(marked.status).toBe(200);
    expect(marked.body.rows[0].markedSentAt).toBeTruthy();
    expect(marked.body.rows[0].markedSentBy).toBe(ADMIN.email);

    const log = db.get("SELECT * FROM audit_logs WHERE action = 'campaign.queue_marked_sent' ORDER BY created_at DESC LIMIT 1")!;
    expect(log.entity_id).toBe(campaignId);
    expect(String(log.metadata)).toContain('queue-row-1');

    const undone = await admin.post(`/api/admin/campaigns/${campaignId}/queue/queue-row-1/marked-sent`).send({ sent: false });
    expect(undone.status).toBe(200);
    expect(undone.body.rows[0].markedSentAt).toBeNull();
  });

  it('refuses a row that is not on this campaign, and refuses a non-admin', async () => {
    const { app, db } = makeHarness();
    const admin = request.agent(app);
    await admin.post('/api/auth/login').send(ADMIN);
    const businessId = (await admin.get('/api/admin/businesses?limit=5')).body.businesses[0].id;
    const created = await admin.post('/api/admin/campaigns').send({
      businessId,
      kind: 'festival',
      name: 'Holi greeting',
      occasion: 'Holi',
      body: 'Happy Holi, {{name}}.',
    });
    const campaignId = created.body.campaign.id;
    db.run(
      `INSERT INTO whatsapp_queue (id, business_id, campaign_id, customer_id, phone, rendered, status, reason, cost_paise, created_at, updated_at)
       VALUES ('queue-row-2', ?, ?, 'customer-2', '919876500124', 'Happy Holi, Asha.', 'queued', NULL, 78, ?, ?)`,
      [businessId, campaignId, new Date().toISOString(), new Date().toISOString()],
    );

    const wrongCampaign = await admin.post(`/api/admin/campaigns/not-this-campaign/queue/queue-row-2/marked-sent`).send({ sent: true });
    expect(wrongCampaign.status).toBe(400);

    const owner = request.agent(app);
    await owner.post('/api/auth/register').send({ email: 'not-admin-queue@example.com', password: TEST_PASSWORD, fullName: 'Not Admin' });
    const refused = await owner.post(`/api/admin/campaigns/${campaignId}/queue/queue-row-2/marked-sent`).send({ sent: true });
    expect(refused.status).toBe(403);
  });
});
