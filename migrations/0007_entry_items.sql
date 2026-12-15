CREATE TABLE entry_items (
  id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  position INTEGER NOT NULL
);

CREATE INDEX idx_entry_items_entry ON entry_items(entry_id, position);

CREATE TABLE entry_item_shares (
  item_id TEXT NOT NULL REFERENCES entry_items(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES members(id),
  PRIMARY KEY (item_id, member_id)
);

ALTER TABLE entries ADD COLUMN service_fee INTEGER;

ALTER TABLE entries ADD COLUMN discount INTEGER;
