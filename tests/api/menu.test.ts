import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createBusiness, makeHarness, registerUser, type Harness } from '../helpers';
import { MAX_MENU_IMAGES } from '../../server/src/services/menu';

/** A real 1x1 PNG, so the magic-byte check has something honest to accept. */
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8AAAwAB/gEBhLuhAAAAAElFTkSuQmCC';

let h: Harness;
let counter = 0;

beforeEach(() => {
  h = makeHarness();
});

async function business() {
  counter += 1;
  await registerUser(h.agent, `menu${counter}@example.com`);
  const created = await createBusiness(h.agent, `Menu Cafe ${counter}`);
  const id = created.business.id as string;
  await h.agent.post(`/api/businesses/${id}/billing/trial`).send({});
  await h.agent.post(`/api/businesses/${id}/publish`).send({ published: true });
  return { id, slug: created.page.slug as string };
}

function upload(businessId: string, dataUrl = PNG, extra: Record<string, unknown> = {}) {
  return h.agent.post(`/api/businesses/${businessId}/menu-images`).send({ dataUrl, width: 1200, height: 1600, ...extra });
}

describe('menu photos', () => {
  it('adds photos in order and shows them on the public page', async () => {
    const { id, slug } = await business();
    const first = await upload(id);
    expect(first.status).toBe(201);
    expect(first.body.image.position).toBe(0);
    expect(first.body.image.url).toContain('/uploads/menu/');
    const second = await upload(id);
    expect(second.body.image.position).toBe(1);
    expect(second.body.menuImages).toHaveLength(2);

    const page = await h.agent.get(`/api/public/b/${slug}`);
    expect(page.status).toBe(200);
    expect(page.body.menuImages).toHaveLength(2);
    expect(page.body.menuImages[0].url).toContain('/uploads/menu/');

    const detail = await h.agent.get(`/api/businesses/${id}`);
    expect(detail.body.menuImages).toHaveLength(2);
  });

  it('lets the owner reorder them and refuses an order that does not match', async () => {
    const { id } = await business();
    await upload(id);
    await upload(id);
    const list = await h.agent.get(`/api/businesses/${id}/menu-images`);
    const ids = list.body.menuImages.map((image: any) => image.id);

    const reordered = await h.agent.patch(`/api/businesses/${id}/menu-images/order`).send({ ids: [ids[1], ids[0]] });
    expect(reordered.status).toBe(200);
    expect(reordered.body.menuImages.map((image: any) => image.id)).toEqual([ids[1], ids[0]]);

    const bad = await h.agent.patch(`/api/businesses/${id}/menu-images/order`).send({ ids: [ids[0]] });
    expect(bad.status).toBe(400);
    const foreign = await h.agent.patch(`/api/businesses/${id}/menu-images/order`).send({ ids: [ids[0], ids[1], 'nope'] });
    expect(foreign.status).toBe(400);
  });

  it('removes a photo and closes the gap in the order', async () => {
    const { id } = await business();
    await upload(id);
    await upload(id);
    await upload(id);
    const list = await h.agent.get(`/api/businesses/${id}/menu-images`);
    const middle = list.body.menuImages[1].id;

    const removed = await h.agent.delete(`/api/businesses/${id}/menu-images/${middle}`);
    expect(removed.status).toBe(200);
    expect(removed.body.menuImages).toHaveLength(2);
    expect(removed.body.menuImages.map((image: any) => image.position)).toEqual([0, 1]);

    const again = await h.agent.delete(`/api/businesses/${id}/menu-images/${middle}`);
    expect(again.status).toBe(404);
  });

  it('refuses a file that is not a real image', async () => {
    const { id } = await business();
    expect((await upload(id, 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')).status).toBe(400);
    expect((await upload(id, 'data:text/plain;base64,aGVsbG8gd29ybGQ=')).status).toBe(400);
    expect((await upload(id, 'data:image/png;base64,aGVsbG8gd29ybGQ=')).status).toBe(400);
  });

  it('stops at the photo limit', async () => {
    const { id } = await business();
    for (let i = 0; i < MAX_MENU_IMAGES; i += 1) {
      expect((await upload(id)).status).toBe(201);
    }
    const over = await upload(id);
    expect(over.status).toBe(409);
    expect(over.body.error.message).toContain(String(MAX_MENU_IMAGES));
  });

  it('is closed to anyone who is not a member of the business', async () => {
    const { id } = await business();
    const stranger = request.agent(h.app);
    await registerUser(stranger as unknown as request.SuperAgentTest, 'stranger@example.com');
    expect((await stranger.get(`/api/businesses/${id}/menu-images`)).status).toBe(403);
    expect((await stranger.post(`/api/businesses/${id}/menu-images`).send({ dataUrl: PNG })).status).toBe(403);
  });

  it('leaves the menu link alone for a business with no photos', async () => {
    const { id, slug } = await business();
    const page = await h.agent.get(`/api/public/b/${slug}`);
    expect(page.body.menuImages).toEqual([]);
    // The destination list is unchanged, so the page keeps showing the link until photos exist.
    expect(Array.isArray(page.body.destinations)).toBe(true);
    const detail = await h.agent.get(`/api/businesses/${id}`);
    expect(detail.body.menuImages).toEqual([]);
  });
});
