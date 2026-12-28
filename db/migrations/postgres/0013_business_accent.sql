-- Postgres mirror of db/migrations/sqlite/0013_business_accent.sql. Written, not executed.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS theme_accent TEXT;
