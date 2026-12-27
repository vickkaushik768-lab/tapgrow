ALTER TABLE payments ADD COLUMN invoice_no TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_invoice_no ON payments(invoice_no) WHERE invoice_no IS NOT NULL;
