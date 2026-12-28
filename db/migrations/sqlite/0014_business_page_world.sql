-- The world a business's page is built in.
--
-- The category picks the starting world - a cafe lands on the cafe world without thinking about it -
-- but the owner can choose any of them, and their accent sits on top of whichever they pick. Null
-- means "the category's world", which is what every business had before this column existed.
ALTER TABLE businesses ADD COLUMN theme_world TEXT;

-- Two facts about the shop that the page can show instead of facts about our own features: how many
-- dishes the menu has, and the year it started. Both optional, both the owner's to fill in, and the
-- page falls back to what it already knows when they are empty.
ALTER TABLE businesses ADD COLUMN dish_count INTEGER;
ALTER TABLE businesses ADD COLUMN founded_year INTEGER;
