CREATE TABLE entry_receipts (
  entry_id TEXT PRIMARY KEY REFERENCES entries(id),
  image TEXT NOT NULL,
  created_at TEXT NOT NULL
);
