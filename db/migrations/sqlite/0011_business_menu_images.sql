-- Menu photos for a business's public page.
--
-- A menu is a photograph of a printed card, not a link, so a business can upload several and put
-- them in the order customers should read them. The files themselves live in the public image
-- bucket (the same one as logos), never in the private bucket that holds the database snapshot.

CREATE TABLE IF NOT EXISTS business_menu_images (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  storage_key TEXT NOT NULL,
  url TEXT NOT NULL,
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  position INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_business_menu_images_business ON business_menu_images(business_id, position);
