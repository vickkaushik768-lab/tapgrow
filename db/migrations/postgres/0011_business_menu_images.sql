-- Postgres mirror of db/migrations/sqlite/0010_business_menu_images.sql.
-- Written, not executed. Files live in the public image bucket, never in the private snapshot bucket.

CREATE TABLE IF NOT EXISTS business_menu_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  storage_key TEXT NOT NULL,
  url TEXT NOT NULL,
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  position INTEGER NOT NULL DEFAULT 0,
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_business_menu_images_business ON business_menu_images(business_id, position);

ALTER TABLE business_menu_images ENABLE ROW LEVEL SECURITY;
