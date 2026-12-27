import { nowIso, uuid } from '../lib/ids';
import type { Db } from '../db';

export function notify(
  db: Db,
  input: { profileId: string; businessId?: string | null; kind: string; title: string; body?: string },
) {
  db.run(
    `INSERT INTO notifications (id, profile_id, business_id, kind, title, body, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [uuid(), input.profileId, input.businessId ?? null, input.kind, input.title, input.body ?? '', nowIso()],
  );
}

export function notifyAdmins(db: Db, input: { businessId?: string | null; kind: string; title: string; body?: string }) {
  const admins = db.all("SELECT id FROM profiles WHERE role = 'admin'");
  for (const admin of admins) notify(db, { profileId: admin.id as string, ...input });
}

export function listNotifications(db: Db, profileId: string, limit = 30) {
  return db.all('SELECT * FROM notifications WHERE profile_id = ? ORDER BY created_at DESC LIMIT ?', [profileId, limit]);
}
