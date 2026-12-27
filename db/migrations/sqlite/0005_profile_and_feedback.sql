-- Public page: cover image, opening hours, maps link. Private feedback from customers.
ALTER TABLE businesses ADD COLUMN cover_image_url TEXT;
ALTER TABLE businesses ADD COLUMN opening_hours TEXT;
ALTER TABLE businesses ADD COLUMN maps_url TEXT;

CREATE TABLE IF NOT EXISTS feedback (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT,
  phone TEXT,
  rating INTEGER,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','read','resolved')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_feedback_business ON feedback(business_id, created_at);

CREATE TABLE IF NOT EXISTS feedback_replies (
  id TEXT PRIMARY KEY,
  feedback_id TEXT NOT NULL REFERENCES feedback(id) ON DELETE CASCADE,
  profile_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
