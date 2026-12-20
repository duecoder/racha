ALTER TABLE shopping_purchases ADD COLUMN entry_id TEXT;

CREATE INDEX idx_shopping_purchases_entry ON shopping_purchases(entry_id);
