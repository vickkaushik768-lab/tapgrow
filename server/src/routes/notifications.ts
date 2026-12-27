import { Router } from 'express';
import type { Db } from '../db';
import { requireAuth } from '../lib/auth';
import { asyncHandler } from '../lib/http';
import { listNotifications } from '../services/notifications';
import { nowIso } from '../lib/ids';

export function notificationRouter(db: Db): Router {
  const router = Router();
  router.use(requireAuth);
  router.get('/', asyncHandler((req, res) => {
    res.json({
      notifications: listNotifications(db, req.user!.id).map((n) => ({
        id: n.id, kind: n.kind, title: n.title, body: n.body, readAt: n.read_at, createdAt: n.created_at, businessId: n.business_id,
      })),
    });
  }));
  router.post('/:notificationId/read', asyncHandler((req, res) => {
    db.run('UPDATE notifications SET read_at = ? WHERE id = ? AND profile_id = ?', [nowIso(), req.params.notificationId, req.user!.id]);
    res.json({ ok: true });
  }));
  return router;
}
