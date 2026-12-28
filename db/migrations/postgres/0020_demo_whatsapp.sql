-- Postgres mirror of db/migrations/sqlite/0020_demo_whatsapp.sql. Written, not executed.
--
-- The sample page's last button opened a chat with a stranger.
--
-- 0018 took the dead Google review and website buttons off the demo business and 0019 took the
-- Instagram tile. The WhatsApp destination was still built from the demo phone number, which is made
-- up: wa.me/919876500001 is somebody's real line, not TapGrow's. Every prospect who tapped the only
-- button left on the sample page started a chat with them. The destination goes, and the seed no
-- longer writes one.
DELETE FROM destinations
 WHERE business_id IN (SELECT id FROM businesses WHERE is_demo = 1)
   AND kind = 'whatsapp';
