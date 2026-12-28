-- The queue is sent by hand until two cafes have paid, so it records what the operator did.
--
-- TapGrow does not send WhatsApp messages yet: that needs a Meta Business account and money for
-- per-message charges. In the meantime the operator copies each row into their own WhatsApp, and
-- these two columns are the record that they did. They are a note of an action taken outside the
-- product, not evidence that TapGrow sent anything, and the screen says so in those words.
ALTER TABLE whatsapp_queue ADD COLUMN marked_sent_at TEXT;
ALTER TABLE whatsapp_queue ADD COLUMN marked_sent_by TEXT;
