-- Postgres mirror of db/migrations/sqlite/0017_remove_private_menu_photo.sql. Written, not executed.
DELETE FROM business_menu_images
 WHERE business_id = (SELECT id FROM businesses WHERE slug = 'vantara-club');
