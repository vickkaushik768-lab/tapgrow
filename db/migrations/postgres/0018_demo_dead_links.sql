-- Postgres mirror of db/migrations/sqlite/0018_demo_dead_links.sql. Written, not executed.
DELETE FROM destinations
 WHERE business_id IN (SELECT id FROM businesses WHERE is_demo = 1)
   AND kind IN ('google_review', 'website');

UPDATE businesses
   SET google_review_url = NULL, website_url = NULL
 WHERE is_demo = 1;
