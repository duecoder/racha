CREATE TABLE members (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE TABLE entries (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('expense','payment')),
  description TEXT,
  amount INTEGER NOT NULL CHECK (amount > 0),
  paid_by TEXT REFERENCES members(id),
  from_id TEXT REFERENCES members(id),
  to_id TEXT REFERENCES members(id),
  split_mode TEXT CHECK (split_mode IN ('equal','exact')),
  date TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE entry_shares (
  entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES members(id),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  PRIMARY KEY (entry_id, member_id)
);

CREATE INDEX idx_entries_date ON entries(date DESC, created_at DESC);
