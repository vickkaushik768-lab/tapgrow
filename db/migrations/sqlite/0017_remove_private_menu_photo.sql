-- A menu photo that was not a menu.
--
-- The single image on this business's page was a screenshot of the owner's own strategy notes:
-- partner terms, message costs and a plan for moving customers onto a monthly PDF. It was live on
-- his public page, one tap from the menu button, and the file itself is publicly readable in the
-- storage bucket. Removing the row takes it off the page and out of the API at once.
--
-- The stored object is deleted separately, by whoever holds the bucket credentials; this migration
-- cannot reach storage. Until that is done the file is still readable by anyone who has its URL, so
-- the deletion is recorded here rather than assumed.
DELETE FROM business_menu_images
 WHERE business_id = (SELECT id FROM businesses WHERE slug = 'vantara-club');
