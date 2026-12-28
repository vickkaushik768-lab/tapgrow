-- Postgres mirror of db/migrations/sqlite/0014_business_page_world.sql. Written, not executed.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS theme_world TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS dish_count INTEGER;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS founded_year INTEGER;
