-- Postgres mirror of db/migrations/sqlite/0016_vantara_links.sql. Written, not executed.
UPDATE businesses
   SET address = 'Boring Road, Patna 800001', maps_url = NULL, website_url = NULL, facebook_url = NULL,
       youtube_url = NULL, menu_url = NULL, instagram_url = NULL, google_review_url = NULL,
       updated_at = updated_at
 WHERE slug = 'vantara-club' AND address = 'Boaring road patna';
UPDATE businesses SET whatsapp_number = NULL, updated_at = updated_at
 WHERE slug = 'vantara-club' AND whatsapp_number = '8340141821';
DELETE FROM destinations
 WHERE business_id = (SELECT id FROM businesses WHERE slug = 'vantara-club')
   AND kind IN ('website', 'facebook', 'youtube', 'menu', 'instagram', 'google_review');
DELETE FROM destinations
 WHERE business_id = (SELECT id FROM businesses WHERE slug = 'vantara-club') AND kind = 'whatsapp';
