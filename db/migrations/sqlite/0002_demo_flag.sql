ALTER TABLE businesses ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_businesses_demo ON businesses(is_demo);
