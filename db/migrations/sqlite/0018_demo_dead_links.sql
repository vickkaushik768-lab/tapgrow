-- Two buttons on the sample page went nowhere.
--
-- The demo business was seeded with placeholder links: a Google review address for a place Google
-- has never heard of, and a website on example.com. Both are dead ends, and the sample page is the
-- one a prospective owner taps before buying, so a button that fails there reads as a broken
-- product rather than a demo. Deleting the destinations takes the two buttons off the page; the
-- columns are cleared so a later profile save cannot rebuild them from the old values.
DELETE FROM destinations
 WHERE business_id IN (SELECT id FROM businesses WHERE is_demo = 1)
   AND kind IN ('google_review', 'website');

UPDATE businesses
   SET google_review_url = NULL, website_url = NULL
 WHERE is_demo = 1;
