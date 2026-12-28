-- Postgres mirror of db/migrations/sqlite/0019_demo_instagram.sql. Written, not executed.
--
-- The last dead button on the sample page was the Instagram tile.
--
-- 0018 took the Google review and website buttons off the demo business, but the seeded Instagram
-- handles (instagram.com/royalcafe, instagram.com/sharmasalon) are accounts nobody registered, so
-- the tile opened an error page. Deleting the destinations removes the tile; the column is cleared so
-- a later profile save cannot rebuild it from the old value. The seed no longer writes it either.
DELETE FROM destinations
 WHERE business_id IN (SELECT id FROM businesses WHERE is_demo = 1)
   AND kind = 'instagram';

UPDATE businesses
   SET instagram_url = NULL
 WHERE is_demo = 1;
