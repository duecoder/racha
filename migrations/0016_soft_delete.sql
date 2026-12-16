ALTER TABLE groups ADD COLUMN deleted_at TEXT;

ALTER TABLE entries ADD COLUMN deleted_at TEXT;
