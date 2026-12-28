-- The colour a business picks for its own page.
--
-- The accent is derived from the cover photograph by default, which is right most of the time and
-- wrong for a photo that is grey, or one where the dominant colour is the wall behind the subject.
-- This is the owner's escape hatch: one hex colour, and the derived one is used when it is null.
ALTER TABLE businesses ADD COLUMN theme_accent TEXT;
