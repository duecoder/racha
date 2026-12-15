CREATE TABLE request_stats (
  bucket INTEGER NOT NULL,
  route TEXT NOT NULL,
  status INTEGER NOT NULL,
  count INTEGER NOT NULL,
  total_ms INTEGER NOT NULL,
  max_ms INTEGER NOT NULL,
  PRIMARY KEY (bucket, route, status)
);

CREATE INDEX idx_request_stats_route ON request_stats(route, bucket);
