CREATE TABLE feedback_log (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_feedback_log_user ON feedback_log(user_id, created_at);
