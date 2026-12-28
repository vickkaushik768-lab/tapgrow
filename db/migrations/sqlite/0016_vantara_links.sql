-- One business's own details, corrected.
--
-- Every value here was reachable from a customer's phone on the live page: the website, Facebook,
-- YouTube and menu links all pointed at another company's app, the Instagram row pointed at a
-- stranger's account, the WhatsApp button opened a chat with a number that is not the shop's, the
-- review link asked for a review of a different business, and the address was misspelled in a way
-- the stored map link carried too. The owner approved the address; the rest are corrections of
-- details that were never his.
--
-- The link columns on businesses are the source of truth and the destinations rows are mirrored
-- from them, so both are corrected here. Guarded by slug and by the old value: running it again
-- changes nothing, and a value someone has since edited on purpose is left alone. The description,
-- the name, the hours and the menu are not touched.
UPDATE businesses
   SET address = 'Boring Road, Patna 800001',
       maps_url = NULL,
       website_url = NULL,
       facebook_url = NULL,
       youtube_url = NULL,
       menu_url = NULL,
       instagram_url = NULL,
       google_review_url = NULL,
       updated_at = updated_at
 WHERE slug = 'vantara-club' AND address = 'Boaring road patna';

-- The WhatsApp number was a stranger's. It is cleared rather than replaced: the right number is
-- the owner's to give, and a page with one fewer button beats a page that opens the wrong chat.
UPDATE businesses
   SET whatsapp_number = NULL, updated_at = updated_at
 WHERE slug = 'vantara-club' AND whatsapp_number = '8340141821';

-- The mirrored rows, so the page is right before anything else syncs them.
DELETE FROM destinations
 WHERE business_id = (SELECT id FROM businesses WHERE slug = 'vantara-club')
   AND kind IN ('website', 'facebook', 'youtube', 'menu', 'instagram', 'google_review');

DELETE FROM destinations
 WHERE business_id = (SELECT id FROM businesses WHERE slug = 'vantara-club')
   AND kind = 'whatsapp';
