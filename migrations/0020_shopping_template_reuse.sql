DROP INDEX idx_shopping_events_template;

CREATE UNIQUE INDEX idx_shopping_events_template ON shopping_events(group_id, template_key) WHERE template_key IS NOT NULL AND deleted_at IS NULL AND archived_at IS NULL;

DROP INDEX idx_shopping_lists_template;

CREATE UNIQUE INDEX idx_shopping_lists_template ON shopping_lists(event_id, template_key) WHERE template_key IS NOT NULL AND event_id IS NOT NULL AND deleted_at IS NULL;
