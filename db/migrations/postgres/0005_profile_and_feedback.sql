-- Public page: cover image, opening hours, maps link. Private feedback from customers.
-- Postgres side of sqlite/0005; 0002-0004 are already inside postgres/0001_init.sql.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS cover_image_url TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS opening_hours TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS maps_url TEXT;

CREATE TABLE IF NOT EXISTS feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT,
  phone TEXT,
  rating INTEGER,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','read','resolved')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_feedback_business ON feedback(business_id, created_at);

CREATE TABLE IF NOT EXISTS feedback_replies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  feedback_id UUID NOT NULL REFERENCES feedback(id) ON DELETE CASCADE,
  profile_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
