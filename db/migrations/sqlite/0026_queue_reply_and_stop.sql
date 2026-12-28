-- The operator sends by hand, so replies land on their phone and not here. These columns let them
-- record the two things that matter while the message lives elsewhere: that someone answered, and
-- that someone asked to stop. The stop itself is written to the customer's own flag, so every count
-- on the campaign screen follows it; this is only the note on the queue row.
ALTER TABLE whatsapp_queue ADD COLUMN reply_note TEXT;
ALTER TABLE whatsapp_queue ADD COLUMN replied_at TEXT;
