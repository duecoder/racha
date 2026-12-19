CREATE TABLE shopping_events (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id),
  name TEXT NOT NULL,
  location TEXT,
  start_date TEXT,
  end_date TEXT,
  budget_cents INTEGER,
  template_key TEXT,
  created_by_user TEXT,
  created_at TEXT NOT NULL,
  archived_at TEXT,
  deleted_at TEXT
);

CREATE INDEX idx_shopping_events_group ON shopping_events(group_id);

CREATE UNIQUE INDEX idx_shopping_events_template ON shopping_events(group_id, template_key) WHERE template_key IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE shopping_lists (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id),
  event_id TEXT REFERENCES shopping_events(id),
  name TEXT NOT NULL,
  description TEXT,
  due_date TEXT,
  template_key TEXT,
  created_by_user TEXT,
  created_at TEXT NOT NULL,
  archived_at TEXT,
  deleted_at TEXT
);

CREATE INDEX idx_shopping_lists_group ON shopping_lists(group_id);

CREATE INDEX idx_shopping_lists_event ON shopping_lists(event_id);

CREATE UNIQUE INDEX idx_shopping_lists_template ON shopping_lists(group_id, template_key) WHERE template_key IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE shopping_items (
  id TEXT PRIMARY KEY,
  list_id TEXT NOT NULL REFERENCES shopping_lists(id),
  group_id TEXT NOT NULL REFERENCES groups(id),
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  quantity_milli INTEGER,
  unit TEXT NOT NULL,
  notes TEXT,
  optional INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'active',
  sort_order INTEGER NOT NULL,
  created_by_user TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX idx_shopping_items_list ON shopping_items(list_id);

CREATE INDEX idx_shopping_items_group ON shopping_items(group_id);

CREATE TABLE shopping_item_assignees (
  item_id TEXT NOT NULL REFERENCES shopping_items(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  assigned_at TEXT NOT NULL,
  PRIMARY KEY (item_id, member_id)
);

CREATE INDEX idx_shopping_assignees_member ON shopping_item_assignees(member_id);

CREATE TABLE shopping_purchases (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES shopping_items(id),
  group_id TEXT NOT NULL REFERENCES groups(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  quantity_milli INTEGER,
  total_cents INTEGER,
  created_by_user TEXT,
  created_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX idx_shopping_purchases_item ON shopping_purchases(item_id);

CREATE INDEX idx_shopping_purchases_group ON shopping_purchases(group_id);

CREATE INDEX idx_shopping_purchases_member ON shopping_purchases(member_id);
