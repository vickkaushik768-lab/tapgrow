-- Postgres mirror of db/migrations/sqlite/0024_campaign_settings.sql. Written, not executed.
--
-- Per-business campaign settings, starting with the win-back window.
--
-- A win-back campaign is only a win-back if it addresses people who have not been back. The number of
-- days that means is the operator's, not a constant buried in a query: default 30, editable on the
-- campaign screen, and stored per business so it survives a reload.
CREATE TABLE IF NOT EXISTS campaign_settings (
  business_id TEXT PRIMARY KEY,
  winback_days INTEGER NOT NULL DEFAULT 30,
  updated_at TEXT NOT NULL
);
