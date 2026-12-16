ALTER TABLE users ADD COLUMN onboarded_at TEXT;

UPDATE users SET onboarded_at = created_at WHERE onboarded_at IS NULL;
