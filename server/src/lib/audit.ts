import { nowIso, uuid } from './ids';
import type { Db } from '../db';

export function audit(
  db: Db,
  entry: {
    actorId?: string | null;
    actorEmail?: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    businessId?: string | null;
    metadata?: Record<string, unknown>;
  },
) {
  db.run(
    `INSERT INTO audit_logs (id, actor_id, actor_email, action, entity_type, entity_id, business_id, metadata, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      uuid(),
      entry.actorId ?? null,
      entry.actorEmail ?? null,
      entry.action,
      entry.entityType,
      entry.entityId ?? null,
      entry.businessId ?? null,
      entry.metadata ? JSON.stringify(entry.metadata) : null,
      nowIso(),
    ],
  );
}
