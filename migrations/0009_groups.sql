CREATE TABLE groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'BRL',
  created_by_user TEXT,
  created_at TEXT NOT NULL,
  archived_at TEXT
);

CREATE TABLE group_invites (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id),
  token_hash TEXT NOT NULL UNIQUE,
  created_by_user TEXT,
  created_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE INDEX idx_group_invites_group ON group_invites(group_id);

ALTER TABLE members ADD COLUMN group_id TEXT;

ALTER TABLE members ADD COLUMN role TEXT NOT NULL DEFAULT 'member';

ALTER TABLE entries ADD COLUMN group_id TEXT;

INSERT OR IGNORE INTO groups (id, name, currency, created_by_user, created_at)
VALUES ('praia', 'Praia', 'BRL', NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

UPDATE members SET group_id = 'praia' WHERE group_id IS NULL;

UPDATE entries SET group_id = 'praia' WHERE group_id IS NULL;

DROP INDEX idx_members_user;

CREATE UNIQUE INDEX idx_members_group_user ON members(group_id, user_id) WHERE user_id IS NOT NULL;

CREATE INDEX idx_members_group ON members(group_id);

CREATE INDEX idx_members_user ON members(user_id);

CREATE INDEX idx_entries_group_date ON entries(group_id, date DESC, created_at DESC);
